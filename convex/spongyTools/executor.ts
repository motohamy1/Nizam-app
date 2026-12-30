import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  MutationCtx,
  QueryCtx,
} from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import {
  addDaysToDayKey,
  ClockContext,
  dayKeyStartUtcMs,
  extractTargetDayKey,
  formatDurationLabel,
  formatGoalPeriodLabel,
  formatLocalDateTime,
  formatLocalTimeOnly,
  isDateOnlyTimeSpec,
  normalizeNumericInput,
  resolveSemanticTimeMs,
  resolveTimeWindow,
  toAsciiDigits,
} from "../spongyTime";
import {
  buildAddWorkSessionTransition,
  buildCarveBreakTransition,
  buildCreateTaskState,
  buildTaskReceiptSummary,
  buildUpdateTaskPatch,
  closeSegment,
  computeRippleShiftPlan,
  computeWorkedMs,
  DomainEffect,
  findSequentialSlotStartMs,
  summarizeTaskState,
  TaskLike,
  TaskStatus,
  TimelineCollision,
  TimerDirection,
} from "../timerDomain";

export interface ReceiptItemPayload {
  id: string;
  kind: string;
  summary: string;
  targetId?: string;
  targetPanel?: string;
  panelLabel?: string;
  targetDayKey?: string;
  targetTimeMs?: number;
  undone: boolean;
  canUndo: boolean;
  undoSnapshot?: string;
}

export interface ToolTraceEntry {
  tool: string;
  ok: boolean;
  targetId?: string;
  summary: string;
}

export interface ToolExecutionResult {
  toolCallId: string;
  name: string;
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  result?: Record<string, any>;
  receipts: ReceiptItemPayload[];
  effects: DomainEffect[];
  trace: ToolTraceEntry;
  suggestedLinks?: Array<{
    id: string;
    activityLogId?: string;
    entityKind: string;
    entityId?: string;
    entityName: string;
    matchCount?: number;
  }>;
  overlapChoice?: { newLogId: string; existingLogId: string };
}

function normalizeTextForMatch(raw: string): string {
  return toAsciiDigits(raw)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(raw: string): string[] {
  return normalizeTextForMatch(raw)
    .split(" ")
    .filter((t) => t.length >= 2);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function matchCandidates<T>(
  items: T[],
  getTitle: (item: T) => string,
  rawQuery?: string
): { exact?: T; matches: T[] } {
  const q = normalizeTextForMatch(rawQuery || "");
  if (!q) return { matches: [] };

  const exactList = items.filter((it) => normalizeTextForMatch(getTitle(it)) === q);
  if (exactList.length === 1) return { exact: exactList[0], matches: exactList };
  if (exactList.length > 1) return { matches: exactList };

  const compactQ = q.replace(/\s+/g, "");
  const scored: Array<{ item: T; score: number }> = [];
  const qTokens = tokenize(q);

  for (const it of items) {
    const t = normalizeTextForMatch(getTitle(it));
    if (!t) continue;
    const compactT = t.replace(/\s+/g, "");
    if (compactT === compactQ) {
      return { exact: it, matches: [it] };
    }

    let score = 0;
    if (t.includes(q) || q.includes(t)) {
      score = 0.85;
    } else if (qTokens.length > 0) {
      const tTokens = new Set(tokenize(t));
      let hits = 0;
      for (const tk of qTokens) {
        if (tTokens.has(tk)) hits++;
      }
      if (hits > 0) score = Math.max(score, hits / Math.max(qTokens.length, tTokens.size));
    }

    if (score < 0.7 && compactQ.length >= 4 && compactT.length >= 4) {
      const dist = levenshtein(compactQ, compactT);
      const ratio = 1 - dist / Math.max(compactQ.length, compactT.length);
      if (ratio >= 0.72) score = Math.max(score, ratio);
    }

    if (score >= 0.45) scored.push({ item: it, score });
  }

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0) return { matches: [] };
  const top = scored[0].score;
  // Clear single winner vs genuine ambiguity
  if (scored.length === 1 || top - scored[1].score >= 0.18 || top >= 0.9) {
    const secondClose = scored[1] && Math.abs(top - scored[1].score) < 0.12 && top < 0.95;
    if (!secondClose) return { exact: scored[0].item, matches: [scored[0].item] };
  }
  return { matches: scored.slice(0, 5).map((s) => s.item) };
}

async function resolveTodoStrict(
  ctx: MutationCtx | QueryCtx,
  userId: Id<"users"> | string,
  opts: {
    todoId?: string;
    title?: string;
    types?: string[];
    preferRunning?: boolean;
    preferPaused?: boolean;
    allowSubtask?: boolean;
  }
): Promise<{
  doc?: Doc<"todos">;
  ambiguous?: Doc<"todos">[];
}> {
  if (opts.todoId) {
    const id = ctx.db.normalizeId("todos", opts.todoId);
    if (id) {
      const doc = await ctx.db.get(id);
      if (doc && doc.userId === userId) return { doc };
    }
  }

  const all = await ctx.db
    .query("todos")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(250);

  let pool = all.filter((t) => (opts.allowSubtask ? true : !t.parentId));
  if (opts.types && opts.types.length > 0) {
    const allowed = new Set(opts.types);
    pool = pool.filter((t) => allowed.has(t.type || "task"));
  } else {
    pool = pool.filter((t) => !t.type || t.type === "task");
  }

  if (opts.title) {
    const res = matchCandidates(pool, (t) => t.text, opts.title);
    if (res.exact) return { doc: res.exact };
    if (res.matches.length > 1) return { ambiguous: res.matches };
  }

  if (opts.preferRunning) {
    const running = pool.filter((t) => t.status === "in_progress");
    if (running.length >= 1) return { doc: running[0] };
  }
  if (opts.preferPaused) {
    const paused = pool.filter((t) => t.status === "paused");
    if (paused.length >= 1) return { doc: paused[0] };
  }

  return {};
}

async function detectCollisionsInDb(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users"> | string,
  dayKey: string,
  windowStartMs: number,
  windowEndMs: number,
  excludeIds: Set<string>,
  nowMs: number
): Promise<TimelineCollision[]> {
  if (windowEndMs <= windowStartMs) return [];
  const collisions: TimelineCollision[] = [];

  const todos = await ctx.db
    .query("todos")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(200);

  for (const t of todos) {
    if (t.parentId || excludeIds.has(String(t._id))) continue;
    const isFixed = t.type === "meeting" || t.type === "appointment" || t.type === "reminder";
    if (isFixed) {
      if (typeof t.dueDate !== "number") continue;
      const start = t.dueDate;
      const end = start + Math.max(15 * 60000, t.timerDuration || 30 * 60000);
      if (start < windowEndMs && end > windowStartMs) {
        collisions.push({
          id: String(t._id),
          kind: "fixed_event",
          title: t.text,
          startMs: start,
          endMs: end,
        });
      }
      continue;
    }

    if (t.type && t.type !== "task") continue;
    if (t.status === "done") continue;

    const start = t.timerStartTime ?? t.dueDate;
    if (typeof start !== "number") continue;
    const dur = Math.max(15 * 60000, t.timerDuration || 30 * 60000);
    const end =
      t.status === "in_progress"
        ? t.timerDirection === "up" || !t.timerDuration
          ? Math.max(nowMs, start + 15 * 60000)
          : start + dur
        : start + dur;

    if (start < windowEndMs && end > windowStartMs) {
      collisions.push({
        id: String(t._id),
        kind: t.status === "in_progress" ? "active_task" : "flexible_planned_task",
        title: t.text,
        startMs: start,
        endMs: end,
      });
    }
  }

  const logs = await ctx.db
    .query("activityLogs")
    .withIndex("by_user_dayKey", (q) => q.eq("userId", userId).eq("dayKey", dayKey))
    .take(80);

  for (const l of logs) {
    if (l.isDeleted || l.isFuzzyDuration || excludeIds.has(String(l._id))) continue;
    if (l.linkedTodoId && excludeIds.has(String(l.linkedTodoId))) continue;
    if (typeof l.startTime !== "number" || typeof l.endTime !== "number") continue;
    if (l.startTime < windowEndMs && l.endTime > windowStartMs) {
      collisions.push({
        id: String(l._id),
        kind: "past_log",
        title: l.title,
        startMs: l.startTime,
        endMs: l.endTime,
      });
    }
  }

  return collisions.sort((a, b) => a.startMs - b.startMs);
}

async function applyCollisionPolicy(
  ctx: MutationCtx,
  collisions: TimelineCollision[],
  boundaryEndMs: number,
  policy: string | undefined,
  tz: number
): Promise<{
  shiftedTasks: Array<{ id: string; title: string; from: string; to: string }>;
  collisionSummaries: Array<Record<string, any>>;
}> {
  const shiftedTasks: Array<{ id: string; title: string; from: string; to: string }> = [];
  if (collisions.length === 0) return { shiftedTasks, collisionSummaries: [] };

  if (policy === "ripple_flexible") {
    const flex = collisions
      .filter((c) => c.kind === "flexible_planned_task")
      .map((c) => ({ id: c.id, title: c.title, startMs: c.startMs, endMs: c.endMs }));
    const fixed = collisions
      .filter((c) => c.kind === "fixed_event")
      .map((c) => ({ startMs: c.startMs, endMs: c.endMs }));
    const plan = computeRippleShiftPlan(flex, fixed, boundaryEndMs);
    for (const s of plan) {
      const tid = ctx.db.normalizeId("todos", s.taskId);
      if (!tid) continue;
      await ctx.db.patch(tid, { dueDate: s.newStartMs, date: s.newStartMs });
      shiftedTasks.push({
        id: s.taskId,
        title: s.title,
        from: formatLocalTimeOnly(s.oldStartMs, tz),
        to: formatLocalTimeOnly(s.newStartMs, tz),
      });
    }
  }

  const shiftedIds = new Set(shiftedTasks.map((s) => s.id));
  const collisionSummaries = collisions
    .filter((c) => !shiftedIds.has(c.id))
    .map((c) => ({
      id: c.id,
      kind: c.kind,
      title: c.title,
      startLocal: formatLocalTimeOnly(c.startMs, tz),
      endLocal: formatLocalTimeOnly(c.endMs, tz),
    }));

  return { shiftedTasks, collisionSummaries };
}

async function pauseOtherRunningTodos(
  ctx: MutationCtx,
  userId: Id<"users"> | string,
  nowMs: number,
  excludeTodoId: string | undefined,
  effects: DomainEffect[]
): Promise<string[]> {
  const pausedNames: string[] = [];
  const running = await ctx.db
    .query("todos")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "in_progress"))
    .take(30);

  for (const other of running) {
    if (other.parentId) continue;
    if (excludeTodoId && String(other._id) === excludeTodoId) continue;
    const worked = computeWorkedMs(other as TaskLike, nowMs);
    const closed = closeSegment(other.timerSegments, other.timerStartTime, nowMs);
    const pauseVal =
      other.timerDirection === "up" || !other.timerDuration
        ? worked
        : Math.max(0, other.timerDuration - worked);
    await ctx.db.patch(other._id, {
      status: "paused",
      timeLeftAtPause: pauseVal,
      timerPausedAt: nowMs,
      timerStartTime: undefined,
      timerSegments: closed.segments,
    });
    effects.push({ type: "cancel_timer", taskId: String(other._id) });
    pausedNames.push(other.text);
  }
  return pausedNames;
}

async function getOrCreateSessionDoc(
  ctx: MutationCtx,
  userId: Id<"users"> | string,
  dayKey: string
): Promise<Doc<"daySessions">> {
  const existing = await ctx.db
    .query("daySessions")
    .withIndex("by_user_dayKey", (q) => q.eq("userId", userId).eq("dayKey", dayKey))
    .first();
  if (existing) return existing;

  const id = await ctx.db.insert("daySessions", {
    userId,
    dayKey,
    wakeBaselineMins: 8 * 60,
    sleepCutoffMins: 2 * 60,
    morningGapStatus: "none",
    mode: "normal",
    streakShieldUsed: false,
    avoidanceFlagged: false,
  });
  return (await ctx.db.get(id))!;
}

function panelMetaForKind(kind: string): { targetPanel?: string; panelLabel?: string } {
  if (kind.startsWith("activity_log")) return { targetPanel: "timeline", panelLabel: "Timeline" };
  if (
    kind.startsWith("todo") ||
    kind.startsWith("timer") ||
    kind.startsWith("subtask") ||
    kind.startsWith("checklist") ||
    kind.startsWith("home_checklist") ||
    kind === "work_session_added" ||
    kind === "break_carved" ||
    kind === "tasks_shifted" ||
    kind === "overtime_bridge"
  ) {
    return { targetPanel: "planner", panelLabel: "Planner & Tasks" };
  }
  if (kind.startsWith("event") || kind.startsWith("reminder")) {
    return { targetPanel: "planner", panelLabel: "Events" };
  }
  if (kind.startsWith("note")) return { targetPanel: "notes", panelLabel: "Notes" };
  if (kind.startsWith("goal") || kind.startsWith("achievement") || kind === "milestone_toggled") {
    return { targetPanel: "goals", panelLabel: "Goals" };
  }
  if (
    kind.startsWith("category") ||
    kind.startsWith("subcategory") ||
    kind.startsWith("project") ||
    kind.startsWith("space") ||
    kind.startsWith("resource") ||
    kind.startsWith("list_item")
  ) {
    return { targetPanel: "spaces", panelLabel: "Spaces" };
  }
  if (kind.startsWith("widget")) return { targetPanel: "widgets", panelLabel: "Widgets" };
  if (kind.startsWith("memory")) return { targetPanel: "memory", panelLabel: "Memory" };
  if (kind.startsWith("day_") || kind === "settings_updated") {
    return { targetPanel: "streak", panelLabel: kind === "settings_updated" ? "Settings" : "Day Control" };
  }
  return {};
}

// ─── On-Demand Read Query ────────────────────────────────────────────────────

export const querySpongyWorkspace = internalQuery({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    nowMs: v.number(),
    timeZoneOffsetMins: v.number(),
    domain: v.string(),
    query: v.optional(v.string()),
    dateKey: v.optional(v.string()),
    windowStartMs: v.optional(v.number()),
    windowEndMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const q = (args.query || "").toLowerCase().trim();
    const targetDayKey = args.dateKey || args.dayKey;

    if (args.domain === "check_collisions") {
      if (typeof args.windowStartMs !== "number" || typeof args.windowEndMs !== "number") {
        return { ok: false, error: "Provide startTime and endTime or durationMinutes." };
      }
      const hits = await detectCollisionsInDb(
        ctx,
        args.userId,
        targetDayKey,
        args.windowStartMs,
        args.windowEndMs,
        new Set(),
        args.nowMs
      );
      return {
        ok: true,
        collisions: hits.map((c) => ({
          id: c.id,
          kind: c.kind,
          title: c.title,
          startLocal: formatLocalTimeOnly(c.startMs, args.timeZoneOffsetMins),
          endLocal: formatLocalTimeOnly(c.endMs, args.timeZoneOffsetMins),
        })),
      };
    }

    if (args.domain === "tasks") {
      const all = await ctx.db
        .query("todos")
        .withIndex("by_user", (qDb) => qDb.eq("userId", args.userId))
        .order("desc")
        .take(150);
      const filtered = all
        .filter((t) => (!t.type || t.type === "task") && (!q || t.text.toLowerCase().includes(q)))
        .slice(0, 25);
      return {
        ok: true,
        items: filtered.map((t) => summarizeTaskState(t as TaskLike, args.nowMs, args.timeZoneOffsetMins)),
      };
    }

    if (args.domain === "logs") {
      const logs = await ctx.db
        .query("activityLogs")
        .withIndex("by_user_dayKey", (qDb) =>
          qDb.eq("userId", args.userId).eq("dayKey", targetDayKey)
        )
        .order("desc")
        .take(60);
      return {
        ok: true,
        dayKey: targetDayKey,
        items: logs
          .filter((l) => !l.isDeleted && (!q || l.title.toLowerCase().includes(q)))
          .map((l) => ({
            id: l._id,
            title: l.title,
            bucket: l.bucket,
            durationMinutes: Math.round((l.durationMs || 0) / 60000),
            ...(l.startTime ? { startLocal: formatLocalTimeOnly(l.startTime, args.timeZoneOffsetMins) } : {}),
            ...(l.endTime ? { endLocal: formatLocalTimeOnly(l.endTime, args.timeZoneOffsetMins) } : {}),
            isFuzzyDuration: l.isFuzzyDuration,
            linkedTodoId: l.linkedTodoId,
          })),
      };
    }

    if (args.domain === "events") {
      const all = await ctx.db
        .query("todos")
        .withIndex("by_user", (qDb) => qDb.eq("userId", args.userId))
        .order("desc")
        .take(120);
      return {
        ok: true,
        items: all
          .filter(
            (t) =>
              (t.type === "reminder" || t.type === "meeting" || t.type === "appointment") &&
              (!q || t.text.toLowerCase().includes(q))
          )
          .slice(0, 25)
          .map((r) => ({
            id: r._id,
            type: r.type,
            title: r.text,
            ...(r.dueDate ? { dueLocal: formatLocalDateTime(r.dueDate, args.timeZoneOffsetMins) } : {}),
            repeatPeriod: r.repeatPeriod,
            location: r.location,
          })),
      };
    }

    if (args.domain === "notes") {
      const all = await ctx.db
        .query("todos")
        .withIndex("by_user_type", (qDb) =>
          qDb.eq("userId", args.userId).eq("type", "note")
        )
        .order("desc")
        .take(40);
      return {
        ok: true,
        items: all
          .filter((n) => !q || n.text.toLowerCase().includes(q) || (n.description || "").toLowerCase().includes(q))
          .slice(0, 15)
          .map((n) => ({ id: n._id, title: n.text, preview: (n.description || "").slice(0, 140) })),
      };
    }

    if (args.domain === "goals") {
      const goals = await ctx.db
        .query("yearlyGoals")
        .withIndex("by_user_year", (qDb) => qDb.eq("userId", args.userId))
        .take(50);
      return {
        ok: true,
        items: goals
          .filter((g) => !q || g.text.toLowerCase().includes(q))
          .slice(0, 25)
          .map((g) => ({
            id: g._id,
            title: g.text,
            year: g.year,
            month: g.month,
            isCompleted: Boolean(g.isCompleted),
            milestones: g.milestones,
          })),
      };
    }

    if (args.domain === "spaces") {
      const cats = await ctx.db
        .query("projectCategories")
        .withIndex("by_user", (qDb) => qDb.eq("userId", args.userId))
        .take(30);
      const projs = await ctx.db
        .query("projects")
        .withIndex("by_user", (qDb) => qDb.eq("userId", args.userId))
        .take(40);
      return {
        ok: true,
        categories: cats.map((c) => ({ id: c._id, name: c.name })),
        projects: projs
          .filter((p) => !q || p.name.toLowerCase().includes(q))
          .map((p) => ({ id: p._id, name: p.name, categoryId: p.categoryId })),
      };
    }

    if (args.domain === "memories") {
      const mems = await ctx.db
        .query("spongyMemories")
        .withIndex("by_user", (qDb) => qDb.eq("userId", args.userId))
        .take(40);
      return {
        ok: true,
        items: mems.map((m) => ({ id: m._id, kind: m.kind, key: m.key, value: m.value })),
      };
    }

    if (args.domain === "widgets") {
      const ws = await ctx.db
        .query("spongyWidgets")
        .withIndex("by_user", (qDb) => qDb.eq("userId", args.userId))
        .take(40);
      return {
        ok: true,
        items: ws.filter((w) => !w.isHidden).map((w) => ({ id: w._id, title: w.title, type: w.widgetType, scope: w.scope })),
      };
    }

    return { ok: false, error: `Unknown domain: ${args.domain}` };
  },
});

// ─── Tool Batch Executor Mutation ────────────────────────────────────────────

export const executeSpongyToolBatch = internalMutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    recordedAt: v.number(),
    timeZoneOffsetMins: v.number(),
    isAudio: v.boolean(),
    calls: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        argsJson: v.string(),
      })
    ),
  },
  handler: async (ctx, args): Promise<ToolExecutionResult[]> => {
    const session = await getOrCreateSessionDoc(ctx, args.userId, args.dayKey);
    const clockCtx: ClockContext = {
      dayKey: args.dayKey,
      recordedAt: args.recordedAt,
      timeZoneOffsetMins: args.timeZoneOffsetMins,
      wakeBaselineMins: session.wakeBaselineMins,
      sleepCutoffMins: session.sleepCutoffMins,
    };
    const tz = args.timeZoneOffsetMins;
    const nowMs = args.recordedAt;
    const results: ToolExecutionResult[] = [];
    const batchId = `tb_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

    for (let i = 0; i < args.calls.length; i++) {
      const call = args.calls[i];
      const rId = `r_${i + 1}_${batchId}`;
      let input: Record<string, any> = {};
      try {
        input = JSON.parse(call.argsJson || "{}");
      } catch {
        results.push({
          toolCallId: call.id,
          name: call.name,
          ok: false,
          errorCode: "MALFORMED_ARGS",
          errorMessage: "Tool arguments must be valid JSON.",
          receipts: [],
          effects: [],
          trace: { tool: call.name, ok: false, summary: "Invalid JSON arguments" },
        });
        continue;
      }

      const receipts: ReceiptItemPayload[] = [];
      const effects: DomainEffect[] = [];

      const fail = (errorCode: string, errorMessage: string, extra?: Record<string, any>): ToolExecutionResult => ({
        toolCallId: call.id,
        name: call.name,
        ok: false,
        errorCode,
        errorMessage,
        result: extra,
        receipts,
        effects,
        trace: { tool: call.name, ok: false, summary: `${errorCode}: ${errorMessage}` },
      });

      const succeed = (
        result: Record<string, any>,
        summary: string,
        targetId?: string,
        extra?: Partial<ToolExecutionResult>
      ): ToolExecutionResult => ({
        toolCallId: call.id,
        name: call.name,
        ok: true,
        result,
        receipts,
        effects,
        trace: { tool: call.name, ok: true, targetId, summary },
        ...extra,
      });

      try {
        // ── 1. manage_day_session ──
        if (call.name === "manage_day_session") {
          const act = String(input.action || "");
          if (act === "start_day") {
            const startRes = resolveSemanticTimeMs(input.startTime, clockCtx, "past");
            const startMs = startRes?.ms ?? nowMs;
            const prev = {
              startedAt: session.startedAt ?? null,
              morningGapStatus: session.morningGapStatus,
            };
            await ctx.db.patch(session._id, {
              startedAt: startMs,
              startSource: "explicit",
              morningGapStatus: "resolved",
              morningGapFromMs: undefined,
              morningGapToMs: undefined,
            });
            const startLocal = formatLocalTimeOnly(startMs, tz);
            const sum = `Started day at ${startLocal}`;
            receipts.push({
              id: rId,
              kind: "day_session",
              summary: sum,
              targetId: String(session._id),
              targetDayKey: args.dayKey,
              targetTimeMs: startMs,
              undone: false,
              canUndo: true,
              undoSnapshot: JSON.stringify({ table: "daySessions", id: session._id, patch: prev }),
              ...panelMetaForKind("day_session"),
            });
            results.push(succeed({ startedAtLocal: startLocal, dayKey: args.dayKey }, sum, String(session._id)));
            continue;
          }
          if (act === "close_day") {
            await ctx.db.patch(session._id, { closedAt: nowMs });
            const sum = `Wrapped up day (${formatLocalTimeOnly(nowMs, tz)})`;
            receipts.push({
              id: rId,
              kind: "day_session",
              summary: sum,
              targetId: String(session._id),
              targetDayKey: args.dayKey,
              undone: false,
              canUndo: false,
              ...panelMetaForKind("day_session"),
            });
            results.push(succeed({ closedAtLocal: formatLocalTimeOnly(nowMs, tz) }, sum, String(session._id)));
            continue;
          }
          if (act === "set_day_mode" && input.dayMode) {
            const mode = input.dayMode as Doc<"daySessions">["mode"];
            const shield = mode === "day_off_planned" || mode === "day_off_unplanned";
            await ctx.db.patch(session._id, { mode, streakShieldUsed: shield || session.streakShieldUsed });
            const sum = `Day mode set to ${mode}`;
            receipts.push({
              id: rId,
              kind: "day_mode",
              summary: sum,
              targetId: String(session._id),
              targetDayKey: args.dayKey,
              undone: false,
              canUndo: false,
              ...panelMetaForKind("day_mode"),
            });
            results.push(succeed({ mode, streakShielded: shield }, sum, String(session._id)));
            continue;
          }
          if (act === "resolve_morning_gap") {
            const resKind =
              input.gapResolution === "errands" || input.gapResolution === "wasted"
                ? input.gapResolution
                : "slept_in";
            await ctx.db.patch(session._id, { morningGapStatus: "resolved" });
            let createdLogId: string | undefined;
            if (
              (resKind === "errands" || resKind === "wasted") &&
              session.morningGapFromMs &&
              session.morningGapToMs &&
              session.morningGapToMs > session.morningGapFromMs
            ) {
              const lid = await ctx.db.insert("activityLogs", {
                userId: args.userId,
                dayKey: args.dayKey,
                title: input.title || (resKind === "errands" ? "Morning errands" : "Morning drift"),
                bucket: resKind === "errands" ? "reactive_work" : "drift",
                actor: "spongy",
                startTime: session.morningGapFromMs,
                endTime: session.morningGapToMs,
                durationMs: session.morningGapToMs - session.morningGapFromMs,
                isFuzzyDuration: false,
                source: args.isAudio ? "voice" : "chat",
                linkStatus: "none",
                undoBatchId: batchId,
                isDeleted: false,
              });
              createdLogId = String(lid);
              receipts.push({
                id: rId,
                kind: "activity_log",
                summary: `Resolved morning gap (${resKind})`,
                targetId: createdLogId,
                targetDayKey: args.dayKey,
                targetTimeMs: session.morningGapFromMs,
                undone: false,
                canUndo: true,
                ...panelMetaForKind("activity_log"),
              });
            }
            results.push(succeed({ gapResolution: resKind, logId: createdLogId }, `Morning gap resolved: ${resKind}`, createdLogId));
            continue;
          }
          results.push(fail("INVALID_ACTION", `Unsupported manage_day_session action: ${act}`));
          continue;
        }

        // ── 2. manage_task ──
        if (call.name === "manage_task") {
          const act = String(input.action || "");

          if (act === "create") {
            const title = String(input.title || "").trim();
            if (!title) {
              results.push(fail("MISSING_TITLE", "Task title is required to create a task."));
              continue;
            }

            // Duplicate check against active/pending same-day tasks
            const existingToday = await ctx.db
              .query("todos")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .order("desc")
              .take(100);
            const dupMatch = existingToday.find(
              (t) =>
                !t.parentId &&
                (!t.type || t.type === "task") &&
                t.status !== "done" &&
                normalizeTextForMatch(t.text) === normalizeTextForMatch(title) &&
                (t.originDayKey === args.dayKey || t.status === "in_progress" || t.status === "paused")
            );
            if (dupMatch && !input.parallel) {
              results.push(
                fail(
                  "TASK_ALREADY_EXISTS",
                  `An active/pending task named "${dupMatch.text}" already exists today. Use manage_task(action="update", todoId="${dupMatch._id}") to modify it instead of creating a duplicate.`,
                  { existingTask: summarizeTaskState(dupMatch as TaskLike, nowMs, tz) }
                )
              );
              continue;
            }

            const tenseHint =
              input.status === "done" || input.startImmediately || input.status === "in_progress"
                ? "past"
                : "future";
            const isDateOnlyStart = isDateOnlyTimeSpec(input.startTime) && !input.endTime;
            const explicitTargetDayKey = extractTargetDayKey(
              input.targetDayKey,
              input.startTime,
              clockCtx
            );
            const win = resolveTimeWindow(
              {
                startTime: isDateOnlyStart ? undefined : input.startTime,
                endTime: input.endTime,
                durationMinutes: input.durationMinutes,
                tenseHint,
              },
              clockCtx
            );
            if (win.error) {
              results.push(fail("INVALID_TIME_WINDOW", win.error));
              continue;
            }

            const taskDayKey = win.startDayKey ?? explicitTargetDayKey ?? args.dayKey;
            const isFutureTargetDay = taskDayKey > args.dayKey;
            const effectiveStatusHint =
              input.status ?? (input.startImmediately ? "in_progress" : "not_started");
            const forceFutureAnytime =
              win.startMs === undefined &&
              win.durationMs === undefined &&
              isFutureTargetDay &&
              effectiveStatusHint === "not_started" &&
              input.timerDirection !== "up";

            const shouldStackSequentially =
              win.startMs === undefined &&
              !input.isFlexible &&
              !forceFutureAnytime &&
              input.status !== "done" &&
              input.status !== "in_progress" &&
              !input.startImmediately &&
              input.timerDirection !== "up" &&
              typeof win.durationMs === "number" &&
              win.durationMs > 0 &&
              !input.parallel;
            let resolvedStartMs = win.startMs;
            if (shouldStackSequentially && win.durationMs) {
              const stackAnchorMs = isFutureTargetDay
                ? dayKeyStartUtcMs(taskDayKey, tz) + (clockCtx.wakeBaselineMins ?? 540) * 60000
                : nowMs;
              const horizonHits = await detectCollisionsInDb(
                ctx,
                args.userId,
                taskDayKey,
                stackAnchorMs - 60_000,
                stackAnchorMs + 36 * 3600_000,
                new Set(),
                nowMs
              );
              resolvedStartMs = findSequentialSlotStartMs(
                horizonHits.map((c) => ({ startMs: c.startMs, endMs: c.endMs })),
                win.durationMs,
                stackAnchorMs
              );
            }

            const fallbackDateMs =
              resolvedStartMs === undefined && explicitTargetDayKey
                ? dayKeyStartUtcMs(explicitTargetDayKey, tz) + 12 * 3600_000
                : undefined;

            const domainRes = buildCreateTaskState({
              title,
              nowMs,
              startMs: resolvedStartMs,
              durationMs: win.durationMs,
              timerDirection:
                input.timerDirection === "up" || input.timerDirection === "down"
                  ? (input.timerDirection as TimerDirection)
                  : undefined,
              requestedStatus: input.status as TaskStatus | undefined,
              startImmediately: Boolean(input.startImmediately),
              isExplicitlyFlexible:
                (Boolean(input.isFlexible) || forceFutureAnytime) && resolvedStartMs === undefined,
              hasElapsedTimeOnly: Boolean(input.hasElapsedTimeOnly),
              parallel: Boolean(input.parallel),
              dayKey: taskDayKey,
              fallbackDateMs,
            });
            if (!domainRes.ok || !domainRes.data) {
              results.push(fail(domainRes.errorCode || "DOMAIN_ERROR", domainRes.errorMessage || "Invalid task configuration."));
              continue;
            }
            const d = domainRes.data;

            const pausedOthers: string[] = [];
            if (d.shouldPauseOthers) {
              const p = await pauseOtherRunningTodos(ctx, args.userId, nowMs, undefined, effects);
              pausedOthers.push(...p);
            }

            const linkedCatId = input.linkedCategoryId
              ? ctx.db.normalizeId("projectCategories", String(input.linkedCategoryId)) ?? undefined
              : undefined;
            const linkedSubCatId = input.linkedSubCategoryId
              ? ctx.db.normalizeId("projectSubCategories", String(input.linkedSubCategoryId)) ?? undefined
              : undefined;
            const linkedGoalId = input.linkedGoalId
              ? ctx.db.normalizeId("yearlyGoals", String(input.linkedGoalId)) ?? undefined
              : undefined;

            const newId = await ctx.db.insert("todos", {
              userId: args.userId,
              text: title,
              description: input.description,
              type: "task",
              status: d.status,
              priority: input.priority,
              date: d.date,
              dueDate: d.dueDate,
              originDayKey: taskDayKey,
              timerDuration: d.timerDuration,
              timerDirection: d.timerDirection,
              timerStartTime: d.timerStartTime,
              timerFirstStartTime: d.timerFirstStartTime,
              timerSegments: d.timerSegments,
              actualDurationMs: d.actualDurationMs,
              completedAt: d.completedAt,
              projectId: typeof input.linkedProjectId === "string" ? input.linkedProjectId : undefined,
              categoryId: linkedCatId,
              subCategoryId: linkedSubCatId,
              goalId: linkedGoalId,
              hashtags: Array.isArray(input.hashtags) ? input.hashtags.filter((h: any) => typeof h === "string") : undefined,
            });

            if (
              d.status === "not_started" &&
              typeof d.dueDate === "number" &&
              d.dueDate > nowMs
            ) {
              await ctx.scheduler.runAt(d.dueDate, internal.notifications.notifyScheduledTaskStart, {
                id: newId,
                expectedDueDate: d.dueDate,
              });
            }

            if (d.status === "done" && d.actualDurationMs) {
              await ctx.db.insert("activityLogs", {
                userId: args.userId,
                dayKey: win.startDayKey ?? args.dayKey,
                title,
                bucket: "planned_focus",
                actor: "spongy",
                startTime: d.dueDate,
                endTime: d.completedAt,
                durationMs: d.actualDurationMs,
                isFuzzyDuration: false,
                source: args.isAudio ? "voice" : "chat",
                linkedTodoId: newId,
                linkedGoalId,
                linkedCategoryId: linkedCatId,
                linkedSubCategoryId: linkedSubCatId,
                linkStatus: linkedGoalId || linkedCatId ? "explicit" : "none",
                undoBatchId: batchId,
                isDeleted: false,
              });
            }

            if (d.status === "in_progress" && d.scheduleDurationMs && d.timerDirection === "down") {
              effects.push({
                type: "schedule_timer",
                taskId: String(newId),
                title,
                durationMs: d.scheduleDurationMs,
              });
            }

            // Detect collisions against the task's window
            const colEnd =
              d.plannedEndMs ??
              (d.status === "in_progress" ? Math.max(nowMs, (d.dueDate ?? nowMs) + 15 * 60000) : (d.dueDate ?? nowMs) + 30 * 60000);
            const rawCols =
              d.dueDate !== undefined
                ? await detectCollisionsInDb(
                    ctx,
                    args.userId,
                    taskDayKey,
                    d.dueDate,
                    colEnd,
                    new Set([String(newId)]),
                    nowMs
                  )
                : [];
            const colOutcome = await applyCollisionPolicy(ctx, rawCols, colEnd, input.conflictPolicy, tz);

            const createdDoc = (await ctx.db.get(newId))!;
            const verb = d.status === "in_progress" ? "Created & started" : d.status === "done" ? "Logged completed" : "Created task";
            let summary = buildTaskReceiptSummary(verb, createdDoc as TaskLike, nowMs, tz);
            if (d.dueDate === undefined && taskDayKey !== args.dayKey) {
              summary = `${summary} · Anytime (${taskDayKey})`;
            } else if (d.dueDate !== undefined && taskDayKey !== args.dayKey && !summary.includes(taskDayKey)) {
              summary = `${summary} (${taskDayKey})`;
            }
            receipts.push({
              id: rId,
              kind: "todo_created",
              summary,
              targetId: String(newId),
              targetDayKey: taskDayKey,
              targetTimeMs: d.dueDate,
              undone: false,
              canUndo: true,
              ...panelMetaForKind("todo_created"),
            });
            results.push(
              succeed(
                {
                  task: summarizeTaskState(createdDoc as TaskLike, nowMs, tz),
                  ...(pausedOthers.length ? { pausedOtherTasks: pausedOthers } : {}),
                  ...(d.alreadyElapsed
                    ? {
                        alreadyElapsed: true,
                        plannedEndLocal: d.plannedEndMs ? formatLocalTimeOnly(d.plannedEndMs, tz) : undefined,
                        overtimeMinutes: Math.round((d.overtimeMs || 0) / 60000),
                      }
                    : {}),
                  ...(colOutcome.shiftedTasks.length ? { shiftedTasks: colOutcome.shiftedTasks } : {}),
                  ...(colOutcome.collisionSummaries.length ? { collisions: colOutcome.collisionSummaries } : {}),
                },
                summary,
                String(newId)
              )
            );
            continue;
          }

          if (act === "update" || act === "complete") {
            const found = await resolveTodoStrict(ctx, args.userId, {
              todoId: input.todoId,
              title: input.title,
              allowSubtask: true,
              types: ["task", "checklist", "reminder", "meeting", "appointment", "note"],
            });
            if (found.ambiguous) {
              results.push(
                fail("AMBIGUOUS_TARGET", `Multiple items match "${input.title}". Ask the user which one they mean.`, {
                  candidates: found.ambiguous.map((c) => summarizeTaskState(c as TaskLike, nowMs, tz)),
                })
              );
              continue;
            }
            if (!found.doc) {
              results.push(fail("NOT_FOUND", `Could not find a task matching "${input.title || input.todoId || ""}".`));
              continue;
            }
            const todo = found.doc;
            const tenseHint =
              act === "complete" || input.status === "done" || input.status === "in_progress"
                ? "past"
                : "neutral";
            const win = resolveTimeWindow(
              {
                startTime: input.startTime,
                endTime: input.endTime,
                durationMinutes: input.durationMinutes,
                tenseHint,
              },
              clockCtx
            );
            if (win.error) {
              results.push(fail("INVALID_TIME_WINDOW", win.error));
              continue;
            }

            const domainRes = buildUpdateTaskPatch(
              { ...(todo as any), _id: String(todo._id) } as TaskLike,
              {
                nowMs,
                title: input.newTitle,
                description: input.description,
                priority: input.priority,
                startMs: win.startMs,
                endMs: win.endMs,
                durationMs: win.durationMs,
                timerDirection:
                  input.timerDirection === "up" || input.timerDirection === "down"
                    ? (input.timerDirection as TimerDirection)
                    : undefined,
                status: act === "complete" ? "done" : (input.status as TaskStatus | undefined),
                hasElapsedTimeOnly: Boolean(input.hasElapsedTimeOnly),
                hashtags: Array.isArray(input.hashtags) ? input.hashtags : undefined,
                projectId: typeof input.linkedProjectId === "string" ? input.linkedProjectId : undefined,
                categoryId: typeof input.linkedCategoryId === "string" ? input.linkedCategoryId : undefined,
                subCategoryId: typeof input.linkedSubCategoryId === "string" ? input.linkedSubCategoryId : undefined,
                goalId: typeof input.linkedGoalId === "string" ? input.linkedGoalId : undefined,
                clearFields: Array.isArray(input.clearFields) ? input.clearFields : undefined,
                parallel: Boolean(input.parallel),
              }
            );
            if (!domainRes.ok || !domainRes.data) {
              results.push(
                fail(domainRes.errorCode || "DOMAIN_ERROR", domainRes.errorMessage || "Update rejected.", {
                  currentTask: summarizeTaskState(todo as TaskLike, nowMs, tz),
                })
              );
              continue;
            }

            if (domainRes.data.shouldPauseOthers) {
              await pauseOtherRunningTodos(ctx, args.userId, nowMs, String(todo._id), effects);
            }

            // Convert `undefined` deletions cleanly for Convex patch
            const convexPatch: Record<string, any> = {};
            for (const [k, val] of Object.entries(domainRes.data.patch)) {
              convexPatch[k] = val;
            }
            if (win.startDayKey && win.startDayKey !== todo.originDayKey) {
              domainRes.data.undoSnapshot.originDayKey = todo.originDayKey ?? null;
              convexPatch.originDayKey = win.startDayKey;
            }
            await ctx.db.patch(todo._id, convexPatch);
            effects.push(...domainRes.data.effects);

            const updatedDoc = (await ctx.db.get(todo._id))!;
            if (
              !updatedDoc.parentId &&
              (!updatedDoc.type || updatedDoc.type === "task") &&
              updatedDoc.status === "not_started" &&
              typeof updatedDoc.dueDate === "number" &&
              updatedDoc.dueDate > nowMs
            ) {
              await ctx.scheduler.runAt(
                updatedDoc.dueDate,
                internal.notifications.notifyScheduledTaskStart,
                {
                  id: updatedDoc._id,
                  expectedDueDate: updatedDoc.dueDate,
                }
              );
            }
            // Keep linked activityLog in sync for completed tasks (and avoid double-logging)
            if (act === "complete" || updatedDoc.status === "done") {
              const dayKey = updatedDoc.originDayKey || args.dayKey;
              const existingLogs = await ctx.db
                .query("activityLogs")
                .withIndex("by_user_dayKey", (q) => q.eq("userId", args.userId).eq("dayKey", dayKey))
                .take(60);
              const linkedLog = existingLogs.find(
                (l) => !l.isDeleted && l.linkedTodoId === todo._id
              );
              const start = updatedDoc.timerFirstStartTime ?? updatedDoc.dueDate;
              const dur = Math.max(
                60000,
                updatedDoc.actualDurationMs ?? computeWorkedMs(updatedDoc as TaskLike, nowMs) ?? 15 * 60000
              );
              const end =
                typeof updatedDoc.completedAt === "number" && start && updatedDoc.completedAt > start
                  ? updatedDoc.completedAt
                  : start
                  ? start + dur
                  : undefined;

              if (linkedLog) {
                await ctx.db.patch(linkedLog._id, {
                  title: updatedDoc.text,
                  startTime: start,
                  endTime: end,
                  durationMs: dur,
                  isFuzzyDuration: !start,
                });
              } else {
                await ctx.db.insert("activityLogs", {
                  userId: args.userId,
                  dayKey,
                  title: updatedDoc.text,
                  bucket: "planned_focus",
                  actor: "spongy",
                  startTime: start,
                  endTime: end,
                  durationMs: dur,
                  isFuzzyDuration: !start,
                  source: args.isAudio ? "voice" : "chat",
                  linkedTodoId: todo._id,
                  linkedGoalId: updatedDoc.goalId,
                  linkedCategoryId: updatedDoc.categoryId,
                  linkStatus: updatedDoc.goalId || updatedDoc.categoryId ? "explicit" : "none",
                  undoBatchId: batchId,
                  isDeleted: false,
                });
              }
            }

            const verb = act === "complete" || convexPatch.status === "done" ? "Completed" : "Updated";
            const summary = buildTaskReceiptSummary(verb, updatedDoc as TaskLike, nowMs, tz);
            receipts.push({
              id: rId,
              kind: act === "complete" ? "todo" : "todo_updated",
              summary,
              targetId: String(todo._id),
              targetDayKey: updatedDoc.originDayKey || args.dayKey,
              targetTimeMs: updatedDoc.dueDate ?? updatedDoc.date,
              undone: false,
              canUndo: true,
              undoSnapshot: JSON.stringify({
                table: "todos",
                id: String(todo._id),
                patch: domainRes.data.undoSnapshot,
              }),
              ...panelMetaForKind(act === "complete" ? "todo" : "todo_updated"),
            });
            results.push(
              succeed(
                {
                  task: summarizeTaskState(updatedDoc as TaskLike, nowMs, tz),
                  changedFields: domainRes.data.changedFields,
                  ...(domainRes.data.alreadyElapsed
                    ? {
                        alreadyElapsed: true,
                        overtimeMinutes: Math.round((domainRes.data.overtimeMs || 0) / 60000),
                      }
                    : {}),
                },
                summary,
                String(todo._id)
              )
            );
            continue;
          }

          if (act === "delete") {
            const found = await resolveTodoStrict(ctx, args.userId, {
              todoId: input.todoId,
              title: input.title,
              allowSubtask: true,
              types: ["task", "checklist", "reminder", "meeting", "appointment", "note"],
            });
            if (found.ambiguous) {
              results.push(
                fail("AMBIGUOUS_TARGET", `Multiple items match "${input.title}". Ask which one to delete.`, {
                  candidates: found.ambiguous.map((c) => summarizeTaskState(c as TaskLike, nowMs, tz)),
                })
              );
              continue;
            }
            if (!found.doc) {
              results.push(fail("NOT_FOUND", `Could not find "${input.title || input.todoId || ""}" to delete.`));
              continue;
            }
            const todo = found.doc;
            // Preserve worked history in activityLogs unless user explicitly asked to delete logs too
            const linkedLogs = await ctx.db
              .query("activityLogs")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .take(200);
            for (const l of linkedLogs) {
              if (l.linkedTodoId !== todo._id) continue;
              if (input.deleteLogsToo) await ctx.db.patch(l._id, { isDeleted: true });
              else await ctx.db.patch(l._id, { linkedTodoId: undefined });
            }
            const children = await ctx.db
              .query("todos")
              .withIndex("by_parent", (q) => q.eq("parentId", todo._id))
              .take(50);
            for (const c of children) await ctx.db.delete(c._id);
            await ctx.db.delete(todo._id);
            effects.push({ type: "cancel_timer", taskId: String(todo._id) });
            const sum = `Deleted: ${todo.text}`;
            receipts.push({
              id: rId,
              kind: "todo_deleted",
              summary: sum,
              targetId: String(todo._id),
              undone: false,
              canUndo: false,
              ...panelMetaForKind("todo_deleted"),
            });
            results.push(succeed({ deletedId: String(todo._id), logsPreserved: !input.deleteLogsToo }, sum, String(todo._id)));
            continue;
          }

          if (act === "split_subtask") {
            const parent = await resolveTodoStrict(ctx, args.userId, {
              todoId: input.todoId,
              title: input.title,
            });
            if (!parent.doc || !input.subtaskTitle) {
              results.push(fail("MISSING_TARGET", "Provide a valid parent task and subtaskTitle."));
              continue;
            }
            const durMins = normalizeNumericInput(input.durationMinutes);
            const durMs = durMins && durMins > 0 ? Math.round(durMins * 60000) : undefined;
            if (durMs && parent.doc.timerDuration) {
              const sibs = await ctx.db
                .query("todos")
                .withIndex("by_parent", (q) => q.eq("parentId", parent.doc!._id))
                .take(50);
              const used = sibs.reduce((s, x) => s + (x.timerDuration || 0), 0);
              if (used + durMs > parent.doc.timerDuration) {
                results.push(
                  fail(
                    "SUBTASK_BUDGET_EXCEEDED",
                    `Subtask (${formatDurationLabel(durMs)}) exceeds remaining parent budget (${formatDurationLabel(Math.max(0, parent.doc.timerDuration - used))}). Offer to expand the parent task or shorten the subtask.`,
                    { requiredMs: used + durMs, availableMs: Math.max(0, parent.doc.timerDuration - used) }
                  )
                );
                continue;
              }
            }
            const subId = await ctx.db.insert("todos", {
              userId: args.userId,
              text: String(input.subtaskTitle).trim(),
              type: "task",
              parentId: parent.doc._id,
              status: "not_started",
              timerDuration: durMs,
              timerDirection: durMs ? "down" : undefined,
              date: nowMs,
              originDayKey: args.dayKey,
            });
            const sum = `Added subtask "${input.subtaskTitle}" under ${parent.doc.text}`;
            receipts.push({
              id: rId,
              kind: "subtask_created",
              summary: sum,
              targetId: String(subId),
              undone: false,
              canUndo: true,
              ...panelMetaForKind("subtask_created"),
            });
            results.push(succeed({ subtaskId: String(subId), parentId: String(parent.doc._id) }, sum, String(subId)));
            continue;
          }

          if (act === "shift_tasks") {
            const targetDk = input.targetDayKey || addDaysToDayKey(args.dayKey, 1);
            const targetDayMs = dayKeyStartUtcMs(targetDk, tz) + 9 * 3600000;
            const exclude = new Set<string>(
              Array.isArray(input.excludeTodoIds) ? input.excludeTodoIds.map(String) : []
            );
            const all = await ctx.db
              .query("todos")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .order("desc")
              .take(150);
            let shiftedCount = 0;
            const shiftedNames: string[] = [];
            for (const t of all) {
              if (t.parentId || (t.type && t.type !== "task")) continue;
              if (t.status === "done" || t.status === "in_progress") continue;
              if (exclude.has(String(t._id))) continue;
              if (t.originDayKey !== args.dayKey && (!t.dueDate || formatLocalDateTime(t.dueDate, tz).slice(0, 10) !== args.dayKey)) {
                continue;
              }
              await ctx.db.patch(t._id, {
                date: targetDayMs,
                dueDate: t.dueDate ? targetDayMs : undefined,
                originDayKey: targetDk,
              });
              shiftedCount++;
              shiftedNames.push(t.text);
            }
            const sum = `Shifted ${shiftedCount} task(s) to ${targetDk}`;
            receipts.push({
              id: rId,
              kind: "tasks_shifted",
              summary: sum,
              targetDayKey: targetDk,
              undone: false,
              canUndo: false,
              ...panelMetaForKind("tasks_shifted"),
            });
            results.push(succeed({ shiftedCount, targetDayKey: targetDk, tasks: shiftedNames }, sum));
            continue;
          }

          if (act === "clear_todos") {
            const scope = String(input.scope || "completed");
            const all = await ctx.db
              .query("todos")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .take(250);
            const targets = all.filter((t) => {
              if (t.parentId || (t.type && t.type !== "task")) return false;
              if (scope === "all") return true;
              if (scope === "today_completed") return t.status === "done" && t.originDayKey === args.dayKey;
              return t.status === "done";
            });
            if (!input.confirmed) {
              results.push(
                fail(
                  "CONFIRMATION_REQUIRED",
                  `This will permanently delete ${targets.length} task(s) (scope: ${scope}). Ask the user to confirm before calling again with confirmed: true.`,
                  { count: targets.length, scope }
                )
              );
              continue;
            }
            for (const t of targets) {
              await ctx.db.delete(t._id);
            }
            const sum = `Cleared ${targets.length} task(s) (${scope})`;
            receipts.push({
              id: rId,
              kind: "todo_deleted",
              summary: sum,
              undone: false,
              canUndo: false,
              ...panelMetaForKind("todo_deleted"),
            });
            results.push(succeed({ deletedCount: targets.length, scope }, sum));
            continue;
          }

          results.push(fail("INVALID_ACTION", `Unsupported manage_task action: ${act}`));
          continue;
        }

        // ── 3. control_timer ──
        if (call.name === "control_timer") {
          const act = String(input.action || "");
          const found = await resolveTodoStrict(ctx, args.userId, {
            todoId: input.todoId,
            title: input.title,
            preferRunning: act === "pause" || act === "carve_break" || act === "reconcile_overtime",
            preferPaused: act === "start" || act === "resume",
            allowSubtask: true,
          });
          if (found.ambiguous) {
            results.push(
              fail("AMBIGUOUS_TARGET", `Multiple tasks match "${input.title}". Ask the user which one.`, {
                candidates: found.ambiguous.map((c) => summarizeTaskState(c as TaskLike, nowMs, tz)),
              })
            );
            continue;
          }
          if (!found.doc) {
            results.push(fail("NOT_FOUND", `No matching task found for timer action "${act}".`));
            continue;
          }
          const todo = found.doc;

          if (act === "add_work_session") {
            const win = resolveTimeWindow(
              {
                startTime: input.startTime,
                endTime: input.endTime,
                durationMinutes: input.durationMinutes,
                tenseHint: "past",
                inferStartFromDurationIfFinished: input.sessionMode !== "append_fuzzy",
              },
              clockCtx
            );
            if (win.error || !win.durationMs) {
              results.push(fail("INVALID_SESSION_TIME", win.error || "Provide durationMinutes (or startTime + endTime)."));
              continue;
            }
            const mode =
              input.sessionMode === "append_fuzzy" || input.sessionMode === "extend_last_segment"
                ? input.sessionMode
                : "append_timed";

            const tr = buildAddWorkSessionTransition(
              { ...(todo as any), _id: String(todo._id) } as TaskLike,
              {
                mode,
                nowMs,
                startMs: win.startMs,
                endMs: win.endMs,
                durationMs: win.durationMs,
                stillWorking: Boolean(input.stillWorking),
              }
            );
            if (!tr.ok || !tr.data) {
              results.push(fail(tr.errorCode || "SESSION_ERROR", tr.errorMessage || "Could not add work session."));
              continue;
            }

            if (tr.data.shouldPauseOthers) {
              await pauseOtherRunningTodos(ctx, args.userId, nowMs, String(todo._id), effects);
            }

            await ctx.db.patch(todo._id, tr.data.patch);

            // Mirror session as an activityLog so the Nizamy wheel displays both morning + afternoon capsules cleanly!
            const logStart = tr.data.sessionStartMs;
            const logEnd = tr.data.sessionEndMs;
            const logDayKey = logStart ? formatLocalDateTime(logStart, tz).slice(0, 10) : args.dayKey;
            const logId = await ctx.db.insert("activityLogs", {
              userId: args.userId,
              dayKey: logDayKey,
              title: todo.text,
              bucket: "planned_focus",
              actor: "spongy",
              startTime: mode === "append_fuzzy" ? undefined : logStart,
              endTime: mode === "append_fuzzy" ? undefined : logEnd,
              durationMs: tr.data.addedMs,
              isFuzzyDuration: mode === "append_fuzzy",
              source: args.isAudio ? "voice" : "chat",
              linkedTodoId: todo._id,
              linkedProjectId: todo.projectId ? ctx.db.normalizeId("projects", todo.projectId) ?? undefined : undefined,
              linkedGoalId: todo.goalId,
              linkStatus: "explicit",
              undoBatchId: batchId,
              isDeleted: false,
            });

            let colOutcome: { shiftedTasks: any[]; collisionSummaries: any[] } = {
              shiftedTasks: [],
              collisionSummaries: [],
            };
            if (tr.data.collisionWindow) {
              const hits = await detectCollisionsInDb(
                ctx,
                args.userId,
                logDayKey,
                tr.data.collisionWindow.startMs,
                tr.data.collisionWindow.endMs,
                new Set([String(todo._id), String(logId)]),
                nowMs
              );
              colOutcome = await applyCollisionPolicy(
                ctx,
                hits,
                tr.data.collisionWindow.endMs,
                input.conflictPolicy,
                tz
              );
            }

            const rangeStr =
              mode === "append_fuzzy"
                ? "flexible"
                : `${formatLocalTimeOnly(logStart!, tz)}–${formatLocalTimeOnly(logEnd!, tz)}`;
            const sum = `${todo.text} · +${formatDurationLabel(tr.data.addedMs)} session (${rangeStr} · Total: ${formatDurationLabel(tr.data.totalWorkedMs)})`;
            receipts.push({
              id: rId,
              kind: "work_session_added",
              summary: sum,
              targetId: String(todo._id),
              targetDayKey: logDayKey,
              targetTimeMs: logStart,
              undone: false,
              canUndo: true,
              undoSnapshot: JSON.stringify({
                table: "todos",
                id: String(todo._id),
                patch: tr.data.undoSnapshot,
                deleteLogId: String(logId),
              }),
              ...panelMetaForKind("work_session_added"),
            });
            results.push(
              succeed(
                {
                  taskId: String(todo._id),
                  mode,
                  addedMinutes: Math.round(tr.data.addedMs / 60000),
                  totalWorkedMinutes: Math.round(tr.data.totalWorkedMs / 60000),
                  sessionRange: rangeStr,
                  stillWorking: Boolean(input.stillWorking),
                  ...(colOutcome.shiftedTasks.length ? { shiftedTasks: colOutcome.shiftedTasks } : {}),
                  ...(colOutcome.collisionSummaries.length ? { collisions: colOutcome.collisionSummaries } : {}),
                },
                sum,
                String(todo._id)
              )
            );
            continue;
          }

          if (act === "carve_break") {
            const win = resolveTimeWindow(
              {
                startTime: input.startTime,
                endTime: input.endTime,
                durationMinutes: input.durationMinutes ?? input.breakDurationMinutes,
                tenseHint: "past",
                inferStartFromDurationIfFinished: true,
              },
              clockCtx
            );
            if (win.error || !win.startMs || !win.endMs) {
              results.push(fail("INVALID_BREAK_TIME", win.error || "Provide break startTime/endTime or durationMinutes."));
              continue;
            }
            const tr = buildCarveBreakTransition(
              { ...(todo as any), _id: String(todo._id) } as TaskLike,
              win.startMs,
              win.endMs,
              nowMs
            );
            if (!tr.ok || !tr.data) {
              results.push(fail(tr.errorCode || "CARVE_ERROR", tr.errorMessage || "Could not carve break."));
              continue;
            }
            await ctx.db.patch(todo._id, tr.data.patch);
            effects.push(...tr.data.effects);
            const restLogId = await ctx.db.insert("activityLogs", {
              userId: args.userId,
              dayKey: args.dayKey,
              title: `Break (${todo.text})`,
              bucket: "rest",
              actor: "spongy",
              startTime: win.startMs,
              endTime: win.endMs,
              durationMs: tr.data.breakDurationMs,
              isFuzzyDuration: false,
              source: args.isAudio ? "voice" : "chat",
              linkStatus: "none",
              undoBatchId: batchId,
              isDeleted: false,
            });
            const sum = `Carved ${formatDurationLabel(tr.data.breakDurationMs)} break (${formatLocalTimeOnly(win.startMs, tz)}–${formatLocalTimeOnly(win.endMs, tz)}) from ${todo.text}`;
            receipts.push({
              id: rId,
              kind: "break_carved",
              summary: sum,
              targetId: String(todo._id),
              targetDayKey: args.dayKey,
              targetTimeMs: win.startMs,
              undone: false,
              canUndo: true,
              undoSnapshot: JSON.stringify({
                table: "todos",
                id: String(todo._id),
                patch: tr.data.undoSnapshot,
                deleteLogId: String(restLogId),
              }),
              ...panelMetaForKind("break_carved"),
            });
            results.push(succeed({ taskId: String(todo._id), restLogId: String(restLogId) }, sum, String(todo._id)));
            continue;
          }

          if (act === "start" || act === "resume" || act === "pause" || act === "reset" || act === "remove") {
            const win = resolveTimeWindow(
              {
                startTime: input.startTime,
                endTime: input.endTime,
                durationMinutes: input.durationMinutes,
                tenseHint: "past",
              },
              clockCtx
            );
            if (act === "remove") {
              const prev = {
                timerDuration: todo.timerDuration ?? null,
                timerDirection: todo.timerDirection ?? null,
                timerStartTime: todo.timerStartTime ?? null,
                timeLeftAtPause: todo.timeLeftAtPause ?? null,
                status: todo.status ?? null,
              };
              await ctx.db.patch(todo._id, {
                timerDuration: undefined,
                timerDirection: undefined,
                timerStartTime: undefined,
                timerFirstStartTime: undefined,
                timeLeftAtPause: undefined,
                timerPausedAt: undefined,
                status: "not_started",
              });
              effects.push({ type: "cancel_timer", taskId: String(todo._id) });
              const sum = `Removed timer from: ${todo.text}`;
              receipts.push({
                id: rId,
                kind: "timer_reset",
                summary: sum,
                targetId: String(todo._id),
                undone: false,
                canUndo: true,
                undoSnapshot: JSON.stringify({ table: "todos", id: String(todo._id), patch: prev }),
                ...panelMetaForKind("timer_reset"),
              });
              results.push(succeed({ taskId: String(todo._id) }, sum, String(todo._id)));
              continue;
            }
            if (act === "reset") {
              await ctx.db.patch(todo._id, {
                status: "not_started",
                timerStartTime: undefined,
                timerFirstStartTime: undefined,
                timeLeftAtPause: undefined,
                timerPausedAt: undefined,
                timerSegments: undefined,
              });
              effects.push({ type: "cancel_timer", taskId: String(todo._id) });
              const sum = `Reset timer: ${todo.text}`;
              receipts.push({
                id: rId,
                kind: "timer_reset",
                summary: sum,
                targetId: String(todo._id),
                undone: false,
                canUndo: false,
                ...panelMetaForKind("timer_reset"),
              });
              results.push(succeed({ taskId: String(todo._id) }, sum, String(todo._id)));
              continue;
            }

            const targetStatus: TaskStatus = act === "pause" ? "paused" : "in_progress";
            const tr = buildUpdateTaskPatch(
              { ...(todo as any), _id: String(todo._id) } as TaskLike,
              {
                nowMs,
                status: targetStatus,
                startMs: win.startMs,
                endMs: win.endMs,
                durationMs: win.durationMs,
                timerDirection:
                  input.timerDirection === "up" || input.timerDirection === "down"
                    ? (input.timerDirection as TimerDirection)
                    : undefined,
                hasElapsedTimeOnly: Boolean(input.hasElapsedTimeOnly),
                parallel: Boolean(input.parallel),
              }
            );
            if (!tr.ok || !tr.data) {
              results.push(fail(tr.errorCode || "TIMER_ERROR", tr.errorMessage || "Timer update failed."));
              continue;
            }
            if (tr.data.shouldPauseOthers) {
              await pauseOtherRunningTodos(ctx, args.userId, nowMs, String(todo._id), effects);
            }
            await ctx.db.patch(todo._id, tr.data.patch);
            effects.push(...tr.data.effects);
            const updatedDoc = (await ctx.db.get(todo._id))!;
            if (
              !updatedDoc.parentId &&
              (!updatedDoc.type || updatedDoc.type === "task") &&
              updatedDoc.status === "not_started" &&
              typeof updatedDoc.dueDate === "number" &&
              updatedDoc.dueDate > nowMs
            ) {
              await ctx.scheduler.runAt(
                updatedDoc.dueDate,
                internal.notifications.notifyScheduledTaskStart,
                {
                  id: updatedDoc._id,
                  expectedDueDate: updatedDoc.dueDate,
                }
              );
            }
            const verb = act === "pause" ? "Paused timer" : "Started timer";
            const sum = buildTaskReceiptSummary(verb, updatedDoc as TaskLike, nowMs, tz);
            receipts.push({
              id: rId,
              kind: act === "pause" ? "timer_paused" : "timer_started",
              summary: sum,
              targetId: String(todo._id),
              targetDayKey: args.dayKey,
              targetTimeMs: updatedDoc.dueDate,
              undone: false,
              canUndo: true,
              undoSnapshot: JSON.stringify({
                table: "todos",
                id: String(todo._id),
                patch: tr.data.undoSnapshot,
              }),
              ...panelMetaForKind(act === "pause" ? "timer_paused" : "timer_started"),
            });
            results.push(succeed({ task: summarizeTaskState(updatedDoc as TaskLike, nowMs, tz) }, sum, String(todo._id)));
            continue;
          }

          if (act === "reconcile_overtime") {
            const breakMins = normalizeNumericInput(input.breakDurationMinutes) ?? 0;
            const breakMs = Math.max(0, breakMins * 60000);
            const start = todo.timerFirstStartTime ?? todo.dueDate ?? nowMs - 30 * 60000;
            const netMs = Math.max(60000, nowMs - start - breakMs);
            await ctx.db.patch(todo._id, {
              status: "done",
              completedAt: nowMs,
              actualDurationMs: netMs,
              timerStartTime: undefined,
              timeLeftAtPause: undefined,
            });
            await ctx.db.insert("activityLogs", {
              userId: args.userId,
              dayKey: args.dayKey,
              title: todo.text,
              bucket: "planned_focus",
              actor: "spongy",
              startTime: start,
              endTime: nowMs,
              durationMs: netMs,
              isFuzzyDuration: false,
              source: args.isAudio ? "voice" : "chat",
              linkedTodoId: todo._id,
              linkStatus: "explicit",
              undoBatchId: batchId,
              isDeleted: false,
            });
            const sum = `Completed ${todo.text} (${formatDurationLabel(netMs)} net)`;
            receipts.push({
              id: rId,
              kind: "overtime_bridge",
              summary: sum,
              targetId: String(todo._id),
              undone: false,
              canUndo: false,
              ...panelMetaForKind("overtime_bridge"),
            });
            results.push(succeed({ taskId: String(todo._id), netMinutes: Math.round(netMs / 60000) }, sum, String(todo._id)));
            continue;
          }

          results.push(fail("INVALID_ACTION", `Unsupported control_timer action: ${act}`));
          continue;
        }

        // ── 4. manage_activity_log ──
        if (call.name === "manage_activity_log") {
          const act = String(input.action || "");
          if (act === "log") {
            const win = resolveTimeWindow(
              {
                startTime: input.startTime,
                endTime: input.endTime,
                durationMinutes: input.durationMinutes,
                tenseHint: "past",
                inferStartFromDurationIfFinished: !input.isFuzzyDuration,
              },
              clockCtx
            );
            if (win.error) {
              results.push(fail("INVALID_TIME_WINDOW", win.error));
              continue;
            }
            const bucket =
              input.bucket === "reactive_work" || input.bucket === "rest" || input.bucket === "drift"
                ? input.bucket
                : "planned_focus";
            const isFuzzy = Boolean(input.isFuzzyDuration || win.startMs === undefined);
            const durMs = Math.max(60000, win.durationMs ?? 30 * 60000);
            const targetDayKey = win.startDayKey ?? args.dayKey;
            const title = String(input.title || "Activity").trim();

            const logId = await ctx.db.insert("activityLogs", {
              userId: args.userId,
              dayKey: targetDayKey,
              title,
              bucket,
              actor: "spongy",
              startTime: isFuzzy ? undefined : win.startMs,
              endTime: isFuzzy ? undefined : win.endMs,
              durationMs: durMs,
              isFuzzyDuration: isFuzzy,
              parallelLaneGroupId: input.parallel ? `par_${batchId}` : undefined,
              parentEnvelopeId: input.carveOutFromLogId
                ? ctx.db.normalizeId("activityLogs", String(input.carveOutFromLogId)) ?? undefined
                : undefined,
              source: args.isAudio ? "voice" : "chat",
              linkedTodoId: input.todoId
                ? ctx.db.normalizeId("todos", String(input.todoId)) ?? undefined
                : undefined,
              linkedProjectId: input.linkedProjectId
                ? ctx.db.normalizeId("projects", String(input.linkedProjectId)) ?? undefined
                : undefined,
              linkedCategoryId: input.linkedCategoryId
                ? ctx.db.normalizeId("projectCategories", String(input.linkedCategoryId)) ?? undefined
                : undefined,
              linkedGoalId: input.linkedGoalId
                ? ctx.db.normalizeId("yearlyGoals", String(input.linkedGoalId)) ?? undefined
                : undefined,
              linkStatus:
                input.linkedProjectId || input.linkedGoalId || input.linkedCategoryId
                  ? "explicit"
                  : "none",
              undoBatchId: batchId,
              isDeleted: false,
            });

            if (input.markTodoDone && input.todoId) {
              const tid = ctx.db.normalizeId("todos", String(input.todoId));
              if (tid) {
                await ctx.db.patch(tid, { status: "done", completedAt: nowMs, actualDurationMs: durMs });
              }
            }

            const rangeLabel = isFuzzy
              ? `${formatDurationLabel(durMs)} (flexible)`
              : `${formatLocalTimeOnly(win.startMs!, tz)}–${formatLocalTimeOnly(win.endMs!, tz)}`;
            const sum = `Logged: ${title} · ${rangeLabel}`;
            receipts.push({
              id: rId,
              kind: "activity_log",
              summary: sum,
              targetId: String(logId),
              targetDayKey,
              targetTimeMs: isFuzzy ? undefined : win.startMs,
              undone: false,
              canUndo: true,
              ...panelMetaForKind("activity_log"),
            });
            results.push(succeed({ logId: String(logId), dayKey: targetDayKey, range: rangeLabel }, sum, String(logId)));
            continue;
          }

          if (act === "update" && input.logId) {
            const lid = ctx.db.normalizeId("activityLogs", String(input.logId));
            const log = lid ? await ctx.db.get(lid) : null;
            if (!log || log.userId !== args.userId) {
              results.push(fail("NOT_FOUND", "Activity log not found."));
              continue;
            }
            const prev: Record<string, any> = {};
            const patch: Record<string, any> = {};
            if (input.title) { prev.title = log.title; patch.title = String(input.title); }
            if (input.bucket) { prev.bucket = log.bucket; patch.bucket = input.bucket; }
            const win = resolveTimeWindow(
              {
                startTime: input.startTime,
                endTime: input.endTime,
                durationMinutes: input.durationMinutes,
                tenseHint: "past",
              },
              clockCtx
            );
            if (win.startMs !== undefined) { prev.startTime = log.startTime ?? null; patch.startTime = win.startMs; patch.isFuzzyDuration = false; }
            if (win.endMs !== undefined) { prev.endTime = log.endTime ?? null; patch.endTime = win.endMs; }
            if (win.durationMs !== undefined) { prev.durationMs = log.durationMs; patch.durationMs = win.durationMs; }
            if (Object.keys(patch).length === 0) {
              results.push(fail("NO_CHANGES_APPLIED", "No log fields changed."));
              continue;
            }
            await ctx.db.patch(log._id, patch);
            const sum = `Updated log: ${patch.title || log.title}`;
            receipts.push({
              id: rId,
              kind: "activity_log_update",
              summary: sum,
              targetId: String(log._id),
              targetDayKey: log.dayKey,
              undone: false,
              canUndo: true,
              undoSnapshot: JSON.stringify({ table: "activityLogs", id: String(log._id), patch: prev }),
              ...panelMetaForKind("activity_log_update"),
            });
            results.push(succeed({ logId: String(log._id), changed: Object.keys(patch) }, sum, String(log._id)));
            continue;
          }

          if (act === "delete" && input.logId) {
            const lid = ctx.db.normalizeId("activityLogs", String(input.logId));
            const log = lid ? await ctx.db.get(lid) : null;
            if (!log || log.userId !== args.userId) {
              results.push(fail("NOT_FOUND", "Activity log not found."));
              continue;
            }
            await ctx.db.patch(log._id, { isDeleted: true });
            const sum = `Removed log: ${log.title}`;
            receipts.push({
              id: rId,
              kind: "activity_log_deleted",
              summary: sum,
              targetId: String(log._id),
              undone: false,
              canUndo: true,
              ...panelMetaForKind("activity_log_deleted"),
            });
            results.push(succeed({ logId: String(log._id) }, sum, String(log._id)));
            continue;
          }

          if (act === "restore" && input.logId) {
            const lid = ctx.db.normalizeId("activityLogs", String(input.logId));
            if (lid) await ctx.db.patch(lid, { isDeleted: false });
            const sum = "Restored activity log";
            receipts.push({ id: rId, kind: "activity_log_update", summary: sum, targetId: String(lid), undone: false, canUndo: false, ...panelMetaForKind("activity_log_update") });
            results.push(succeed({ logId: String(lid) }, sum, String(lid)));
            continue;
          }

          if (act === "activate_to_live_task" && input.logId) {
            const lid = ctx.db.normalizeId("activityLogs", String(input.logId));
            const log = lid ? await ctx.db.get(lid) : null;
            if (!log || log.userId !== args.userId || log.isDeleted) {
              results.push(fail("NOT_FOUND", "Activity log not found to activate."));
              continue;
            }
            await pauseOtherRunningTodos(ctx, args.userId, nowMs, undefined, effects);
            const startTs = log.startTime ?? nowMs;
            const durMs = log.durationMs > 0 ? log.durationMs : undefined;
            const newTid = await ctx.db.insert("todos", {
              userId: args.userId,
              text: log.title,
              type: "task",
              status: "in_progress",
              date: startTs,
              dueDate: startTs,
              originDayKey: log.dayKey,
              timerDuration: durMs,
              timerDirection: durMs ? "down" : "up",
              timerStartTime: startTs,
              timerFirstStartTime: startTs,
              timerSegments: [{ startedAt: startTs }],
            });
            await ctx.db.patch(log._id, { linkedTodoId: newTid, linkStatus: "explicit" });
            if (durMs) {
              const rem = Math.max(1000, durMs - Math.max(0, nowMs - startTs));
              effects.push({ type: "schedule_timer", taskId: String(newTid), title: log.title, durationMs: rem });
            }
            const sum = `Activated live task: ${log.title}`;
            receipts.push({ id: rId, kind: "timer_started", summary: sum, targetId: String(newTid), undone: false, canUndo: true, ...panelMetaForKind("timer_started") });
            results.push(succeed({ todoId: String(newTid) }, sum, String(newTid)));
            continue;
          }

          results.push(fail("INVALID_ACTION", `Unsupported manage_activity_log action: ${act}`));
          continue;
        }

        // ── 5. manage_event ──
        if (call.name === "manage_event") {
          const act = String(input.action || "");
          if (act === "create") {
            const title = String(input.title || "").trim();
            const dueRes = resolveSemanticTimeMs(input.dueTime, clockCtx, "future");
            if (!title) {
              results.push(fail("MISSING_TITLE", "Event title is required."));
              continue;
            }
            const eventType =
              input.eventType === "meeting" || input.eventType === "appointment"
                ? input.eventType
                : "reminder";
            const dueMs = dueRes?.ms ?? nowMs;
            const id = await ctx.db.insert("todos", {
              userId: args.userId,
              text: title,
              description: input.description,
              type: eventType,
              status: "not_started",
              date: dueMs,
              dueDate: dueMs,
              originDayKey: dueRes?.dayKey ?? args.dayKey,
              location: input.location,
              meetingLink: input.meetingLink,
              repeatPeriod: input.repeatPeriod && input.repeatPeriod !== "none" ? input.repeatPeriod : undefined,
              repeatCount: input.repeatPeriod && input.repeatPeriod !== "none" ? input.repeatCount : undefined,
            });
            effects.push({
              type: "schedule_reminder",
              taskId: String(id),
              title,
              dueDate: dueMs,
              repeatPeriod: input.repeatPeriod && input.repeatPeriod !== "none" ? input.repeatPeriod : undefined,
              repeatCount: input.repeatCount,
            });
            const sum = `Scheduled ${eventType}: ${title} (${formatLocalDateTime(dueMs, tz)})`;
            receipts.push({
              id: rId,
              kind: eventType === "reminder" ? "reminder_created" : "event_created",
              summary: sum,
              targetId: String(id),
              targetDayKey: dueRes?.dayKey ?? args.dayKey,
              targetTimeMs: dueMs,
              undone: false,
              canUndo: true,
              ...panelMetaForKind("event_created"),
            });
            results.push(succeed({ eventId: String(id), dueLocal: formatLocalDateTime(dueMs, tz) }, sum, String(id)));
            continue;
          }
          if (act === "update" || act === "delete") {
            const found = await resolveTodoStrict(ctx, args.userId, {
              todoId: input.todoId,
              title: input.title,
              types: ["reminder", "meeting", "appointment"],
            });
            if (!found.doc) {
              results.push(fail("NOT_FOUND", `Could not find event "${input.title || input.todoId || ""}".`));
              continue;
            }
            if (act === "delete") {
              await ctx.db.delete(found.doc._id);
              effects.push({ type: "cancel_reminder", taskId: String(found.doc._id) });
              const sum = `Deleted event: ${found.doc.text}`;
              receipts.push({ id: rId, kind: "todo_deleted", summary: sum, targetId: String(found.doc._id), undone: false, canUndo: false, ...panelMetaForKind("todo_deleted") });
              results.push(succeed({ deletedId: String(found.doc._id) }, sum, String(found.doc._id)));
              continue;
            }
            const patch: Record<string, any> = {};
            const dueRes = resolveSemanticTimeMs(input.dueTime, clockCtx, "future");
            if (input.newTitle) patch.text = String(input.newTitle);
            if (input.description !== undefined) patch.description = input.description;
            if (input.location !== undefined) patch.location = input.location;
            if (input.meetingLink !== undefined) patch.meetingLink = input.meetingLink;
            if (dueRes) { patch.dueDate = dueRes.ms; patch.date = dueRes.ms; }
            if (input.repeatPeriod !== undefined) {
              patch.repeatPeriod = input.repeatPeriod === "none" ? undefined : input.repeatPeriod;
              patch.repeatCount = input.repeatPeriod === "none" ? undefined : input.repeatCount;
            }
            await ctx.db.patch(found.doc._id, patch);
            if (dueRes) {
              effects.push({ type: "cancel_reminder", taskId: String(found.doc._id) });
              effects.push({
                type: "schedule_reminder",
                taskId: String(found.doc._id),
                title: patch.text || found.doc.text,
                dueDate: dueRes.ms,
                repeatPeriod: patch.repeatPeriod ?? found.doc.repeatPeriod,
                repeatCount: patch.repeatCount ?? found.doc.repeatCount,
              });
            }
            const sum = `Updated event: ${patch.text || found.doc.text}`;
            receipts.push({ id: rId, kind: "todo_updated", summary: sum, targetId: String(found.doc._id), undone: false, canUndo: false, ...panelMetaForKind("event_created") });
            results.push(succeed({ eventId: String(found.doc._id) }, sum, String(found.doc._id)));
            continue;
          }
          results.push(fail("INVALID_ACTION", `Unsupported manage_event action: ${act}`));
          continue;
        }

        // ── 6. manage_checklist ──
        if (call.name === "manage_checklist") {
          const act = String(input.action || "");
          if (act === "create_home_checklist" && input.text) {
            const id = await ctx.db.insert("todos", {
              userId: args.userId,
              text: String(input.text).trim(),
              type: "checklist",
              status: "not_started",
              date: nowMs,
              originDayKey: args.dayKey,
            });
            const sum = `Created checklist: ${input.text}`;
            receipts.push({ id: rId, kind: "home_checklist_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("home_checklist_created") });
            results.push(succeed({ checklistId: String(id) }, sum, String(id)));
            continue;
          }
          if (act === "add_task_item" && input.todoId && input.text) {
            const tid = ctx.db.normalizeId("todos", String(input.todoId));
            if (!tid) { results.push(fail("NOT_FOUND", "Invalid todoId.")); continue; }
            const id = await ctx.db.insert("taskChecklists", {
              userId: args.userId,
              todoId: tid,
              text: String(input.text).trim(),
              isCompleted: false,
            });
            const sum = `Added checklist item: ${input.text}`;
            receipts.push({ id: rId, kind: "checklist_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("checklist_created") });
            results.push(succeed({ itemId: String(id) }, sum, String(id)));
            continue;
          }
          if ((act === "toggle_task_item" || act === "delete_task_item") && input.itemId) {
            const id = ctx.db.normalizeId("taskChecklists", String(input.itemId));
            if (!id) { results.push(fail("NOT_FOUND", "Checklist item not found.")); continue; }
            if (act === "delete_task_item") {
              await ctx.db.delete(id);
            } else {
              const row = await ctx.db.get(id);
              await ctx.db.patch(id, { isCompleted: typeof input.isCompleted === "boolean" ? input.isCompleted : !row?.isCompleted });
            }
            const sum = act === "delete_task_item" ? "Deleted checklist item" : "Updated checklist item";
            receipts.push({ id: rId, kind: "todo_updated", summary: sum, undone: false, canUndo: false, ...panelMetaForKind("todo_updated") });
            results.push(succeed({ itemId: String(id) }, sum));
            continue;
          }
          if (act === "add_project_item" && input.projectId && input.text) {
            const pid = ctx.db.normalizeId("projects", String(input.projectId));
            if (!pid) { results.push(fail("NOT_FOUND", "Project not found.")); continue; }
            const id = await ctx.db.insert("projectChecklists", {
              userId: args.userId,
              projectId: pid,
              text: String(input.text).trim(),
              isCompleted: false,
            });
            const sum = `Added project item: ${input.text}`;
            receipts.push({ id: rId, kind: "project_checklist_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("project_checklist_created") });
            results.push(succeed({ itemId: String(id) }, sum, String(id)));
            continue;
          }
          if (act === "add_list_item" && input.text) {
            const listType = input.listType === "bullet" || input.listType === "toggle" ? input.listType : "checklist";
            const cid = input.categoryId ? ctx.db.normalizeId("projectCategories", String(input.categoryId)) ?? undefined : undefined;
            const scid = input.subCategoryId ? ctx.db.normalizeId("projectSubCategories", String(input.subCategoryId)) ?? undefined : undefined;
            const id = await ctx.db.insert("categoryItems", {
              userId: args.userId,
              categoryId: cid,
              subCategoryId: scid,
              date: input.listScope === "planner" ? dayKeyStartUtcMs(args.dayKey, tz) : undefined,
              listType,
              text: String(input.text).trim(),
              isCompleted: false,
            });
            const sum = `Added list item: ${input.text}`;
            receipts.push({ id: rId, kind: "list_item_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("list_item_created") });
            results.push(succeed({ itemId: String(id) }, sum, String(id)));
            continue;
          }
          results.push(fail("INVALID_ACTION", `Missing fields or unsupported manage_checklist action: ${act}`));
          continue;
        }

        // ── 7. manage_goal ──
        if (call.name === "manage_goal") {
          const act = String(input.action || "");
          const yr = Number(args.dayKey.slice(0, 4));
          const mo = Number(args.dayKey.slice(5, 7)) - 1;
          if (act === "create" && input.title) {
            const targetYear = typeof input.goalYear === "number" ? input.goalYear : yr;
            const hasExplicitMonth = input.goalMonth !== undefined && input.goalMonth !== null;
            const targetMonth = hasExplicitMonth ? Number(input.goalMonth) : mo;
            if (!Number.isInteger(targetMonth) || targetMonth < 0 || targetMonth > 11) {
              results.push(
                fail(
                  "INVALID_MONTH",
                  "goalMonth must be an integer 0..11 (0=Jan, 1=Feb, ..., 11=Dec). For example, next month after Dec 2026 is goalYear=2027, goalMonth=0."
                )
              );
              continue;
            }
            const milestones = Array.isArray(input.milestones)
              ? input.milestones
                  .filter((m: any) => typeof m === "string" && m.trim())
                  .map((m: string, mi: number) => ({
                    id: `ms_${nowMs}_${mi}`,
                    text: m.trim(),
                    isCompleted: false,
                  }))
              : undefined;
            const id = await ctx.db.insert("yearlyGoals", {
              userId: args.userId,
              year: targetYear,
              month: targetMonth,
              day: typeof input.goalDay === "number" ? input.goalDay : undefined,
              text: String(input.title).trim(),
              description: input.description,
              category: input.categoryName,
              milestones,
              isCompleted: false,
              createdAt: nowMs,
            });
            const periodLabel = formatGoalPeriodLabel(targetYear, targetMonth, false);
            const sum = `Created goal: ${input.title} · ${periodLabel}`;
            receipts.push({ id: rId, kind: "goal_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("goal_created") });
            results.push(succeed({ goalId: String(id), title: input.title, year: targetYear, month: targetMonth, periodLabel }, sum, String(id)));
            continue;
          }
          if (act === "complete" || act === "update" || act === "delete" || act === "toggle_milestone") {
            const gid = input.goalId ? ctx.db.normalizeId("yearlyGoals", String(input.goalId)) : null;
            const goal = gid ? await ctx.db.get(gid) : null;
            if (!goal || goal.userId !== args.userId) {
              results.push(fail("NOT_FOUND", "Goal not found."));
              continue;
            }
            if (act === "delete") {
              await ctx.db.delete(goal._id);
              const sum = `Deleted goal: ${goal.text}`;
              receipts.push({ id: rId, kind: "goal_deleted", summary: sum, targetId: String(goal._id), undone: false, canUndo: false, ...panelMetaForKind("goal_deleted") });
              results.push(succeed({ deletedId: String(goal._id) }, sum));
              continue;
            }
            if (act === "complete") {
              await ctx.db.patch(goal._id, { isCompleted: true });
              const sum = `Completed goal: ${goal.text}`;
              receipts.push({ id: rId, kind: "goal_completed", summary: sum, targetId: String(goal._id), undone: false, canUndo: true, ...panelMetaForKind("goal_completed") });
              results.push(succeed({ goalId: String(goal._id) }, sum, String(goal._id)));
              continue;
            }
            if (act === "toggle_milestone") {
              const ms = (goal.milestones || []).map((m) =>
                m.id === input.milestoneId ||
                (input.milestoneText && m.text.toLowerCase().includes(String(input.milestoneText).toLowerCase()))
                  ? { ...m, isCompleted: typeof input.isCompleted === "boolean" ? input.isCompleted : !m.isCompleted }
                  : m
              );
              await ctx.db.patch(goal._id, { milestones: ms });
              const sum = `Updated milestone in: ${goal.text}`;
              receipts.push({ id: rId, kind: "milestone_toggled", summary: sum, targetId: String(goal._id), undone: false, canUndo: false, ...panelMetaForKind("milestone_toggled") });
              results.push(succeed({ goalId: String(goal._id) }, sum, String(goal._id)));
              continue;
            }
            const patch: Record<string, any> = {};
            if (input.newTitle) patch.text = String(input.newTitle).trim();
            if (input.description !== undefined) patch.description = input.description;
            if (input.categoryName !== undefined) patch.category = input.categoryName;
            await ctx.db.patch(goal._id, patch);
            const sum = `Updated goal: ${patch.text || goal.text}`;
            receipts.push({ id: rId, kind: "goal_updated", summary: sum, targetId: String(goal._id), undone: false, canUndo: false, ...panelMetaForKind("goal_updated") });
            results.push(succeed({ goalId: String(goal._id) }, sum, String(goal._id)));
            continue;
          }
          if (act === "create_achievement" && input.title) {
            const id = await ctx.db.insert("yearlyAchievements", {
              userId: args.userId,
              year: typeof input.goalYear === "number" ? input.goalYear : yr,
              month: typeof input.goalMonth === "number" ? input.goalMonth : mo,
              text: String(input.title).trim(),
              description: input.description,
              isCompleted: true,
              createdAt: nowMs,
            });
            const sum = `Recorded achievement: ${input.title}`;
            receipts.push({ id: rId, kind: "achievement_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("achievement_created") });
            results.push(succeed({ achievementId: String(id) }, sum, String(id)));
            continue;
          }
          if (act === "generate_blueprint") {
            results.push(
              fail(
                "UNSUPPORTED_IN_CONFIRMATION",
                "Monthly AI blueprints run via the AI Goal Generator modal or direct chat (not batch confirmation). Use manage_goal(action='create', milestones=[...]) instead."
              )
            );
            continue;
          }
          results.push(fail("INVALID_ACTION", `Unsupported manage_goal action: ${act}`));
          continue;
        }

        // ── 8. manage_space ──
        if (call.name === "manage_space") {
          const act = String(input.action || "");
          if (act === "create_category" && input.title) {
            const id = await ctx.db.insert("projectCategories", {
              userId: args.userId,
              name: String(input.title).trim(),
              icon: input.icon || "layers-outline",
              color: input.color || "#defef9",
              description: input.description,
            });
            const sum = `Created Space: ${input.title}`;
            receipts.push({ id: rId, kind: "category_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("category_created") });
            results.push(succeed({ categoryId: String(id), name: input.title }, sum, String(id)));
            continue;
          }
          if (act === "create_subcategory" && input.title && input.categoryId) {
            const cid = ctx.db.normalizeId("projectCategories", String(input.categoryId));
            if (!cid) { results.push(fail("NOT_FOUND", "Category not found.")); continue; }
            const id = await ctx.db.insert("projectSubCategories", {
              userId: args.userId,
              categoryId: cid,
              name: String(input.title).trim(),
              icon: input.icon || "folder-outline",
              color: input.color || "#dbd4fd",
            });
            const sum = `Created Sub-Space: ${input.title}`;
            receipts.push({ id: rId, kind: "subcategory_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("subcategory_created") });
            results.push(succeed({ subCategoryId: String(id), name: input.title }, sum, String(id)));
            continue;
          }
          if (act === "create_project" && input.title) {
            const cid = input.categoryId ? ctx.db.normalizeId("projectCategories", String(input.categoryId)) ?? undefined : undefined;
            const scid = input.subCategoryId ? ctx.db.normalizeId("projectSubCategories", String(input.subCategoryId)) ?? undefined : undefined;
            const gid = input.linkedGoalId ? ctx.db.normalizeId("yearlyGoals", String(input.linkedGoalId)) ?? undefined : undefined;
            const id = await ctx.db.insert("projects", {
              userId: args.userId,
              categoryId: cid,
              subCategoryId: scid,
              goalId: gid,
              name: String(input.title).trim(),
              description: input.description,
              icon: input.icon || "rocket-outline",
              color: input.color || "#dbd4fd",
            });
            const sum = `Created Project: ${input.title}`;
            receipts.push({ id: rId, kind: "project_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("project_created") });
            results.push(succeed({ projectId: String(id), name: input.title }, sum, String(id)));
            continue;
          }
          if (act === "delete_project" && input.projectId) {
            const pid = ctx.db.normalizeId("projects", String(input.projectId));
            if (pid) await ctx.db.delete(pid);
            const sum = "Deleted project";
            receipts.push({ id: rId, kind: "space_deleted", summary: sum, undone: false, canUndo: false, ...panelMetaForKind("space_deleted") });
            results.push(succeed({ deletedId: String(pid) }, sum));
            continue;
          }
          if (act === "add_resource" && input.projectId && input.title) {
            const pid = ctx.db.normalizeId("projects", String(input.projectId));
            if (!pid) { results.push(fail("NOT_FOUND", "Project not found.")); continue; }
            const id = await ctx.db.insert("projectResources", {
              userId: args.userId,
              projectId: pid,
              type: input.resourceType === "link" ? "link" : "note",
              title: String(input.title).trim(),
              url: input.url,
              note: input.description,
            });
            const sum = `Added resource: ${input.title}`;
            receipts.push({ id: rId, kind: "resource_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("resource_created") });
            results.push(succeed({ resourceId: String(id) }, sum, String(id)));
            continue;
          }
          results.push(fail("INVALID_ACTION", `Unsupported manage_space action or missing ID: ${act}`));
          continue;
        }

        // ── 9. manage_note ──
        if (call.name === "manage_note") {
          const act = String(input.action || "");
          if (act === "create" && input.title) {
            const id = await ctx.db.insert("todos", {
              userId: args.userId,
              text: String(input.title).trim(),
              description: input.description,
              type: "note",
              status: "not_started",
              date: nowMs,
              originDayKey: args.dayKey,
              hashtags: Array.isArray(input.hashtags) ? input.hashtags : undefined,
            });
            const sum = `Created note: ${input.title}`;
            receipts.push({ id: rId, kind: "note_created", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("note_created") });
            results.push(succeed({ noteId: String(id), title: input.title }, sum, String(id)));
            continue;
          }
          if ((act === "update" || act === "append" || act === "delete") && (input.noteId || input.title)) {
            const found = await resolveTodoStrict(ctx, args.userId, {
              todoId: input.noteId,
              title: input.title,
              types: ["note"],
            });
            if (!found.doc) { results.push(fail("NOT_FOUND", "Note not found.")); continue; }
            if (act === "delete") {
              await ctx.db.delete(found.doc._id);
              const sum = `Deleted note: ${found.doc.text}`;
              receipts.push({ id: rId, kind: "note_deleted", summary: sum, undone: false, canUndo: false, ...panelMetaForKind("note_deleted") });
              results.push(succeed({ deletedId: String(found.doc._id) }, sum));
              continue;
            }
            const patch: Record<string, any> = {};
            if (input.newTitle) patch.text = String(input.newTitle).trim();
            if (act === "append" && input.appendText) {
              patch.description = [found.doc.description || "", String(input.appendText)].filter(Boolean).join("\n");
            } else if (input.description !== undefined) {
              patch.description = input.description;
            }
            await ctx.db.patch(found.doc._id, patch);
            const sum = `Updated note: ${patch.text || found.doc.text}`;
            receipts.push({ id: rId, kind: "note_updated", summary: sum, targetId: String(found.doc._id), undone: false, canUndo: false, ...panelMetaForKind("note_updated") });
            results.push(succeed({ noteId: String(found.doc._id) }, sum, String(found.doc._id)));
            continue;
          }
          results.push(fail("INVALID_ACTION", `Unsupported manage_note action: ${act}`));
          continue;
        }

        // ── 10. manage_memory ──
        if (call.name === "manage_memory") {
          const act = String(input.action || "");
          if (act === "save" && input.key && input.value) {
            const existing = await ctx.db
              .query("spongyMemories")
              .withIndex("by_user_key", (q) => q.eq("userId", args.userId).eq("key", String(input.key)))
              .first();
            const validKinds = new Set(["wake_baseline", "sleep_cutoff", "rest_day", "priority", "rule", "preference", "fact"]);
            const kind = validKinds.has(input.kind) ? input.kind : "fact";
            let mId: Id<"spongyMemories">;
            if (existing) {
              await ctx.db.patch(existing._id, { value: String(input.value), kind, updatedAt: nowMs });
              mId = existing._id;
            } else {
              mId = await ctx.db.insert("spongyMemories", {
                userId: args.userId,
                kind,
                key: String(input.key),
                value: String(input.value),
                source: "conversation",
                isUserConfirmed: true,
                updatedAt: nowMs,
              });
            }
            const sum = `Remembered: ${input.key} = ${input.value}`;
            receipts.push({ id: rId, kind: "memory", summary: sum, targetId: String(mId), undone: false, canUndo: !existing, ...panelMetaForKind("memory") });
            results.push(succeed({ memoryId: String(mId), key: input.key, value: input.value }, sum, String(mId)));
            continue;
          }
          if (act === "delete" && (input.memoryId || input.key)) {
            if (input.memoryId) {
              const id = ctx.db.normalizeId("spongyMemories", String(input.memoryId));
              if (id) await ctx.db.delete(id);
            } else if (input.key) {
              const ex = await ctx.db
                .query("spongyMemories")
                .withIndex("by_user_key", (q) => q.eq("userId", args.userId).eq("key", String(input.key)))
                .first();
              if (ex) await ctx.db.delete(ex._id);
            }
            const sum = `Deleted memory: ${input.key || input.memoryId}`;
            receipts.push({ id: rId, kind: "memory_deleted", summary: sum, undone: false, canUndo: false, ...panelMetaForKind("memory_deleted") });
            results.push(succeed({ deleted: true }, sum));
            continue;
          }
          results.push(fail("INVALID_ACTION", `Unsupported manage_memory action: ${act}`));
          continue;
        }

        // ── 11. manage_widget ──
        if (call.name === "manage_widget") {
          const act = String(input.action || "");
          if (act === "create" && input.title) {
            const id = await ctx.db.insert("spongyWidgets", {
              userId: args.userId,
              widgetType: input.widgetType || "tracker",
              title: String(input.title).trim(),
              scope: input.scope === "pinned" ? "pinned" : "day",
              dayKey: input.scope === "pinned" ? undefined : args.dayKey,
              pinToNormal: Boolean(input.pinToNormal),
              order: 0,
              configJson: typeof input.configJson === "string" ? input.configJson : "{}",
              isHidden: false,
            });
            const sum = `Created widget: ${input.title}`;
            receipts.push({ id: rId, kind: "widget", summary: sum, targetId: String(id), undone: false, canUndo: true, ...panelMetaForKind("widget") });
            results.push(succeed({ widgetId: String(id) }, sum, String(id)));
            continue;
          }
          if ((act === "update" || act === "delete") && input.widgetId) {
            const wid = ctx.db.normalizeId("spongyWidgets", String(input.widgetId));
            if (!wid) { results.push(fail("NOT_FOUND", "Widget not found.")); continue; }
            if (act === "delete") {
              await ctx.db.patch(wid, { isHidden: true });
            } else {
              const patch: Record<string, any> = {};
              if (input.title) patch.title = String(input.title);
              if (typeof input.pinToNormal === "boolean") patch.pinToNormal = input.pinToNormal;
              if (typeof input.isHidden === "boolean") patch.isHidden = input.isHidden;
              await ctx.db.patch(wid, patch);
            }
            const sum = act === "delete" ? "Hidden widget" : "Updated widget";
            receipts.push({ id: rId, kind: act === "delete" ? "widget_hidden" : "widget_updated", summary: sum, targetId: String(wid), undone: false, canUndo: act === "delete", ...panelMetaForKind("widget") });
            results.push(succeed({ widgetId: String(wid) }, sum, String(wid)));
            continue;
          }
          results.push(fail("INVALID_ACTION", `Unsupported manage_widget action: ${act}`));
          continue;
        }

        // ── 12. update_settings ──
        if (call.name === "update_settings") {
          const uid = ctx.db.normalizeId("users", String(args.userId));
          const userPatch: Record<string, any> = {};
          if (typeof input.notificationsEnabled === "boolean") userPatch.notificationsEnabled = input.notificationsEnabled;
          if (typeof input.notificationSound === "string") userPatch.notificationSound = input.notificationSound;
          if (typeof input.dayStartMinutes === "number") userPatch.dayStartMinutes = input.dayStartMinutes;
          if (typeof input.dayLengthMinutes === "number") userPatch.dayLengthMinutes = input.dayLengthMinutes;
          if (typeof input.showPrayerTimes === "boolean") userPatch.showPrayerTimes = input.showPrayerTimes;
          if (typeof input.userName === "string") userPatch.name = input.userName.trim();
          if (input.language === "ar" || input.language === "en") userPatch.language = input.language;
          if (uid && Object.keys(userPatch).length > 0) {
            await ctx.db.patch(uid, userPatch);
          }
          if (typeof input.darkMode === "boolean") effects.push({ type: "set_theme", darkMode: input.darkMode });
          if (input.language === "ar" || input.language === "en") effects.push({ type: "set_language", language: input.language });
          if (typeof input.notificationSound === "string") effects.push({ type: "set_notification_sound", sound: input.notificationSound });
          const sum = "Updated settings";
          receipts.push({ id: rId, kind: "settings_updated", summary: sum, undone: false, canUndo: false, ...panelMetaForKind("settings_updated") });
          results.push(succeed({ updated: Object.keys(input) }, sum));
          continue;
        }

        // ── 13. navigate_or_undo ──
        if (call.name === "navigate_or_undo") {
          if (input.action === "navigate") {
            effects.push({
              type: "navigate",
              route: input.route,
              homeMode: input.homeMode,
              noteId: input.noteId,
              year: input.goalYear,
              month: input.goalMonth,
              day: input.goalDay,
              highlightId: input.highlightId,
            });
            if (input.todoId) effects.push({ type: "open_task_detail", taskId: input.todoId });
            results.push(succeed({ navigatedTo: input.route || input.homeMode }, `Navigated to ${input.route || input.homeMode}`));
            continue;
          }
          if (input.action === "undo_last_action" || input.action === "undo_receipt") {
            const targetMsg = input.messageId
              ? await ctx.db.get(ctx.db.normalizeId("spongyMessages", String(input.messageId))!)
              : (
                  await ctx.db
                    .query("spongyMessages")
                    .withIndex("by_user_dayKey", (q) => q.eq("userId", args.userId).eq("dayKey", args.dayKey))
                    .order("desc")
                    .take(10)
                ).find((m) => m.role === "spongy" && (m.receiptItems || []).some((r) => r.canUndo && !r.undone));
            const targetItem = targetMsg?.receiptItems?.find(
              (r) => r.canUndo && !r.undone && (!input.receiptItemId || r.id === input.receiptItemId)
            );
            if (!targetMsg || !targetItem) {
              results.push(fail("NOTHING_TO_UNDO", "No undoable action found."));
              continue;
            }
            const undone = await ctx.runMutation(internal.spongy.undoReceiptItemInternal, {
              messageId: targetMsg._id,
              receiptItemId: targetItem.id,
            });
            results.push(
              undone.success
                ? succeed({ undoneSummary: targetItem.summary }, `Undid: ${targetItem.summary}`)
                : fail("UNDO_FAILED", "Could not undo that item.")
            );
            continue;
          }
        }

        results.push(fail("UNKNOWN_TOOL", `Unsupported tool call: ${call.name}`));
      } catch (err: any) {
        results.push(fail("TOOL_EXCEPTION", err?.message || "Unexpected error executing tool."));
      }
    }

    return results;
  },
});

// ─── Commit Final Turn Mutation ──────────────────────────────────────────────

export const commitSpongyTurn = internalMutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    recordedAt: v.number(),
    localId: v.optional(v.string()),
    audioStorageId: v.optional(v.id("_storage")),
    transcript: v.string(),
    reply: v.string(),
    receiptItems: v.array(
      v.object({
        id: v.string(),
        kind: v.string(),
        summary: v.string(),
        targetId: v.optional(v.string()),
        targetPanel: v.optional(v.string()),
        panelLabel: v.optional(v.string()),
        targetDayKey: v.optional(v.string()),
        targetTimeMs: v.optional(v.number()),
        undone: v.boolean(),
        canUndo: v.boolean(),
        undoSnapshot: v.optional(v.string()),
      })
    ),
    toolTrace: v.array(
      v.object({
        tool: v.string(),
        ok: v.boolean(),
        targetId: v.optional(v.string()),
        summary: v.string(),
      })
    ),
    suggestedLinks: v.optional(
      v.array(
        v.object({
          id: v.string(),
          activityLogId: v.optional(v.string()),
          entityKind: v.string(),
          entityId: v.optional(v.string()),
          entityName: v.string(),
          matchCount: v.optional(v.number()),
        })
      )
    ),
    pendingPlan: v.optional(
      v.object({
        status: v.union(
          v.literal("pending"),
          v.literal("confirmed"),
          v.literal("cancelled"),
          v.literal("superseded")
        ),
        transcript: v.string(),
        actions: v.array(
          v.object({
            id: v.string(),
            tool: v.string(),
            argsJson: v.string(),
            kind: v.string(),
            title: v.string(),
            detail: v.string(),
            warning: v.optional(v.string()),
          })
        ),
      })
    ),
    supersedeMessageId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (args.localId) {
      const existing = await ctx.db
        .query("spongyMessages")
        .withIndex("by_local_id", (q) => q.eq("localId", args.localId))
        .first();
      if (existing) {
        return { messageId: existing._id, deduplicated: true };
      }
    }

    if (args.supersedeMessageId) {
      const prevId = ctx.db.normalizeId("spongyMessages", args.supersedeMessageId);
      if (prevId) {
        const prevDoc = await ctx.db.get(prevId);
        if (prevDoc?.pendingPlan && prevDoc.pendingPlan.status === "pending") {
          await ctx.db.patch(prevId, {
            pendingPlan: {
              ...prevDoc.pendingPlan,
              status: "superseded",
            },
          });
        }
      }
    }

    await ctx.db.insert("spongyMessages", {
      userId: args.userId,
      dayKey: args.dayKey,
      role: "user",
      text: args.transcript,
      transcript: args.transcript,
      audioStorageId: args.audioStorageId,
      recordedAt: args.recordedAt,
      syncStatus: "applied",
      localId: args.localId,
    });

    const msgId = await ctx.db.insert("spongyMessages", {
      userId: args.userId,
      dayKey: args.dayKey,
      role: "spongy",
      text: args.reply,
      transcript: args.transcript,
      recordedAt: args.recordedAt + 1,
      syncStatus: "applied",
      receiptItems: args.receiptItems,
      toolTrace: args.toolTrace,
      suggestedLinks: (args.suggestedLinks || []).map((s) => ({ ...s, resolved: false })),
      ...(args.pendingPlan ? { pendingPlan: args.pendingPlan } : {}),
    });

    return { messageId: msgId, deduplicated: false };
  },
});

function remapDraftIdsDeep(value: any, map: Record<string, string>): any {
  if (typeof value === "string") {
    return map[value] ?? value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => remapDraftIdsDeep(v, map));
  }
  if (value && typeof value === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = remapDraftIdsDeep(v, map);
    }
    return out;
  }
  return value;
}

export const confirmPendingPlan = mutation({
  args: {
    messageId: v.id("spongyMessages"),
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    timeZoneOffsetMins: v.optional(v.number()),
    actions: v.array(
      v.object({
        id: v.string(),
        tool: v.string(),
        argsJson: v.string(),
        title: v.optional(v.string()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get(args.messageId);
    if (!msg || !msg.pendingPlan) {
      return { success: false, error: "Pending plan not found", receiptItems: [], clientEffects: [] };
    }
    if (msg.pendingPlan.status !== "pending") {
      return {
        success: false,
        error: `Plan is already ${msg.pendingPlan.status}`,
        receiptItems: msg.receiptItems || [],
        clientEffects: [],
      };
    }

    const nowMs = Date.now();
    const draftIdMap: Record<string, string> = {};
    const allReceipts: ReceiptItemPayload[] = [];
    const allTrace: ToolTraceEntry[] = [];
    const allEffects: DomainEffect[] = [];

    for (let i = 0; i < args.actions.length; i++) {
      const act = args.actions[i];
      let parsedArgs: Record<string, any> = {};
      try {
        parsedArgs = JSON.parse(act.argsJson || "{}");
      } catch {
        continue;
      }
      if (act.title && typeof act.title === "string" && act.title.trim()) {
        if (parsedArgs.newTitle !== undefined) {
          parsedArgs.newTitle = act.title.trim();
        } else {
          parsedArgs.title = act.title.trim();
        }
      }
      const resolvedArgs = remapDraftIdsDeep(parsedArgs, draftIdMap);
      const batchRes: ToolExecutionResult[] = await ctx.runMutation(
        internal.spongyTools.executor.executeSpongyToolBatch,
        {
          userId: args.userId,
          dayKey: args.dayKey,
          recordedAt: nowMs,
          timeZoneOffsetMins: args.timeZoneOffsetMins ?? 0,
          isAudio: true,
          calls: [{ id: act.id, name: act.tool, argsJson: JSON.stringify(resolvedArgs) }],
        }
      );
      for (const er of batchRes) {
        allReceipts.push(...er.receipts);
        allTrace.push(er.trace);
        allEffects.push(...er.effects);
        if (er.ok && er.trace?.targetId) {
          draftIdMap[act.id] = er.trace.targetId;
          draftIdMap[`__draft_${i + 1}`] = er.trace.targetId;
        }
      }
    }

    const okCount = allReceipts.filter((r) => r.kind !== "action_failed").length;
    const confirmedReply =
      okCount > 0 ? allReceipts.map((r) => r.summary).join(" • ") : msg.text;

    await ctx.db.patch(args.messageId, {
      text: confirmedReply,
      receiptItems: allReceipts,
      toolTrace: allTrace,
      pendingPlan: {
        ...msg.pendingPlan,
        status: "confirmed",
      },
    });

    return {
      success: true,
      receiptItems: allReceipts,
      clientEffects: allEffects,
    };
  },
});

export const cancelPendingPlan = mutation({
  args: {
    messageId: v.id("spongyMessages"),
  },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get(args.messageId);
    if (!msg?.pendingPlan) return { success: false };
    await ctx.db.patch(args.messageId, {
      pendingPlan: {
        ...msg.pendingPlan,
        status: "cancelled",
      },
    });
    return { success: true };
  },
});
