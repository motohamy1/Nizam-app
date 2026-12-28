import { v } from "convex/values";
import {
  mutation,
  query,
  internalQuery,
  internalMutation,
  MutationCtx,
  QueryCtx,
} from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { insertWithLocalId } from "./idempotency";

const bucketValidator = v.union(
  v.literal("planned_focus"),
  v.literal("reactive_work"),
  v.literal("rest"),
  v.literal("drift")
);

const actorValidator = v.union(
  v.literal("spongy"),
  v.literal("goals"),
  v.literal("spaces"),
  v.literal("streak"),
  v.literal("user")
);

const sourceValidator = v.union(
  v.literal("voice"),
  v.literal("chat"),
  v.literal("timer"),
  v.literal("auto_app"),
  v.literal("manual")
);

const dayModeValidator = v.union(
  v.literal("normal"),
  v.literal("low_energy"),
  v.literal("day_off_planned"),
  v.literal("day_off_unplanned")
);

const memoryKindValidator = v.union(
  v.literal("wake_baseline"),
  v.literal("sleep_cutoff"),
  v.literal("rest_day"),
  v.literal("priority"),
  v.literal("rule"),
  v.literal("preference"),
  v.literal("fact")
);

const entityKindValidator = v.union(
  v.literal("project"),
  v.literal("category"),
  v.literal("subcategory"),
  v.literal("goal")
);

const WEEKDAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

function computeWallClockMs(logs: Doc<"activityLogs">[]): number {
  const timed: Array<{ start: number; end: number }> = [];
  let fuzzyMs = 0;

  for (const log of logs) {
    if (log.isDeleted) continue;
    if (
      !log.isFuzzyDuration &&
      typeof log.startTime === "number" &&
      typeof log.endTime === "number" &&
      log.endTime > log.startTime
    ) {
      timed.push({ start: log.startTime, end: log.endTime });
    } else {
      fuzzyMs += Math.max(0, log.durationMs || 0);
    }
  }

  timed.sort((a, b) => a.start - b.start);
  let mergedMs = 0;
  let curStart = 0;
  let curEnd = 0;
  let hasCurrent = false;

  for (const interval of timed) {
    if (!hasCurrent) {
      curStart = interval.start;
      curEnd = interval.end;
      hasCurrent = true;
    } else if (interval.start <= curEnd) {
      curEnd = Math.max(curEnd, interval.end);
    } else {
      mergedMs += curEnd - curStart;
      curStart = interval.start;
      curEnd = interval.end;
    }
  }
  if (hasCurrent) {
    mergedMs += curEnd - curStart;
  }

  return mergedMs + fuzzyMs;
}

function parseMinutesFromMemory(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const trimmed = val.trim();
  if (/^\d+$/.test(trimmed)) {
    const n = parseInt(trimmed, 10);
    if (n >= 0 && n < 1440) return n;
  }
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (match) {
    const h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    if (h >= 0 && h < 24 && m >= 0 && m < 60) return h * 60 + m;
  }
  return fallback;
}

function extractKeyword(title: string): string {
  const stopWords = new Set([
    "the", "and", "for", "with", "from", "into", "on", "at", "in", "to", "of",
    "a", "an", "my", "our", "worked", "spent", "did", "done", "time", "block",
    "session", "call", "break", "rest", "scroll", "scrolling", "wasted", "drift",
    "minutes", "minute", "mins", "min", "hour", "hours", "hr", "hrs",
    "في", "من", "على", "مع", "عن", "إلى", "الى", "وقت", "عمل", "جلسة", "دقيقة", "ساعة",
  ]);
  const tokens = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));
  return tokens[0] || "";
}

async function getSessionByDay(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users"> | string,
  dayKey: string
) {
  return await ctx.db
    .query("daySessions")
    .withIndex("by_user_dayKey", (q) => q.eq("userId", userId).eq("dayKey", dayKey))
    .first();
}

async function getOrCreateSession(
  ctx: MutationCtx,
  userId: Id<"users"> | string,
  dayKey: string,
  localId?: string
): Promise<Doc<"daySessions">> {
  const existing = await getSessionByDay(ctx, userId, dayKey);
  if (existing) return existing;

  const memories = await ctx.db
    .query("spongyMemories")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(50);

  const wakeMem = memories.find((m) => m.kind === "wake_baseline");
  const sleepMem = memories.find((m) => m.kind === "sleep_cutoff");

  const id = await insertWithLocalId(ctx, "daySessions", localId, {
    userId,
    dayKey,
    wakeBaselineMins: parseMinutesFromMemory(wakeMem?.value, 8 * 60),
    sleepCutoffMins: parseMinutesFromMemory(sleepMem?.value, 2 * 60),
    morningGapStatus: "none",
    mode: "normal",
    streakShieldUsed: false,
    avoidanceFlagged: false,
  });
  return (await ctx.db.get(id))!;
}

function getPreviousDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function getWeekdayFromDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAY_NAMES[dt.getUTCDay()];
}

function computeLocalMinutesFromTimestamp(
  ts: number,
  timeZoneOffsetMins?: number
): number {
  const offsetMs = typeof timeZoneOffsetMins === "number" ? -timeZoneOffsetMins * 60000 : 0;
  const dt = new Date(ts + offsetMs);
  return dt.getUTCHours() * 60 + dt.getUTCMinutes();
}

function dayKeyStartUtcMs(dayKey: string, timeZoneOffsetMins?: number): number {
  const [y, m, d] = dayKey.split("-").map(Number);
  const offsetMs = typeof timeZoneOffsetMins === "number" ? timeZoneOffsetMins * 60000 : 0;
  return Date.UTC(y, m - 1, d, 0, 0, 0, 0) + offsetMs;
}

type SpongyClientEffect = {
  type: string;
  taskId?: string;
  title?: string;
  dueDate?: number;
  durationMs?: number;
  repeatPeriod?: string;
  repeatCount?: number;
  route?: string;
  homeMode?: string;
  darkMode?: boolean;
  language?: string;
  sound?: string;
  signOut?: boolean;
  year?: number;
  month?: number;
  day?: number;
  noteId?: string;
  highlightId?: string;
};

type SpongyReceiptEntry = {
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
};

function tokenizeMatchText(text?: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function matchBestByTitle<T>(
  items: T[],
  getTitle: (item: T) => string,
  query?: string
): T | null {
  const q = (query || "").trim().toLowerCase();
  if (!q) return null;
  const exact = items.find((it) => getTitle(it).trim().toLowerCase() === q);
  if (exact) return exact;
  const sub = items.find((it) => {
    const t = getTitle(it).trim().toLowerCase();
    return t.includes(q) || q.includes(t);
  });
  if (sub) return sub;
  const qTokens = tokenizeMatchText(q);
  if (qTokens.length === 0) return null;
  let best: T | null = null;
  let bestScore = 0;
  for (const it of items) {
    const tTokens = new Set(tokenizeMatchText(getTitle(it)));
    let hits = 0;
    for (const tk of qTokens) {
      if (tTokens.has(tk)) hits++;
    }
    if (hits > bestScore) {
      bestScore = hits;
      best = it;
    }
  }
  return bestScore > 0 ? best : null;
}

async function pauseOtherRunningTodosHelper(
  ctx: MutationCtx,
  userId: Id<"users"> | string,
  nowMs: number,
  excludeTodoId?: Id<"todos">,
  clientEffects?: SpongyClientEffect[]
): Promise<void> {
  const todos = await ctx.db
    .query("todos")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(250);

  for (const other of todos) {
    if (other.parentId) continue;
    if (excludeTodoId && other._id === excludeTodoId) continue;
    if (other.status !== "in_progress") continue;

    let pauseVal = other.timeLeftAtPause;
    if (typeof other.timerStartTime === "number") {
      const elapsed = Math.max(0, nowMs - other.timerStartTime);
      pauseVal =
        other.timerDirection === "up" || !other.timerDuration
          ? elapsed
          : Math.max(0, other.timerDuration - elapsed);
    }
    await ctx.db.patch(other._id, {
      status: "paused",
      timeLeftAtPause: pauseVal,
      timerStartTime: undefined,
    });
    if (clientEffects) {
      clientEffects.push({ type: "cancel_timer", taskId: other._id });
    }

    const subs = await ctx.db
      .query("todos")
      .withIndex("by_parent", (q) => q.eq("parentId", other._id))
      .take(50);
    for (const sub of subs) {
      if (sub.status !== "in_progress") continue;
      let subPauseVal = sub.timeLeftAtPause;
      if (typeof sub.timerStartTime === "number") {
        const elapsed = Math.max(0, nowMs - sub.timerStartTime);
        subPauseVal =
          sub.timerDirection === "up" || !sub.timerDuration
            ? elapsed
            : Math.max(0, sub.timerDuration - elapsed);
      }
      await ctx.db.patch(sub._id, {
        status: "paused",
        timeLeftAtPause: subPauseVal,
        timerStartTime: undefined,
      });
      if (clientEffects) {
        clientEffects.push({ type: "cancel_timer", taskId: sub._id });
      }
    }
  }
}

async function resolveTodoTarget(
  ctx: MutationCtx,
  userId: Id<"users"> | string,
  opts: {
    todoId?: string;
    title?: string;
    preferRunning?: boolean;
    preferPaused?: boolean;
    allowSubtask?: boolean;
    types?: string[];
  }
): Promise<Doc<"todos"> | null> {
  if (opts.todoId) {
    const id = ctx.db.normalizeId("todos", opts.todoId);
    if (id) {
      const doc = await ctx.db.get(id);
      if (doc && doc.userId === userId) return doc;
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
    const taskOnly = pool.filter((t) => !t.type || t.type === "task");
    if (taskOnly.length > 0) pool = taskOnly;
  }

  if (opts.title) {
    const byTitle = matchBestByTitle(pool, (t) => t.text, opts.title);
    if (byTitle) return byTitle;
  }

  if (opts.preferRunning) {
    const runningWithClock = pool.find(
      (t) => t.status === "in_progress" && typeof t.timerStartTime === "number"
    );
    if (runningWithClock) return runningWithClock;
    const runningAny = pool.find((t) => t.status === "in_progress");
    if (runningAny) return runningAny;
  }

  if (opts.preferPaused) {
    const paused = pool.find((t) => t.status === "paused");
    if (paused) return paused;
  }

  return null;
}

async function resolveLogTarget(
  ctx: MutationCtx,
  userId: Id<"users"> | string,
  dayKey: string,
  opts: {
    logId?: string;
    title?: string;
    preferOngoingNow?: boolean;
    nowMs?: number;
    includeDeleted?: boolean;
  }
): Promise<Doc<"activityLogs"> | null> {
  if (opts.logId) {
    const id = ctx.db.normalizeId("activityLogs", opts.logId);
    if (id) {
      const doc = await ctx.db.get(id);
      if (doc && doc.userId === userId && (opts.includeDeleted || !doc.isDeleted)) {
        return doc;
      }
    }
  }

  const dayLogs = await ctx.db
    .query("activityLogs")
    .withIndex("by_user_dayKey", (q) =>
      q.eq("userId", userId).eq("dayKey", dayKey)
    )
    .order("desc")
    .take(80);

  const pool = dayLogs.filter((l) => (opts.includeDeleted ? true : !l.isDeleted));
  if (opts.title) {
    const byTitle = matchBestByTitle(pool, (l) => l.title, opts.title);
    if (byTitle) return byTitle;
  }

  if (opts.preferOngoingNow && typeof opts.nowMs === "number") {
    const ongoing = pool.find(
      (l) =>
        typeof l.startTime === "number" &&
        typeof l.endTime === "number" &&
        l.startTime <= opts.nowMs! &&
        l.endTime > opts.nowMs!
    );
    if (ongoing) return ongoing;
    const recentWork = pool.find(
      (l) =>
        (l.bucket === "planned_focus" || l.bucket === "reactive_work") &&
        opts.nowMs! - l._creationTime <= 30 * 60000
    );
    if (recentWork) return recentWork;
  }

  return null;
}

async function activateActivityLogHelper(
  ctx: MutationCtx,
  args: {
    userId: Id<"users"> | string;
    logId: Id<"activityLogs">;
    dayKey?: string;
    nowMs: number;
    clientEffects?: SpongyClientEffect[];
  }
): Promise<{
  todoId: Id<"todos">;
  title: string;
  durationMs?: number;
  remainingMs?: number;
  direction: "up" | "down";
  createdFromLog: boolean;
} | null> {
  const log = await ctx.db.get(args.logId);
  if (!log || log.isDeleted || log.userId !== args.userId) return null;

  await pauseOtherRunningTodosHelper(
    ctx,
    args.userId,
    args.nowMs,
    log.linkedTodoId,
    args.clientEffects
  );

  if (log.linkedTodoId) {
    const existingTodo = await ctx.db.get(log.linkedTodoId);
    if (existingTodo) {
      const durationMs =
        existingTodo.timerDuration ?? (log.durationMs > 0 ? log.durationMs : undefined);
      const direction: "up" | "down" =
        existingTodo.timerDirection === "up"
          ? "up"
          : durationMs
          ? "down"
          : "up";
      let startTs = args.nowMs;
      if (
        existingTodo.status === "paused" &&
        typeof existingTodo.timeLeftAtPause === "number"
      ) {
        if (direction === "up") {
          startTs = args.nowMs - existingTodo.timeLeftAtPause;
        } else if (durationMs) {
          startTs = args.nowMs - (durationMs - existingTodo.timeLeftAtPause);
        }
      }
      await ctx.db.patch(existingTodo._id, {
        status: "in_progress",
        timerDuration: durationMs,
        timerDirection: direction,
        timerStartTime: startTs,
        timeLeftAtPause: undefined,
        timerFirstStartTime: existingTodo.timerFirstStartTime ?? args.nowMs,
      });

      const children = await ctx.db
        .query("todos")
        .withIndex("by_parent", (q) => q.eq("parentId", existingTodo._id))
        .take(50);
      for (const child of children) {
        if (child.status !== "paused") continue;
        if (!(child.timerDuration || child.timerDirection === "up")) continue;
        let childStart = args.nowMs;
        if (typeof child.timeLeftAtPause === "number") {
          childStart =
            child.timerDirection === "up"
              ? args.nowMs - child.timeLeftAtPause
              : child.timerDuration
              ? args.nowMs - (child.timerDuration - child.timeLeftAtPause)
              : args.nowMs;
        }
        await ctx.db.patch(child._id, {
          status: "in_progress",
          timerStartTime: childStart,
          timeLeftAtPause: undefined,
        });
      }

      const remainingMs =
        direction === "down" && durationMs
          ? Math.max(1000, durationMs - (args.nowMs - startTs))
          : undefined;
      if (args.clientEffects && remainingMs) {
        args.clientEffects.push({
          type: "schedule_timer",
          taskId: existingTodo._id,
          title: existingTodo.text,
          durationMs: remainingMs,
        });
      }
      return {
        todoId: existingTodo._id,
        title: existingTodo.text,
        durationMs,
        remainingMs,
        direction,
        createdFromLog: false,
      };
    }
  }

  const isOngoingWindow =
    !log.isFuzzyDuration &&
    typeof log.startTime === "number" &&
    typeof log.endTime === "number" &&
    log.startTime <= args.nowMs &&
    log.endTime > args.nowMs;

  const durationMs = isOngoingWindow
    ? Math.max(60000, log.endTime! - log.startTime!)
    : log.durationMs > 0
    ? log.durationMs
    : undefined;
  const direction: "up" | "down" = durationMs ? "down" : "up";
  const startTs = isOngoingWindow ? log.startTime! : args.nowMs;

  const newTodoId = await ctx.db.insert("todos", {
    userId: args.userId,
    text: log.title,
    type: "task",
    status: "in_progress",
    date: startTs,
    originDayKey: args.dayKey || log.dayKey,
    timerDuration: durationMs,
    timerDirection: direction,
    timerStartTime: startTs,
    timerFirstStartTime: startTs,
    timerSegments: [{ startedAt: startTs }],
    projectId: log.linkedProjectId,
    categoryId: log.linkedCategoryId,
    subCategoryId: log.linkedSubCategoryId,
    goalId: log.linkedGoalId,
  });

  if (isOngoingWindow) {
    await ctx.db.patch(log._id, { isDeleted: true, linkedTodoId: newTodoId });
  } else {
    await ctx.db.patch(log._id, { linkedTodoId: newTodoId, linkStatus: "explicit" });
  }

  const remainingMs =
    direction === "down" && durationMs
      ? Math.max(1000, durationMs - (args.nowMs - startTs))
      : undefined;
  if (args.clientEffects && remainingMs) {
    args.clientEffects.push({
      type: "schedule_timer",
      taskId: newTodoId,
      title: log.title,
      durationMs: remainingMs,
    });
  }

  return {
    todoId: newTodoId,
    title: log.title,
    durationMs,
    remainingMs,
    direction,
    createdFromLog: true,
  };
}

async function deleteProjectRecursiveHelper(
  ctx: MutationCtx,
  projectId: Id<"projects">
): Promise<void> {
  const resources = await ctx.db
    .query("projectResources")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .take(100);
  for (const res of resources) await ctx.db.delete(res._id);

  const checklists = await ctx.db
    .query("projectChecklists")
    .filter((q) => q.eq(q.field("projectId"), projectId))
    .take(100);
  for (const item of checklists) await ctx.db.delete(item._id);

  const linkedTodos = await ctx.db
    .query("todos")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .take(200);
  for (const todo of linkedTodos) {
    await ctx.db.patch(todo._id, { projectId: undefined });
  }

  await ctx.db.delete(projectId);
}

async function deleteSubCategoryRecursiveHelper(
  ctx: MutationCtx,
  subCategoryId: Id<"projectSubCategories">
): Promise<void> {
  const subProjects = await ctx.db
    .query("projects")
    .withIndex("by_subCategory", (q) => q.eq("subCategoryId", subCategoryId))
    .take(100);
  for (const p of subProjects) {
    await deleteProjectRecursiveHelper(ctx, p._id);
  }
  for (const listType of ["checklist", "bullet", "toggle"]) {
    const items = await ctx.db
      .query("categoryItems")
      .withIndex("by_subCategory_type", (q) =>
        q.eq("subCategoryId", subCategoryId).eq("listType", listType)
      )
      .take(100);
    for (const it of items) await ctx.db.delete(it._id);
  }
  await ctx.db.delete(subCategoryId);
}

async function deleteCategoryRecursiveHelper(
  ctx: MutationCtx,
  categoryId: Id<"projectCategories">
): Promise<void> {
  const directProjects = await ctx.db
    .query("projects")
    .withIndex("by_category", (q) => q.eq("categoryId", categoryId))
    .take(100);
  for (const p of directProjects) {
    await deleteProjectRecursiveHelper(ctx, p._id);
  }
  for (const listType of ["checklist", "bullet", "toggle"]) {
    const items = await ctx.db
      .query("categoryItems")
      .withIndex("by_category_type", (q) =>
        q.eq("categoryId", categoryId).eq("listType", listType)
      )
      .take(100);
    for (const it of items) await ctx.db.delete(it._id);
  }
  const subs = await ctx.db
    .query("projectSubCategories")
    .withIndex("by_category", (q) => q.eq("categoryId", categoryId))
    .take(100);
  for (const s of subs) {
    await deleteSubCategoryRecursiveHelper(ctx, s._id);
  }
  await ctx.db.delete(categoryId);
}

async function undoReceiptItemHelper(
  ctx: MutationCtx,
  messageId: Id<"spongyMessages">,
  receiptItemId: string
): Promise<{ success: boolean; summary?: string }> {
  const msg = await ctx.db.get(messageId);
  if (!msg?.receiptItems) return { success: false };

  const item = msg.receiptItems.find((r) => r.id === receiptItemId);
  if (!item || item.undone || !item.canUndo) return { success: false };

  if (item.undoSnapshot) {
    try {
      const snap = JSON.parse(item.undoSnapshot) as {
        table?: string;
        id?: string;
        patch?: Record<string, any>;
        deleteLogId?: string;
      };
      if (snap.deleteLogId) {
        const lid = ctx.db.normalizeId("activityLogs", snap.deleteLogId);
        if (lid) await ctx.db.patch(lid, { isDeleted: true });
      }
      if (snap.table && snap.id && snap.patch) {
        const cleanPatch: Record<string, any> = {};
        for (const [k, v] of Object.entries(snap.patch)) {
          cleanPatch[k] = v === null ? undefined : v;
        }
        const docId = ctx.db.normalizeId(snap.table as any, snap.id);
        if (docId) {
          await ctx.db.patch(docId, cleanPatch);
        }
      }
      const updated = msg.receiptItems.map((r) =>
        r.id === receiptItemId ? { ...r, undone: true } : r
      );
      await ctx.db.patch(msg._id, { receiptItems: updated });
      return { success: true, summary: item.summary };
    } catch (e) {
      console.warn("undoSnapshot rollback warning:", e);
    }
  }

  if (item.targetId) {
    try {
      if (item.kind === "activity_log") {
        const id = ctx.db.normalizeId("activityLogs", item.targetId);
        if (id) await ctx.db.patch(id, { isDeleted: true });
      } else if (item.kind === "activity_log_deleted") {
        const id = ctx.db.normalizeId("activityLogs", item.targetId);
        if (id) await ctx.db.patch(id, { isDeleted: false });
      } else if (item.kind === "todo") {
        const id = ctx.db.normalizeId("todos", item.targetId);
        if (id) await ctx.db.patch(id, { status: "not_started", completedAt: undefined });
      } else if (item.kind === "timer_started") {
        const id = ctx.db.normalizeId("todos", item.targetId);
        if (id) await ctx.db.patch(id, { status: "paused", timerStartTime: undefined });
      } else if (
        item.kind === "todo_created" ||
        item.kind === "reminder_created" ||
        item.kind === "event_created" ||
        item.kind === "note_created" ||
        item.kind === "subtask_created" ||
        item.kind === "home_checklist_created"
      ) {
        const id = ctx.db.normalizeId("todos", item.targetId);
        if (id) {
          const doc = await ctx.db.get(id);
          if (doc?.type === "checklist") {
            const children = await ctx.db
              .query("todos")
              .withIndex("by_parent", (q) => q.eq("parentId", id))
              .take(50);
            for (const c of children) await ctx.db.patch(c._id, { parentId: undefined });
          }
          await ctx.db.delete(id);
        }
      } else if (item.kind === "checklist_created") {
        const id = ctx.db.normalizeId("taskChecklists", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "goal_created") {
        const id = ctx.db.normalizeId("yearlyGoals", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "goal_completed") {
        const id = ctx.db.normalizeId("yearlyGoals", item.targetId);
        if (id) await ctx.db.patch(id, { isCompleted: false });
      } else if (item.kind === "achievement_created") {
        const id = ctx.db.normalizeId("yearlyAchievements", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "project_created") {
        const id = ctx.db.normalizeId("projects", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "category_created") {
        const id = ctx.db.normalizeId("projectCategories", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "subcategory_created") {
        const id = ctx.db.normalizeId("projectSubCategories", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "resource_created") {
        const id = ctx.db.normalizeId("projectResources", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "project_checklist_created") {
        const id = ctx.db.normalizeId("projectChecklists", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "list_item_created") {
        const id = ctx.db.normalizeId("categoryItems", item.targetId);
        if (id) await ctx.db.delete(id);
      } else if (item.kind === "widget") {
        const id = ctx.db.normalizeId("spongyWidgets", item.targetId);
        if (id) await ctx.db.patch(id, { isHidden: true });
      } else if (item.kind === "widget_hidden") {
        const id = ctx.db.normalizeId("spongyWidgets", item.targetId);
        if (id) await ctx.db.patch(id, { isHidden: false });
      } else if (item.kind === "memory") {
        const id = ctx.db.normalizeId("spongyMemories", item.targetId);
        if (id) await ctx.db.delete(id);
      }
    } catch (e) {
      console.warn("undoReceiptItem target rollback warning:", e);
    }
  }

  const updated = msg.receiptItems.map((r) =>
    r.id === receiptItemId ? { ...r, undone: true } : r
  );
  await ctx.db.patch(msg._id, { receiptItems: updated });
  return { success: true, summary: item.summary };
}

// ─── Queries ──────────────────────────────────────────────────────────────────

export const getDaySnapshot = query({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByDay(ctx, args.userId, args.dayKey);

    const rawLogs = await ctx.db
      .query("activityLogs")
      .withIndex("by_user_dayKey", (q) =>
        q.eq("userId", args.userId).eq("dayKey", args.dayKey)
      )
      .order("desc")
      .take(250);

    const logs = rawLogs.filter((l) => !l.isDeleted);

    const bucketTotals = {
      planned_focus: 0,
      reactive_work: 0,
      rest: 0,
      drift: 0,
      effortTotalMs: 0,
      wallClockMs: computeWallClockMs(logs),
    };

    for (const log of logs) {
      const dur = Math.max(0, log.durationMs || 0);
      bucketTotals[log.bucket] += dur;
      bucketTotals.effortTotalMs += dur;
    }

    const dayWidgets = await ctx.db
      .query("spongyWidgets")
      .withIndex("by_user_dayKey", (q) =>
        q.eq("userId", args.userId).eq("dayKey", args.dayKey)
      )
      .take(50);

    const pinnedWidgets = await ctx.db
      .query("spongyWidgets")
      .withIndex("by_user_scope", (q) =>
        q.eq("userId", args.userId).eq("scope", "pinned")
      )
      .take(50);

    const widgetMap = new Map<string, Doc<"spongyWidgets">>();
    for (const w of [...pinnedWidgets, ...dayWidgets]) {
      if (!w.isHidden) widgetMap.set(w._id, w);
    }
    const widgets = Array.from(widgetMap.values()).sort((a, b) => a.order - b.order);

    const messages = await ctx.db
      .query("spongyMessages")
      .withIndex("by_user_dayKey", (q) =>
        q.eq("userId", args.userId).eq("dayKey", args.dayKey)
      )
      .order("asc")
      .take(100);

    const memories = await ctx.db
      .query("spongyMemories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(100);

    return {
      session: session ?? null,
      logs,
      widgets,
      messages,
      bucketTotals,
      memories,
    };
  },
});

export const getPinnedNormalWidgets = query({
  args: { userId: v.union(v.id("users"), v.string()) },
  handler: async (ctx, args) => {
    const all = await ctx.db
      .query("spongyWidgets")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(100);
    return all
      .filter((w) => !w.isHidden && w.pinToNormal)
      .sort((a, b) => a.order - b.order);
  },
});

export const getMemories = query({
  args: { userId: v.union(v.id("users"), v.string()) },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("spongyMemories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(100);
  },
});

export const getStreakRhythm = query({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKeys: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const orderedKeys = args.dayKeys.slice(-7);
    const sessions = await ctx.db
      .query("daySessions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(120);

    const sessionMap = new Map<string, Doc<"daySessions">>();
    for (const s of sessions) sessionMap.set(s.dayKey, s);

    const recentLogs = await ctx.db
      .query("activityLogs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(500);

    const focusDaySet = new Set<string>();
    for (const l of recentLogs) {
      if (l.isDeleted) continue;
      if (l.bucket === "planned_focus" || l.bucket === "reactive_work") {
        focusDaySet.add(l.dayKey);
      }
    }

    const todos = await ctx.db
      .query("todos")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(300);

    for (const t of todos) {
      if (t.status === "done" && t.originDayKey) {
        focusDaySet.add(t.originDayKey);
      }
    }

    const rhythm = orderedKeys.map((dk) => {
      const s = sessionMap.get(dk);
      const hasWork = focusDaySet.has(dk);
      let state:
        | "completed"
        | "rest_shield"
        | "rescued"
        | "low_energy"
        | "unplanned_pause"
        | "empty" = "empty";

      if (s?.healedYesterday && hasWork) {
        state = "rescued";
      } else if (s?.mode === "day_off_planned") {
        state = "rest_shield";
      } else if (s?.mode === "day_off_unplanned") {
        state = "unplanned_pause";
      } else if (s?.mode === "low_energy" && hasWork) {
        state = "low_energy";
      } else if (hasWork) {
        state = "completed";
      }

      return {
        dayKey: dk,
        state,
        avoidanceFlagged: Boolean(s?.avoidanceFlagged),
        streakShieldUsed: Boolean(s?.streakShieldUsed),
      };
    });

    // Compute active streak walking backward from latest key
    let activeStreak = 0;
    for (let i = rhythm.length - 1; i >= 0; i--) {
      const st = rhythm[i].state;
      if (st === "completed" || st === "rescued" || st === "low_energy") {
        activeStreak++;
      } else if (st === "rest_shield" || (st === "unplanned_pause" && rhythm[i].streakShieldUsed)) {
        // Shielded day preserves streak without adding a fake work day
        continue;
      } else if (i === rhythm.length - 1 && st === "empty") {
        // Today hasn't logged work yet — don't break streak mid-day
        continue;
      } else {
        break;
      }
    }

    const unplannedPausesThisWeek = rhythm.filter(
      (r) => r.state === "unplanned_pause"
    ).length;

    const latestKey = orderedKeys[orderedKeys.length - 1];
    const currentMonth = latestKey ? latestKey.slice(0, 7) : "";
    const unplannedPausesThisMonth = sessions.filter(
      (s) =>
        s.mode === "day_off_unplanned" &&
        currentMonth &&
        s.dayKey.startsWith(currentMonth)
    ).length;

    const latestSession = latestKey ? sessionMap.get(latestKey) : undefined;
    const memories = await ctx.db
      .query("spongyMemories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(50);

    const plannedRestDay = memories.find((m) => m.kind === "rest_day")?.value || "";
    const companionEnabledMem = memories.find((m) => m.key === "companion_enabled");
    const companionEnabled = companionEnabledMem ? companionEnabledMem.value === "true" : false;

    return {
      rhythm,
      activeStreak,
      unplannedPausesThisWeek,
      weeklyAllowance: 1,
      unplannedPausesThisMonth,
      monthlyAllowance: 3,
      avoidanceFlagged: Boolean(latestSession?.avoidanceFlagged),
      currentMode: latestSession?.mode ?? "normal",
      plannedRestDay,
      companionEnabled,
    };
  },
});

export const getBotInsights = query({
  args: { userId: v.union(v.id("users"), v.string()) },
  handler: async (ctx, args) => {
    const logs = await ctx.db
      .query("activityLogs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(300);

    const activeLogs = logs.filter((l) => !l.isDeleted);

    const goals = await ctx.db
      .query("yearlyGoals")
      .withIndex("by_user_year", (q) => q.eq("userId", args.userId))
      .take(100);

    const categories = await ctx.db
      .query("projectCategories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(100);

    const subCategories = await ctx.db
      .query("projectSubCategories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(100);

    const projects = await ctx.db
      .query("projects")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(150);

    const goalStats: Record<string, { count: number; durationMs: number }> = {};
    const projectStats: Record<string, { count: number; durationMs: number }> = {};
    const clusterMap: Record<string, { keyword: string; logIds: Id<"activityLogs">[]; durationMs: number; sampleTitle: string }> = {};

    for (const log of activeLogs) {
      if (log.linkedGoalId) {
        const entry = goalStats[log.linkedGoalId] || { count: 0, durationMs: 0 };
        entry.count += 1;
        entry.durationMs += log.durationMs;
        goalStats[log.linkedGoalId] = entry;
      }
      if (log.linkedProjectId) {
        const entry = projectStats[log.linkedProjectId] || { count: 0, durationMs: 0 };
        entry.count += 1;
        entry.durationMs += log.durationMs;
        projectStats[log.linkedProjectId] = entry;
      }
      if (
        !log.linkedProjectId &&
        !log.linkedCategoryId &&
        (log.bucket === "planned_focus" || log.bucket === "reactive_work")
      ) {
        const kw = extractKeyword(log.title);
        if (kw) {
          const cluster = clusterMap[kw] || {
            keyword: kw,
            logIds: [],
            durationMs: 0,
            sampleTitle: log.title,
          };
          cluster.logIds.push(log._id);
          cluster.durationMs += log.durationMs;
          clusterMap[kw] = cluster;
        }
      }
    }

    const activeGoals = goals.map((g) => ({
      _id: g._id,
      text: g.text,
      year: g.year,
      month: g.month,
      color: g.color,
      isCompleted: Boolean(g.isCompleted),
      logCount: goalStats[g._id]?.count || 0,
      durationMs: goalStats[g._id]?.durationMs || 0,
    }));

    const activeProjects = projects.map((p) => ({
      _id: p._id,
      name: p.name,
      color: p.color,
      icon: p.icon,
      categoryId: p.categoryId,
      subCategoryId: p.subCategoryId,
      logCount: projectStats[p._id]?.count || 0,
      durationMs: projectStats[p._id]?.durationMs || 0,
    }));

    // Suggest confirm-before-link matches for unlinked logs matching existing goals or projects
    const goalSuggestions: Array<{
      logId: Id<"activityLogs">;
      logTitle: string;
      goalId: Id<"yearlyGoals">;
      goalText: string;
    }> = [];

    const spaceClusters = Object.values(clusterMap)
      .filter((c) => c.logIds.length >= 2)
      .map((c) => {
        const matchingProject = projects.find((p) =>
          p.name.toLowerCase().includes(c.keyword)
        );
        return {
          keyword: c.keyword,
          label: matchingProject ? matchingProject.name : c.sampleTitle,
          logIds: c.logIds,
          count: c.logIds.length,
          durationMs: c.durationMs,
          existingProjectId: matchingProject?._id ?? null,
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);

    for (const log of activeLogs) {
      if (log.linkedGoalId || log.bucket === "rest" || log.bucket === "drift") continue;
      const lowerTitle = log.title.toLowerCase();
      const match = goals.find((g) => {
        if (g.isCompleted) return false;
        const kw = extractKeyword(g.text);
        return kw && lowerTitle.includes(kw);
      });
      if (match && goalSuggestions.length < 6) {
        goalSuggestions.push({
          logId: log._id,
          logTitle: log.title,
          goalId: match._id,
          goalText: match.text,
        });
      }
    }

    return {
      activeGoals: activeGoals.sort((a, b) => b.durationMs - a.durationMs),
      goalSuggestions,
      categories,
      subCategories,
      activeProjects: activeProjects.sort((a, b) => b.durationMs - a.durationMs),
      spaceClusters,
      unlinkedWorkCount: activeLogs.filter(
        (l) =>
          !l.linkedProjectId &&
          !l.linkedCategoryId &&
          (l.bucket === "planned_focus" || l.bucket === "reactive_work")
      ).length,
    };
  },
});

export const getCatchUpItems = query({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    nowMs: v.number(),
    yesterdayDayKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const allTodos = await ctx.db
      .query("todos")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(250);

    const [y, m, d] = args.dayKey.split("-").map(Number);
    const todayStartMs = new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
    const todayEndMs = todayStartMs + 86400000;
    const yesterdayStartMs = todayStartMs - 86400000;

    const topTasks = allTodos.filter(
      (t) => !t.parentId && (!t.type || t.type === "task")
    );

    const overdueToday = topTasks
      .filter((t) => {
        const status = t.status || "not_started";
        if (status === "done" || status === "in_progress") return false;
        if (typeof t.dueDate !== "number") return false;
        const dt = new Date(t.dueDate);
        const hasClock = !(dt.getHours() === 0 && dt.getMinutes() === 0);
        if (!hasClock) return false;
        return (
          t.dueDate >= todayStartMs &&
          t.dueDate < todayEndMs &&
          t.dueDate < args.nowMs - 5 * 60000
        );
      })
      .sort((a, b) => (a.dueDate ?? 0) - (b.dueDate ?? 0))
      .slice(0, 12);

    const yesterdayUnfinished = topTasks
      .filter((t) => {
        const status = t.status || "not_started";
        if (status === "done") return false;
        if (args.yesterdayDayKey && t.originDayKey === args.yesterdayDayKey) {
          return true;
        }
        const refTs = t.dueDate ?? t.date;
        return (
          typeof refTs === "number" &&
          refTs >= yesterdayStartMs &&
          refTs < todayStartMs
        );
      })
      .slice(0, 8);

    const autoCompleted = topTasks
      .filter((t) => t.status === "done" && typeof t.autoCompletedAt === "number")
      .slice(0, 6);

    const runawayTimers = topTasks
      .filter(
        (t) =>
          t.status === "in_progress" &&
          typeof t.timerStartTime === "number" &&
          args.nowMs - t.timerStartTime >= 3 * 3600000
      )
      .slice(0, 4);

    return {
      overdueToday: overdueToday.map((t) => ({
        _id: t._id,
        text: t.text,
        status: t.status || "not_started",
        dueDate: t.dueDate,
        timerDuration: t.timerDuration,
        priority: t.priority,
        projectId: t.projectId,
        goalId: t.goalId,
        kind: "overdue_today" as const,
      })),
      yesterdayUnfinished: yesterdayUnfinished.map((t) => ({
        _id: t._id,
        text: t.text,
        status: t.status || "not_started",
        dueDate: t.dueDate ?? t.date,
        timerDuration: t.timerDuration,
        priority: t.priority,
        projectId: t.projectId,
        goalId: t.goalId,
        kind: "yesterday_unfinished" as const,
      })),
      autoCompleted: autoCompleted.map((t) => ({
        _id: t._id,
        text: t.text,
        autoCompletedAt: t.autoCompletedAt,
        timerDuration: t.timerDuration,
        kind: "auto_completed" as const,
      })),
      runawayTimers: runawayTimers.map((t) => ({
        _id: t._id,
        text: t.text,
        timerStartTime: t.timerStartTime,
        timerDuration: t.timerDuration,
        kind: "runaway_timer" as const,
      })),
      totalCount:
        overdueToday.length +
        yesterdayUnfinished.length +
        autoCompleted.length +
        runawayTimers.length,
    };
  },
});

export const getDayContextInternal = internalQuery({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    nowMs: v.number(),
    timeZoneOffsetMins: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByDay(ctx, args.userId, args.dayKey);
    const logs = (
      await ctx.db
        .query("activityLogs")
        .withIndex("by_user_dayKey", (q) =>
          q.eq("userId", args.userId).eq("dayKey", args.dayKey)
        )
        .order("desc")
        .take(40)
    ).filter((l) => !l.isDeleted);

    const allTodos = await ctx.db
      .query("todos")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(120);

    const taskCandidates = allTodos.filter((t) => !t.parentId && (!t.type || t.type === "task"));
    const runningOrPaused = taskCandidates.filter(
      (t) => t.status === "in_progress" || t.status === "paused"
    );
    const otherActive = taskCandidates.filter(
      (t) =>
        t.status !== "in_progress" &&
        t.status !== "paused" &&
        (t.status || "not_started") !== "done"
    );
    const doneTasks = taskCandidates.filter((t) => t.status === "done");
    const activeFirst = [...runningOrPaused, ...otherActive, ...doneTasks];

    const tasks = activeFirst.slice(0, 40).map((t) => {
      const entry: Record<string, any> = {
        _id: t._id,
        text: t.text,
        status: t.status || "not_started",
      };
      if (t.priority) entry.priority = t.priority;
      if (t.date) entry.date = t.date;
      if (t.dueDate) entry.dueDate = t.dueDate;
      if (t.autoCompletedAt) entry.autoCompletedAt = t.autoCompletedAt;
      if (t.timerDuration) entry.timerDuration = t.timerDuration;
      if (t.timerDirection) entry.timerDirection = t.timerDirection;
      if (t.timerStartTime) entry.timerStartTime = t.timerStartTime;
      if (typeof t.timeLeftAtPause === "number") entry.timeLeftAtPause = t.timeLeftAtPause;
      if (t.projectId) entry.projectId = t.projectId;
      if (t.categoryId) entry.categoryId = t.categoryId;
      if (t.subCategoryId) entry.subCategoryId = t.subCategoryId;
      if (t.goalId) entry.goalId = t.goalId;
      if (t.hashtags?.length) entry.hashtags = t.hashtags;
      if (t.location) entry.location = t.location;
      if (t.meetingLink) entry.meetingLink = t.meetingLink;
      return entry;
    });

    const subtaskCandidates = allTodos.filter((t) => Boolean(t.parentId));
    const orderedSubtasks = [
      ...subtaskCandidates.filter((t) => t.status === "in_progress" || t.status === "paused"),
      ...subtaskCandidates.filter(
        (t) => t.status !== "in_progress" && t.status !== "paused" && t.status !== "done"
      ),
      ...subtaskCandidates.filter((t) => t.status === "done"),
    ];
    const subtasks = orderedSubtasks.slice(0, 30).map((s) => ({
      _id: s._id,
      parentId: s.parentId,
      text: s.text,
      status: s.status || "not_started",
      ...(s.timerDuration ? { timerDuration: s.timerDuration } : {}),
      ...(s.timerStartTime ? { timerStartTime: s.timerStartTime } : {}),
    }));

    const taskChecklists: Array<Record<string, any>> = [];
    for (const t of activeFirst.slice(0, 15)) {
      if (taskChecklists.length >= 40) break;
      const items = await ctx.db
        .query("taskChecklists")
        .withIndex("by_todo", (q) => q.eq("todoId", t._id))
        .take(10);
      for (const it of items) {
        if (taskChecklists.length >= 40) break;
        taskChecklists.push({
          _id: it._id,
          todoId: it.todoId,
          text: it.text,
          isCompleted: it.isCompleted,
        });
      }
    }

    const homeChecklists = allTodos
      .filter((t) => !t.parentId && t.type === "checklist")
      .slice(0, 15)
      .map((c) => ({
        _id: c._id,
        text: c.text,
        status: c.status || "not_started",
        ...(c.hashtags?.length ? { hashtags: c.hashtags } : {}),
      }));

    const reminders = allTodos
      .filter(
        (t) =>
          t.type === "reminder" ||
          t.type === "meeting" ||
          t.type === "appointment"
      )
      .slice(0, 20)
      .map((r) => ({
        _id: r._id,
        type: r.type,
        text: r.text,
        status: r.status || "not_started",
        ...(r.dueDate ? { dueDate: r.dueDate } : {}),
        ...(r.location ? { location: r.location } : {}),
        ...(r.meetingLink ? { meetingLink: r.meetingLink } : {}),
        ...(r.repeatPeriod ? { repeatPeriod: r.repeatPeriod } : {}),
        ...(r.repeatCount ? { repeatCount: r.repeatCount } : {}),
      }));

    const notes = allTodos
      .filter((t) => t.type === "note")
      .slice(0, 12)
      .map((n) => {
        const previewSource = n.description || n.transcript || "";
        return {
          _id: n._id,
          text: n.text,
          ...(previewSource ? { bodyPreview: previewSource.slice(0, 200) } : {}),
          ...(n.aiSummary ? { aiSummary: n.aiSummary.slice(0, 160) } : {}),
          ...(n.audioStorageId ? { hasAudio: true } : {}),
          ...(n.hashtags?.length ? { hashtags: n.hashtags } : {}),
          ...(n.projectId ? { projectId: n.projectId } : {}),
          ...(n.goalId ? { goalId: n.goalId } : {}),
        };
      });

    const goals = await ctx.db
      .query("yearlyGoals")
      .withIndex("by_user_year", (q) => q.eq("userId", args.userId))
      .take(30);

    const achievements = await ctx.db
      .query("yearlyAchievements")
      .withIndex("by_user_year", (q) => q.eq("userId", args.userId))
      .take(20);

    const categories = await ctx.db
      .query("projectCategories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(25);

    const subCategories = await ctx.db
      .query("projectSubCategories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(30);

    const projects = await ctx.db
      .query("projects")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(35);

    const projectResources = await ctx.db
      .query("projectResources")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(25);

    const projectChecklists = await ctx.db
      .query("projectChecklists")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(30);

    const categoryItems: Array<Record<string, any>> = [];
    for (const cat of categories.slice(0, 10)) {
      if (categoryItems.length >= 35) break;
      for (const listType of ["checklist", "bullet", "toggle"]) {
        if (categoryItems.length >= 35) break;
        const rows = await ctx.db
          .query("categoryItems")
          .withIndex("by_category_type", (q) =>
            q.eq("categoryId", cat._id).eq("listType", listType)
          )
          .take(6);
        for (const r of rows) {
          if (categoryItems.length >= 35) break;
          categoryItems.push({
            _id: r._id,
            categoryId: r.categoryId,
            listType: r.listType,
            text: r.text,
            ...(r.content ? { content: r.content.slice(0, 120) } : {}),
            ...(typeof r.isCompleted === "boolean" ? { isCompleted: r.isCompleted } : {}),
          });
        }
      }
    }
    const dayStartUtc = dayKeyStartUtcMs(args.dayKey, args.timeZoneOffsetMins);
    for (const listType of ["checklist", "bullet", "toggle"]) {
      if (categoryItems.length >= 35) break;
      const rows = await ctx.db
        .query("categoryItems")
        .withIndex("by_date_type", (q) =>
          q.eq("date", dayStartUtc).eq("listType", listType)
        )
        .take(10);
      for (const r of rows) {
        if (r.userId && r.userId !== args.userId) continue;
        if (categoryItems.length >= 35) break;
        categoryItems.push({
          _id: r._id,
          date: r.date,
          listType: r.listType,
          text: r.text,
          ...(r.content ? { content: r.content.slice(0, 120) } : {}),
          ...(typeof r.isCompleted === "boolean" ? { isCompleted: r.isCompleted } : {}),
        });
      }
    }

    const dayWidgets = await ctx.db
      .query("spongyWidgets")
      .withIndex("by_user_dayKey", (q) =>
        q.eq("userId", args.userId).eq("dayKey", args.dayKey)
      )
      .take(15);
    const pinnedWidgets = await ctx.db
      .query("spongyWidgets")
      .withIndex("by_user_scope", (q) =>
        q.eq("userId", args.userId).eq("scope", "pinned")
      )
      .take(15);
    const widgetMap = new Map<string, Doc<"spongyWidgets">>();
    for (const w of [...pinnedWidgets, ...dayWidgets]) {
      if (!w.isHidden) widgetMap.set(w._id, w);
    }

    const memories = await ctx.db
      .query("spongyMemories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(25);

    const recentMsgs = await ctx.db
      .query("spongyMessages")
      .withIndex("by_user_dayKey", (q) =>
        q.eq("userId", args.userId).eq("dayKey", args.dayKey)
      )
      .order("desc")
      .take(8);

    const lastSpongy = recentMsgs.find((m) => m.role === "spongy");
    const activePendingMsg = recentMsgs.find(
      (m) => m.role === "spongy" && m.pendingPlan?.status === "pending"
    );
    const activePendingPlan = activePendingMsg?.pendingPlan
      ? {
          messageId: String(activePendingMsg._id),
          transcript: activePendingMsg.pendingPlan.transcript,
          actions: activePendingMsg.pendingPlan.actions,
        }
      : null;
    const lastSpongyMeta = lastSpongy
      ? {
          lastSpongyMessageId: lastSpongy._id,
          ...(activePendingPlan ? { activePendingPlan } : {}),
          undoableReceipts: (lastSpongy.receiptItems || [])
            .filter((r) => r.canUndo && !r.undone)
            .map((r) => ({ id: r.id, kind: r.kind, summary: r.summary })),
          unresolvedSuggestions: (lastSpongy.suggestedLinks || [])
            .filter((s) => !s.resolved)
            .map((s) => ({
              id: s.id,
              activityLogId: s.activityLogId,
              entityKind: s.entityKind,
              entityId: s.entityId,
              entityName: s.entityName,
            })),
          ...(lastSpongy.overlapChoice && !lastSpongy.overlapChoice.resolvedMode
            ? { unresolvedOverlap: lastSpongy.overlapChoice }
            : {}),
        }
      : null;

    let userSettings: Record<string, any> | null = null;
    const normalizedUserId = ctx.db.normalizeId("users", String(args.userId));
    if (normalizedUserId) {
      const userDoc = await ctx.db.get(normalizedUserId);
      if (userDoc) {
        userSettings = {
          language: userDoc.language || "en",
          notificationsEnabled: userDoc.notificationsEnabled ?? true,
          ...(userDoc.notificationSound ? { notificationSound: userDoc.notificationSound } : {}),
          ...(userDoc.dayStartMinutes !== undefined ? { dayStartMinutes: userDoc.dayStartMinutes } : {}),
          ...(userDoc.dayLengthMinutes !== undefined ? { dayLengthMinutes: userDoc.dayLengthMinutes } : {}),
          showPrayerTimes: userDoc.showPrayerTimes ?? false,
          ...(userDoc.name ? { name: userDoc.name } : {}),
        };
      }
    }

    const latestDayInsight = await ctx.db
      .query("userInsights")
      .withIndex("by_user_period", (q) =>
        q.eq("userId", args.userId).eq("period", "day")
      )
      .order("desc")
      .first();
    const latestWeekInsight = await ctx.db
      .query("userInsights")
      .withIndex("by_user_period", (q) =>
        q.eq("userId", args.userId).eq("period", "week")
      )
      .order("desc")
      .first();
    const formatInsight = (ins: Doc<"userInsights"> | null) =>
      ins
        ? {
            productivityScore: ins.productivityScore,
            consistencyStreak: ins.consistencyStreak,
            overdueCount: ins.overdueCount,
            balanceScore: ins.balanceScore,
            topTopics: ins.topTopics.slice(0, 5).map((t) => t.name),
            neglectedTopics: ins.neglectedTopics.slice(0, 5).map((t) => t.name),
          }
        : null;

    const catchUpCandidates = taskCandidates
      .filter((t) => {
        if ((t.status || "not_started") === "done") return false;
        const refTs = t.dueDate ?? t.date;
        if (typeof refTs !== "number") return false;
        return refTs < args.nowMs - 5 * 60000 && refTs >= dayStartUtc - 86400000;
      })
      .slice(0, 8)
      .map((t) => ({
        _id: t._id,
        text: t.text,
        status: t.status || "not_started",
        ...(t.dueDate ? { dueDate: t.dueDate } : {}),
        ...(t.date ? { date: t.date } : {}),
        ...(t.timerDuration ? { timerDuration: t.timerDuration } : {}),
      }));

    return {
      session,
      ...(catchUpCandidates.length ? { catchUpCandidates } : {}),
      logs: logs.map((l) => {
        const entry: Record<string, any> = {
          _id: l._id,
          title: l.title,
          bucket: l.bucket,
          durationMs: l.durationMs,
        };
        if (l.startTime) entry.startTime = l.startTime;
        if (l.endTime) entry.endTime = l.endTime;
        if (l.isFuzzyDuration) entry.isFuzzyDuration = true;
        if (l.linkedTodoId) entry.linkedTodoId = l.linkedTodoId;
        if (l.linkedProjectId) entry.linkedProjectId = l.linkedProjectId;
        if (l.linkedGoalId) entry.linkedGoalId = l.linkedGoalId;
        return entry;
      }),
      todos: tasks,
      ...(subtasks.length ? { subtasks } : {}),
      ...(taskChecklists.length ? { taskChecklists } : {}),
      ...(homeChecklists.length ? { homeChecklists } : {}),
      ...(reminders.length ? { reminders } : {}),
      ...(notes.length ? { notes } : {}),
      ...(goals.length
        ? {
            goals: goals.map((g) => ({
              _id: g._id,
              text: g.text,
              year: g.year,
              ...(g.month !== undefined ? { month: g.month } : {}),
              ...(g.day !== undefined ? { day: g.day } : {}),
              ...(g.description ? { description: g.description.slice(0, 100) } : {}),
              ...(g.category ? { category: g.category } : {}),
              ...(g.categoryId ? { categoryId: g.categoryId } : {}),
              ...(g.projectId ? { projectId: g.projectId } : {}),
              isCompleted: Boolean(g.isCompleted),
              ...(g.milestones?.length ? { milestones: g.milestones } : {}),
            })),
          }
        : {}),
      ...(achievements.length
        ? {
            achievements: achievements.map((a) => ({
              _id: a._id,
              text: a.text,
              year: a.year,
              ...(a.month !== undefined ? { month: a.month } : {}),
              ...(a.day !== undefined ? { day: a.day } : {}),
              isCompleted: Boolean(a.isCompleted),
            })),
          }
        : {}),
      ...(categories.length
        ? { categories: categories.map((c) => ({ _id: c._id, name: c.name })) }
        : {}),
      ...(subCategories.length
        ? {
            subCategories: subCategories.map((sc) => ({
              _id: sc._id,
              name: sc.name,
              categoryId: sc.categoryId,
            })),
          }
        : {}),
      ...(projects.length
        ? {
            projects: projects.map((p) => ({
              _id: p._id,
              name: p.name,
              ...(p.categoryId ? { categoryId: p.categoryId } : {}),
              ...(p.subCategoryId ? { subCategoryId: p.subCategoryId } : {}),
              ...(p.goalId ? { goalId: p.goalId } : {}),
              ...(p.status ? { status: p.status } : {}),
            })),
          }
        : {}),
      ...(projectResources.length
        ? {
            projectResources: projectResources.map((r) => ({
              _id: r._id,
              projectId: r.projectId,
              type: r.type,
              title: r.title,
              ...(r.url ? { url: r.url } : {}),
              ...(r.note ? { note: r.note } : {}),
            })),
          }
        : {}),
      ...(projectChecklists.length
        ? {
            projectChecklists: projectChecklists.map((c) => ({
              _id: c._id,
              projectId: c.projectId,
              text: c.text,
              isCompleted: c.isCompleted,
            })),
          }
        : {}),
      ...(categoryItems.length ? { categoryItems } : {}),
      ...(widgetMap.size
        ? {
            widgets: Array.from(widgetMap.values()).map((w) => ({
              _id: w._id,
              widgetType: w.widgetType,
              title: w.title,
              scope: w.scope,
              ...(w.pinToNormal ? { pinToNormal: true } : {}),
            })),
          }
        : {}),
      ...(memories.length
        ? {
            memories: memories.map((m) => ({
              _id: m._id,
              kind: m.kind,
              key: m.key,
              value: m.value,
            })),
          }
        : {}),
      ...(userSettings ? { userSettings } : {}),
      ...(latestDayInsight || latestWeekInsight
        ? {
            insightsSummary: {
              ...(latestDayInsight ? { day: formatInsight(latestDayInsight) } : {}),
              ...(latestWeekInsight ? { week: formatInsight(latestWeekInsight) } : {}),
            },
          }
        : {}),
      ...(lastSpongyMeta ? { lastSpongyMeta } : {}),
      ...(recentMsgs.length
        ? {
            recentMessages: recentMsgs.reverse().map((m) => ({
              role: m.role,
              text: (m.transcript || m.text || "").slice(0, 400),
              ...(m.toolTrace?.length ? { toolTrace: m.toolTrace } : {}),
              ...(m.receiptItems?.length
                ? {
                    receipts: m.receiptItems
                      .filter((r) => !r.undone)
                      .map((r) => ({ kind: r.kind, summary: r.summary, targetId: r.targetId })),
                  }
                : {}),
            })),
          }
        : {}),
    };
  },
});

// ─── Mutations ────────────────────────────────────────────────────────────────

export const startDay = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    source: v.union(v.literal("explicit"), v.literal("implicit")),
    startedAt: v.optional(v.number()),
    timeZoneOffsetMins: v.optional(v.number()),
    localId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = args.startedAt ?? Date.now();
    const session = await getOrCreateSession(ctx, args.userId, args.dayKey, args.localId);
    if (session.startedAt) return session;

    const wakeMins = session.wakeBaselineMins ?? 8 * 60;
    const nowMins = computeLocalMinutesFromTimestamp(now, args.timeZoneOffsetMins);
    const shouldCheckGap =
      args.source === "implicit" && nowMins - wakeMins > 60;

    const gapFromMs =
      dayKeyStartUtcMs(args.dayKey, args.timeZoneOffsetMins) + wakeMins * 60000;

    await ctx.db.patch(session._id, {
      startedAt: now,
      startSource: args.source,
      morningGapStatus: shouldCheckGap ? "pending" : "none",
      morningGapFromMs: shouldCheckGap ? gapFromMs : undefined,
      morningGapToMs: shouldCheckGap ? now : undefined,
    });

    return await ctx.db.get(session._id);
  },
});

export const closeDay = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    closedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const session = await getOrCreateSession(ctx, args.userId, args.dayKey);
    await ctx.db.patch(session._id, { closedAt: args.closedAt ?? Date.now() });
    return { success: true };
  },
});

export const resolveMorningGap = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    resolution: v.union(
      v.literal("slept_in"),
      v.literal("errands"),
      v.literal("wasted")
    ),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await getOrCreateSession(ctx, args.userId, args.dayKey);
    await ctx.db.patch(session._id, { morningGapStatus: "resolved" });

    let createdLogId: Id<"activityLogs"> | null = null;
    if (
      (args.resolution === "errands" || args.resolution === "wasted") &&
      session.morningGapFromMs &&
      session.morningGapToMs &&
      session.morningGapToMs > session.morningGapFromMs
    ) {
      createdLogId = await ctx.db.insert("activityLogs", {
        userId: args.userId,
        dayKey: args.dayKey,
        title:
          args.title ||
          (args.resolution === "errands"
            ? "Offline errands / morning work"
            : "Morning lost / drift time"),
        bucket: args.resolution === "errands" ? "reactive_work" : "drift",
        actor: "spongy",
        startTime: session.morningGapFromMs,
        endTime: session.morningGapToMs,
        durationMs: session.morningGapToMs - session.morningGapFromMs,
        isFuzzyDuration: false,
        source: "manual",
        linkStatus: "none",
      });
    }

    return { success: true, createdLogId };
  },
});

async function applyDayModeWithGuardrails(
  ctx: MutationCtx,
  userId: Id<"users"> | string,
  dayKey: string,
  mode: "normal" | "low_energy" | "day_off_planned" | "day_off_unplanned"
) {
  const session = await getOrCreateSession(ctx, userId, dayKey);

  if (mode === "day_off_planned" || mode === "day_off_unplanned") {
    const memories = await ctx.db
      .query("spongyMemories")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(50);

    const restDayMem = memories
      .find((m) => m.kind === "rest_day")
      ?.value?.toLowerCase();
    const weekday = getWeekdayFromDayKey(dayKey);
    const isPlannedRestDay = Boolean(
      restDayMem && restDayMem.includes(weekday.slice(0, 3))
    );

    if (mode === "day_off_planned" || isPlannedRestDay) {
      await ctx.db.patch(session._id, {
        mode: "day_off_planned",
        streakShieldUsed: true,
        avoidanceFlagged: false,
      });
      return {
        sessionId: session._id,
        mode: "day_off_planned" as const,
        streakShieldUsed: true,
        avoidanceTriggered: false,
      };
    }

    // Anti-avoidance check for unplanned pauses
    const prevKey = getPreviousDayKey(dayKey);
    const prevSession = await getSessionByDay(ctx, userId, prevKey);
    const consecutive = prevSession?.mode === "day_off_unplanned";

    const allSessions = await ctx.db
      .query("daySessions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(60);

    const monthPrefix = dayKey.slice(0, 7);
    const monthlyUnplanned = allSessions.filter(
      (s) =>
        s.dayKey !== dayKey &&
        s.mode === "day_off_unplanned" &&
        s.dayKey.startsWith(monthPrefix)
    ).length;

    const exceedsAllowance = monthlyUnplanned >= 3 || consecutive;
    await ctx.db.patch(session._id, {
      mode: "day_off_unplanned",
      streakShieldUsed: !exceedsAllowance,
      avoidanceFlagged: exceedsAllowance,
    });

    return {
      sessionId: session._id,
      mode: "day_off_unplanned" as const,
      streakShieldUsed: !exceedsAllowance,
      avoidanceTriggered: exceedsAllowance,
      suggestedMode: exceedsAllowance ? ("low_energy" as const) : undefined,
    };
  }

  await ctx.db.patch(session._id, {
    mode,
    streakShieldUsed: false,
    avoidanceFlagged: false,
  });

  return {
    sessionId: session._id,
    mode,
    streakShieldUsed: false,
    avoidanceTriggered: false,
  };
}

function getNextDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

async function shiftFlexibleTasksHelper(
  ctx: MutationCtx,
  userId: Id<"users"> | string,
  dayKey: string,
  timeZoneOffsetMins?: number,
  targetDayKey?: string
): Promise<{ shiftedCount: number; shiftedIds: Id<"todos">[]; nextDayKey: string }> {
  const todayStart = dayKeyStartUtcMs(dayKey, timeZoneOffsetMins);
  const tomorrowStart = todayStart + 86400000;
  const nextDayKey = targetDayKey || getNextDayKey(dayKey);
  const targetStart = targetDayKey
    ? dayKeyStartUtcMs(targetDayKey, timeZoneOffsetMins)
    : tomorrowStart;

  const allTodos = await ctx.db
    .query("todos")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(200);

  const shiftedIds: Id<"todos">[] = [];
  for (const t of allTodos) {
    if (t.parentId) continue;
    // Preserve fixed reminders, meetings, appointments, and notes
    if (t.type && t.type !== "task") continue;
    if (t.status === "done") continue;
    const isTodayTask =
      t.originDayKey === dayKey ||
      (typeof t.date === "number" && t.date >= todayStart && t.date < tomorrowStart) ||
      (!t.date && !t.originDayKey);
    if (!isTodayTask) continue;

    await ctx.db.patch(t._id, {
      date: targetStart + 9 * 3600000,
      originDayKey: nextDayKey,
      ...(t.status === "in_progress" ? { status: "paused", timerStartTime: undefined } : {}),
    });
    shiftedIds.push(t._id);
  }

  return { shiftedCount: shiftedIds.length, shiftedIds, nextDayKey };
}

export const shiftFlexibleTasksToTomorrow = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    timeZoneOffsetMins: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await shiftFlexibleTasksHelper(
      ctx,
      args.userId,
      args.dayKey,
      args.timeZoneOffsetMins
    );
  },
});

export const setDayMode = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    mode: dayModeValidator,
  },
  handler: async (ctx, args) => {
    const res = await applyDayModeWithGuardrails(
      ctx,
      args.userId,
      args.dayKey,
      args.mode
    );
    return {
      mode: res.mode,
      streakShieldUsed: res.streakShieldUsed,
      avoidanceTriggered: res.avoidanceTriggered,
      suggestedMode: res.suggestedMode,
    };
  },
});

export const logActivity = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    title: v.string(),
    bucket: bucketValidator,
    actor: v.optional(actorValidator),
    startTime: v.optional(v.number()),
    endTime: v.optional(v.number()),
    durationMs: v.number(),
    isFuzzyDuration: v.boolean(),
    parallelLaneGroupId: v.optional(v.string()),
    parentEnvelopeId: v.optional(v.id("activityLogs")),
    source: sourceValidator,
    linkedTodoId: v.optional(v.id("todos")),
    linkedProjectId: v.optional(v.id("projects")),
    linkedCategoryId: v.optional(v.id("projectCategories")),
    linkedSubCategoryId: v.optional(v.id("projectSubCategories")),
    linkedGoalId: v.optional(v.id("yearlyGoals")),
    linkStatus: v.optional(
      v.union(
        v.literal("none"),
        v.literal("suggested"),
        v.literal("confirmed"),
        v.literal("explicit")
      )
    ),
    suggestedEntityName: v.optional(v.string()),
    suggestedEntityKind: v.optional(entityKindValidator),
    markTodoDone: v.optional(v.boolean()),
    undoBatchId: v.optional(v.string()),
    localId: v.optional(v.string()),
    timeZoneOffsetMins: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    // Implicitly start day if not started yet
    const session = await getOrCreateSession(ctx, args.userId, args.dayKey);
    if (!session.startedAt) {
      const wakeMins = session.wakeBaselineMins ?? 8 * 60;
      const nowMins = computeLocalMinutesFromTimestamp(
        args.startTime ?? now,
        args.timeZoneOffsetMins
      );
      const shouldCheckGap = nowMins - wakeMins > 60;
      const gapFromMs =
        dayKeyStartUtcMs(args.dayKey, args.timeZoneOffsetMins) + wakeMins * 60000;
      await ctx.db.patch(session._id, {
        startedAt: args.startTime ?? now,
        startSource: "implicit",
        morningGapStatus: shouldCheckGap ? "pending" : "none",
        morningGapFromMs: shouldCheckGap ? gapFromMs : undefined,
        morningGapToMs: shouldCheckGap ? (args.startTime ?? now) : undefined,
      });
    }

    // Deduct duration from parent envelope when carving out
    if (args.parentEnvelopeId) {
      const parent = await ctx.db.get(args.parentEnvelopeId);
      if (parent && !parent.isDeleted) {
        const nextDur = Math.max(0, parent.durationMs - args.durationMs);
        await ctx.db.patch(parent._id, { durationMs: nextDur });
      }
    }

    // Detect overlapping clock block on same day (if not already in parallel lane or carved out)
    let overlappingLogId: Id<"activityLogs"> | null = null;
    if (
      !args.isFuzzyDuration &&
      !args.parentEnvelopeId &&
      !args.parallelLaneGroupId &&
      typeof args.startTime === "number" &&
      typeof args.endTime === "number"
    ) {
      const existingLogs = await ctx.db
        .query("activityLogs")
        .withIndex("by_user_dayKey", (q) =>
          q.eq("userId", args.userId).eq("dayKey", args.dayKey)
        )
        .take(100);
      for (const el of existingLogs) {
        if (
          el.isDeleted ||
          el.isFuzzyDuration ||
          typeof el.startTime !== "number" ||
          typeof el.endTime !== "number"
        ) {
          continue;
        }
        if (args.startTime < el.endTime && args.endTime > el.startTime) {
          overlappingLogId = el._id;
          break;
        }
      }
    }

    const logId = await insertWithLocalId(ctx, "activityLogs", args.localId, {
      userId: args.userId,
      dayKey: args.dayKey,
      title: args.title,
      bucket: args.bucket,
      actor: args.actor ?? "user",
      startTime: args.startTime,
      endTime: args.endTime,
      durationMs: Math.max(0, args.durationMs),
      isFuzzyDuration: args.isFuzzyDuration,
      parallelLaneGroupId: args.parallelLaneGroupId,
      parentEnvelopeId: args.parentEnvelopeId,
      source: args.source,
      linkedTodoId: args.linkedTodoId,
      linkedProjectId: args.linkedProjectId,
      linkedCategoryId: args.linkedCategoryId,
      linkedSubCategoryId: args.linkedSubCategoryId,
      linkedGoalId: args.linkedGoalId,
      linkStatus: args.linkStatus ?? "none",
      suggestedEntityName: args.suggestedEntityName,
      suggestedEntityKind: args.suggestedEntityKind,
      undoBatchId: args.undoBatchId,
      isDeleted: false,
    });

    if (args.linkedTodoId && args.markTodoDone) {
      const todo = await ctx.db.get(args.linkedTodoId);
      if (todo) {
        await ctx.db.patch(todo._id, {
          status: "done",
          completedAt: args.endTime ?? now,
          originDayKey: args.dayKey,
          timerStartTime: undefined,
        });
      }
    }

    return { success: true, logId, overlappingLogId };
  },
});

export const updateActivityLog = mutation({
  args: {
    id: v.id("activityLogs"),
    title: v.optional(v.string()),
    bucket: v.optional(bucketValidator),
    durationMs: v.optional(v.number()),
    startTime: v.optional(v.number()),
    endTime: v.optional(v.number()),
    isFuzzyDuration: v.optional(v.boolean()),
    isCompleted: v.optional(v.boolean()),
    linkedProjectId: v.optional(v.id("projects")),
    linkedGoalId: v.optional(v.id("yearlyGoals")),
    linkStatus: v.optional(
      v.union(
        v.literal("none"),
        v.literal("suggested"),
        v.literal("confirmed"),
        v.literal("explicit")
      )
    ),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return { success: false };

    const patch: Partial<Doc<"activityLogs">> = {};
    if (args.title !== undefined) patch.title = args.title;
    if (args.bucket !== undefined) patch.bucket = args.bucket;
    if (args.durationMs !== undefined) patch.durationMs = Math.max(0, args.durationMs);
    if (args.startTime !== undefined) patch.startTime = args.startTime;
    if (args.endTime !== undefined) patch.endTime = args.endTime;
    if (args.isFuzzyDuration !== undefined) patch.isFuzzyDuration = args.isFuzzyDuration;
    if (args.isCompleted !== undefined) patch.isCompleted = args.isCompleted;
    if (args.linkedProjectId !== undefined) patch.linkedProjectId = args.linkedProjectId;
    if (args.linkedGoalId !== undefined) patch.linkedGoalId = args.linkedGoalId;
    if (args.linkStatus !== undefined) patch.linkStatus = args.linkStatus;

    await ctx.db.patch(args.id, patch);
    return { success: true };
  },
});

export const softDeleteActivityLog = mutation({
  args: { id: v.id("activityLogs") },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return { success: false };
    await ctx.db.patch(args.id, { isDeleted: true });
    return { success: true };
  },
});

export const restoreActivityLog = mutation({
  args: { id: v.id("activityLogs") },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return { success: false };
    await ctx.db.patch(args.id, { isDeleted: false });
    return { success: true };
  },
});

export const reconcileOvertimeBridge = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    todoId: v.id("todos"),
    nowMs: v.optional(v.number()),
    breakDurationMs: v.optional(v.number()),
    breakTitle: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const todo = await ctx.db.get(args.todoId);
    if (!todo) return { success: false, netOvertimeMs: 0 };

    const now = args.nowMs ?? Date.now();
    const anchor = todo.autoCompletedAt ?? todo.completedAt ?? now;
    const rawElapsed = Math.max(0, now - anchor);
    const breakMs = Math.max(0, Math.min(rawElapsed, args.breakDurationMs ?? 0));
    const netOvertimeMs = Math.max(0, rawElapsed - breakMs);
    const prevActual = todo.actualDurationMs ?? todo.timerDuration ?? 0;

    await ctx.db.patch(todo._id, {
      completedAt: now,
      actualDurationMs: prevActual + netOvertimeMs,
      autoCompletedAt: undefined,
    });

    if (netOvertimeMs > 0) {
      await ctx.db.insert("activityLogs", {
        userId: args.userId,
        dayKey: args.dayKey,
        title: `${todo.text} (overtime)`,
        bucket: "planned_focus",
        actor: "spongy",
        startTime: anchor,
        endTime: now - breakMs,
        durationMs: netOvertimeMs,
        isFuzzyDuration: false,
        source: "timer",
        linkedTodoId: todo._id,
        linkStatus: "explicit",
        autoCompletedAt: anchor,
        reconciledFromDriftMs: netOvertimeMs,
      });
    }

    if (breakMs > 0) {
      await ctx.db.insert("activityLogs", {
        userId: args.userId,
        dayKey: args.dayKey,
        title: args.breakTitle || "Break during overtime",
        bucket: "rest",
        actor: "spongy",
        durationMs: breakMs,
        isFuzzyDuration: true,
        source: "voice",
        linkStatus: "none",
      });
    }

    return { success: true, netOvertimeMs, breakMs };
  },
});

/**
 * Confirms an auto-completed task as truly done. Keeps the task completed but
 * clears `autoCompletedAt` so it leaves the Flexible Catch-Up queue.
 */
export const confirmAutoCompleted = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    todoId: v.id("todos"),
    nowMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const todo = await ctx.db.get(args.todoId);
    if (!todo) return { success: false };
    const now = args.nowMs ?? Date.now();
    await ctx.db.patch(todo._id, {
      status: "done",
      isCompleted: true,
      completedAt: todo.completedAt ?? now,
      autoCompletedAt: undefined,
    });
    return { success: true };
  },
});

export const carveOutEnvelope = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    envelopeLogId: v.id("activityLogs"),
    title: v.string(),
    bucket: bucketValidator,
    durationMs: v.number(),
    startTime: v.optional(v.number()),
    endTime: v.optional(v.number()),
    isFuzzyDuration: v.boolean(),
  },
  handler: async (ctx, args) => {
    const parent = await ctx.db.get(args.envelopeLogId);
    if (!parent || parent.isDeleted) return { success: false };

    const deduct = Math.min(parent.durationMs, Math.max(0, args.durationMs));
    let remainingParentMs = Math.max(0, parent.durationMs - deduct);

    const canExactSplit =
      !args.isFuzzyDuration &&
      !parent.isFuzzyDuration &&
      typeof args.startTime === "number" &&
      typeof args.endTime === "number" &&
      typeof parent.startTime === "number" &&
      typeof parent.endTime === "number" &&
      args.endTime > args.startTime &&
      parent.endTime > parent.startTime;

    if (canExactSplit && args.startTime! > parent.startTime! && args.endTime! < parent.endTime!) {
      const leftMs = Math.max(60000, args.startTime! - parent.startTime!);
      const rightMs = Math.max(60000, parent.endTime! - args.endTime!);
      remainingParentMs = leftMs + rightMs;
      await ctx.db.patch(parent._id, {
        endTime: args.startTime!,
        durationMs: leftMs,
      });
      await ctx.db.insert("activityLogs", {
        userId: parent.userId,
        dayKey: parent.dayKey,
        title: parent.title,
        bucket: parent.bucket,
        actor: parent.actor ?? "spongy",
        startTime: args.endTime!,
        endTime: parent.endTime!,
        durationMs: rightMs,
        isFuzzyDuration: false,
        source: parent.source,
        linkedTodoId: parent.linkedTodoId,
        linkedProjectId: parent.linkedProjectId,
        linkedCategoryId: parent.linkedCategoryId,
        linkedSubCategoryId: parent.linkedSubCategoryId,
        linkedGoalId: parent.linkedGoalId,
        linkStatus: parent.linkStatus,
        undoBatchId: parent.undoBatchId,
        isDeleted: false,
      });
    } else if (canExactSplit && args.startTime! <= parent.startTime! && args.endTime! < parent.endTime!) {
      remainingParentMs = Math.max(60000, parent.endTime! - args.endTime!);
      await ctx.db.patch(parent._id, {
        startTime: args.endTime!,
        durationMs: remainingParentMs,
      });
    } else if (canExactSplit && args.startTime! > parent.startTime! && args.endTime! >= parent.endTime!) {
      remainingParentMs = Math.max(60000, args.startTime! - parent.startTime!);
      await ctx.db.patch(parent._id, {
        endTime: args.startTime!,
        durationMs: remainingParentMs,
      });
    } else {
      await ctx.db.patch(parent._id, {
        durationMs: remainingParentMs,
      });
    }

    const carveId = await ctx.db.insert("activityLogs", {
      userId: args.userId,
      dayKey: parent.dayKey,
      title: args.title,
      bucket: args.bucket,
      actor: "spongy",
      startTime: args.startTime,
      endTime: args.endTime,
      durationMs: deduct,
      isFuzzyDuration: args.isFuzzyDuration,
      parentEnvelopeId: parent._id,
      source: "voice",
      linkStatus: "none",
    });

    return { success: true, carveId, remainingParentMs };
  },
});

export const rescueYesterday = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    yesterdayDayKey: v.string(),
    title: v.string(),
    durationMs: v.number(),
    todoId: v.optional(v.id("todos")),
  },
  handler: async (ctx, args) => {
    const session = await getOrCreateSession(ctx, args.userId, args.yesterdayDayKey);
    await ctx.db.patch(session._id, {
      healedYesterday: true,
      avoidanceFlagged: false,
    });

    if (args.todoId) {
      const todo = await ctx.db.get(args.todoId);
      if (todo) {
        await ctx.db.patch(todo._id, {
          status: "done",
          completedAt: Date.now(),
          originDayKey: args.yesterdayDayKey,
          timerStartTime: undefined,
        });
      }
    }

    const logId = await ctx.db.insert("activityLogs", {
      userId: args.userId,
      dayKey: args.yesterdayDayKey,
      title: args.title,
      bucket: "planned_focus",
      actor: "streak",
      durationMs: Math.max(0, args.durationMs),
      isFuzzyDuration: true,
      source: "voice",
      linkedTodoId: args.todoId,
      linkStatus: args.todoId ? "explicit" : "none",
    });

    return { success: true, logId };
  },
});

export const resolveOverlapChoice = mutation({
  args: {
    messageId: v.optional(v.id("spongyMessages")),
    newLogId: v.id("activityLogs"),
    existingLogId: v.id("activityLogs"),
    mode: v.union(v.literal("trim"), v.literal("keep_both")),
  },
  handler: async (ctx, args) => {
    const newLog = await ctx.db.get(args.newLogId);
    const existingLog = await ctx.db.get(args.existingLogId);
    if (!newLog || !existingLog) return { success: false };

    if (args.mode === "trim") {
      if (
        typeof existingLog.startTime === "number" &&
        typeof newLog.startTime === "number" &&
        newLog.startTime > existingLog.startTime
      ) {
        const nextDur = Math.max(0, newLog.startTime - existingLog.startTime);
        await ctx.db.patch(existingLog._id, {
          endTime: newLog.startTime,
          durationMs: nextDur,
        });
      }
    } else {
      const groupId = existingLog.parallelLaneGroupId || `lane_${existingLog._id}`;
      await ctx.db.patch(existingLog._id, { parallelLaneGroupId: groupId });
      await ctx.db.patch(newLog._id, { parallelLaneGroupId: groupId });
    }

    if (args.messageId) {
      const msg = await ctx.db.get(args.messageId);
      if (msg?.overlapChoice) {
        await ctx.db.patch(msg._id, {
          overlapChoice: { ...msg.overlapChoice, resolvedMode: args.mode },
        });
      }
    }

    return { success: true };
  },
});

export const confirmSuggestedLink = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    activityLogIds: v.array(v.id("activityLogs")),
    entityKind: entityKindValidator,
    existingEntityId: v.optional(v.string()),
    createEntityName: v.optional(v.string()),
    messageId: v.optional(v.id("spongyMessages")),
    suggestionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let targetId = args.existingEntityId;

    if (!targetId && args.createEntityName) {
      if (args.entityKind === "project") {
        targetId = await ctx.db.insert("projects", {
          userId: args.userId,
          name: args.createEntityName,
          color: "#dbd4fd",
          icon: "folder-outline",
          status: "active",
        });
      } else if (args.entityKind === "category") {
        targetId = await ctx.db.insert("projectCategories", {
          userId: args.userId,
          name: args.createEntityName,
          color: "#defef9",
          icon: "layers-outline",
        });
      } else if (args.entityKind === "goal") {
        const year = new Date().getFullYear();
        targetId = await ctx.db.insert("yearlyGoals", {
          userId: args.userId,
          year,
          text: args.createEntityName,
          color: "#e5f19d",
          isCompleted: false,
          createdAt: Date.now(),
        });
      }
    }

    if (!targetId) return { success: false };

    for (const logId of args.activityLogIds) {
      const log = await ctx.db.get(logId);
      if (!log) continue;
      if (args.entityKind === "project") {
        await ctx.db.patch(logId, {
          linkedProjectId: targetId as Id<"projects">,
          linkStatus: "confirmed",
        });
      } else if (args.entityKind === "category") {
        await ctx.db.patch(logId, {
          linkedCategoryId: targetId as Id<"projectCategories">,
          linkStatus: "confirmed",
        });
      } else if (args.entityKind === "subcategory") {
        await ctx.db.patch(logId, {
          linkedSubCategoryId: targetId as Id<"projectSubCategories">,
          linkStatus: "confirmed",
        });
      } else if (args.entityKind === "goal") {
        await ctx.db.patch(logId, {
          linkedGoalId: targetId as Id<"yearlyGoals">,
          linkStatus: "confirmed",
        });
      }
    }

    if (args.messageId && args.suggestionId) {
      const msg = await ctx.db.get(args.messageId);
      if (msg?.suggestedLinks) {
        const updated = msg.suggestedLinks.map((s) =>
          s.id === args.suggestionId ? { ...s, resolved: true, entityId: targetId } : s
        );
        await ctx.db.patch(msg._id, { suggestedLinks: updated });
      }
    }

    return { success: true, targetId };
  },
});

export const activateActivityLog = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    logId: v.id("activityLogs"),
    dayKey: v.optional(v.string()),
    nowMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const res = await activateActivityLogHelper(ctx, {
      userId: args.userId,
      logId: args.logId,
      dayKey: args.dayKey,
      nowMs: args.nowMs ?? Date.now(),
    });
    if (!res) return { success: false };
    return { success: true, ...res };
  },
});

export const undoReceiptItem = mutation({
  args: {
    messageId: v.id("spongyMessages"),
    receiptItemId: v.string(),
  },
  handler: async (ctx, args) => {
    const res = await undoReceiptItemHelper(ctx, args.messageId, args.receiptItemId);
    return { success: res.success };
  },
});

export const undoReceiptItemInternal = internalMutation({
  args: {
    messageId: v.id("spongyMessages"),
    receiptItemId: v.string(),
  },
  handler: async (ctx, args) => {
    return await undoReceiptItemHelper(ctx, args.messageId, args.receiptItemId);
  },
});

export const upsertMemory = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    kind: memoryKindValidator,
    key: v.string(),
    value: v.string(),
    source: v.union(
      v.literal("intro"),
      v.literal("conversation"),
      v.literal("inferred")
    ),
    isUserConfirmed: v.boolean(),
    localId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("spongyMemories")
      .withIndex("by_user_key", (q) =>
        q.eq("userId", args.userId).eq("key", args.key)
      )
      .first();

    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        kind: args.kind,
        value: args.value,
        source: args.source,
        isUserConfirmed: args.isUserConfirmed,
        updatedAt: now,
      });
      return existing._id;
    }

    return await insertWithLocalId(ctx, "spongyMemories", args.localId, {
      userId: args.userId,
      kind: args.kind,
      key: args.key,
      value: args.value,
      source: args.source,
      isUserConfirmed: args.isUserConfirmed,
      updatedAt: now,
    });
  },
});

export const deleteMemory = mutation({
  args: { id: v.id("spongyMemories") },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return { success: false };
    await ctx.db.delete(args.id);
    return { success: true };
  },
});

export const completeIntro = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    wakeBaseline: v.string(),
    sleepCutoff: v.string(),
    restDay: v.string(),
    topPriority: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const entries: Array<{
      kind: "wake_baseline" | "sleep_cutoff" | "rest_day" | "priority" | "preference";
      key: string;
      value: string;
    }> = [
      { kind: "wake_baseline", key: "wake_baseline", value: args.wakeBaseline },
      { kind: "sleep_cutoff", key: "sleep_cutoff", value: args.sleepCutoff },
      { kind: "rest_day", key: "rest_day", value: args.restDay },
      { kind: "preference", key: "intro_completed", value: "true" },
    ];
    if (args.topPriority?.trim()) {
      entries.push({
        kind: "priority",
        key: "top_priority",
        value: args.topPriority.trim(),
      });
    }

    for (const e of entries) {
      const existing = await ctx.db
        .query("spongyMemories")
        .withIndex("by_user_key", (q) =>
          q.eq("userId", args.userId).eq("key", e.key)
        )
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, {
          value: e.value,
          source: "intro",
          isUserConfirmed: true,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("spongyMemories", {
          userId: args.userId,
          kind: e.kind,
          key: e.key,
          value: e.value,
          source: "intro",
          isUserConfirmed: true,
          updatedAt: now,
        });
      }
    }

    return { success: true };
  },
});

export const upsertWidget = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    widgetType: v.string(),
    title: v.string(),
    scope: v.union(v.literal("day"), v.literal("pinned")),
    dayKey: v.optional(v.string()),
    pinToNormal: v.optional(v.boolean()),
    order: v.optional(v.number()),
    configJson: v.string(),
    localId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("spongyWidgets")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(100);
    const nextOrder =
      args.order ??
      (existing.length > 0 ? Math.max(...existing.map((w) => w.order)) + 1 : 0);

    return await insertWithLocalId(ctx, "spongyWidgets", args.localId, {
      userId: args.userId,
      widgetType: args.widgetType,
      title: args.title,
      scope: args.scope,
      dayKey: args.dayKey,
      pinToNormal: args.pinToNormal ?? false,
      order: nextOrder,
      configJson: args.configJson,
      isHidden: false,
    });
  },
});

export const updateWidget = mutation({
  args: {
    id: v.id("spongyWidgets"),
    title: v.optional(v.string()),
    pinToNormal: v.optional(v.boolean()),
    scope: v.optional(v.union(v.literal("day"), v.literal("pinned"))),
    configJson: v.optional(v.string()),
    isHidden: v.optional(v.boolean()),
    order: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return { success: false };
    const patch: Partial<Doc<"spongyWidgets">> = {};
    if (args.title !== undefined) patch.title = args.title;
    if (args.pinToNormal !== undefined) patch.pinToNormal = args.pinToNormal;
    if (args.scope !== undefined) patch.scope = args.scope;
    if (args.configJson !== undefined) patch.configJson = args.configJson;
    if (args.isHidden !== undefined) patch.isHidden = args.isHidden;
    if (args.order !== undefined) patch.order = args.order;
    await ctx.db.patch(args.id, patch);
    return { success: true };
  },
});

export const reorderWidgets = mutation({
  args: { orderedIds: v.array(v.id("spongyWidgets")) },
  handler: async (ctx, args) => {
    for (let i = 0; i < args.orderedIds.length; i++) {
      await ctx.db.patch(args.orderedIds[i], { order: i });
    }
    return { success: true };
  },
});

export const deleteWidget = mutation({
  args: { id: v.id("spongyWidgets") },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return { success: false };
    await ctx.db.delete(args.id);
    return { success: true };
  },
});

export const updateMessageTranscript = mutation({
  args: {
    id: v.id("spongyMessages"),
    transcript: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return { success: false };
    await ctx.db.patch(args.id, {
      transcript: args.transcript,
      text: args.transcript,
    });
    return { success: true };
  },
});

export const createMessage = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    role: v.union(v.literal("user"), v.literal("spongy")),
    text: v.string(),
    audioStorageId: v.optional(v.id("_storage")),
    transcript: v.optional(v.string()),
    recordedAt: v.number(),
    syncStatus: v.union(
      v.literal("queued_offline"),
      v.literal("processing"),
      v.literal("applied"),
      v.literal("failed")
    ),
    localId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await insertWithLocalId(ctx, "spongyMessages", args.localId, {
      userId: args.userId,
      dayKey: args.dayKey,
      role: args.role,
      text: args.text,
      audioStorageId: args.audioStorageId,
      transcript: args.transcript,
      recordedAt: args.recordedAt,
      syncStatus: args.syncStatus,
    });
  },
});

export const applyOrchestrationPlan = internalMutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    recordedAt: v.number(),
    localId: v.optional(v.string()),
    audioStorageId: v.optional(v.id("_storage")),
    transcript: v.string(),
    reply: v.string(),
    timeZoneOffsetMins: v.optional(v.number()),
    actions: v.array(
      v.object({
        type: v.string(),
        title: v.optional(v.string()),
        description: v.optional(v.string()),
        bucket: v.optional(v.string()),
        durationMs: v.optional(v.number()),
        startTime: v.optional(v.number()),
        endTime: v.optional(v.number()),
        isFuzzyDuration: v.optional(v.boolean()),
        parallel: v.optional(v.boolean()),
        carveOutFromLogId: v.optional(v.string()),
        logId: v.optional(v.string()),
        todoId: v.optional(v.string()),
        markTodoDone: v.optional(v.boolean()),
        priority: v.optional(v.string()),
        dueDate: v.optional(v.number()),
        scheduledDate: v.optional(v.number()),
        status: v.optional(v.string()),
        timerDirection: v.optional(v.string()),
        startImmediately: v.optional(v.boolean()),
        repeatPeriod: v.optional(v.string()),
        repeatCount: v.optional(v.number()),
        hashtags: v.optional(v.array(v.string())),
        linkedProjectId: v.optional(v.string()),
        linkedCategoryId: v.optional(v.string()),
        linkedSubCategoryId: v.optional(v.string()),
        linkedGoalId: v.optional(v.string()),
        linkStatus: v.optional(v.string()),
        dayMode: v.optional(v.string()),
        gapResolution: v.optional(v.string()),
        breakDurationMs: v.optional(v.number()),
        memoryId: v.optional(v.string()),
        memoryKind: v.optional(v.string()),
        memoryKey: v.optional(v.string()),
        memoryValue: v.optional(v.string()),
        widgetId: v.optional(v.string()),
        widgetType: v.optional(v.string()),
        widgetScope: v.optional(v.string()),
        pinToNormal: v.optional(v.boolean()),
        isHidden: v.optional(v.boolean()),
        widgetConfigJson: v.optional(v.string()),
        yesterdayDayKey: v.optional(v.string()),
        subtaskTitle: v.optional(v.string()),
        checklistText: v.optional(v.string()),
        goalId: v.optional(v.string()),
        goalYear: v.optional(v.number()),
        goalMonth: v.optional(v.number()),
        goalDay: v.optional(v.number()),
        milestoneId: v.optional(v.string()),
        milestoneText: v.optional(v.string()),
        milestones: v.optional(v.array(v.string())),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
        route: v.optional(v.string()),
        homeMode: v.optional(v.string()),
        refId: v.optional(v.string()),
        targetDayKey: v.optional(v.string()),
        itemType: v.optional(v.string()),
        eventType: v.optional(v.string()),
        location: v.optional(v.string()),
        meetingLink: v.optional(v.string()),
        clearFields: v.optional(v.array(v.string())),
        noteId: v.optional(v.string()),
        appendText: v.optional(v.string()),
        checklistItemId: v.optional(v.string()),
        listItemId: v.optional(v.string()),
        listScope: v.optional(v.string()),
        listType: v.optional(v.string()),
        isExpanded: v.optional(v.boolean()),
        isCompleted: v.optional(v.boolean()),
        resourceId: v.optional(v.string()),
        resourceType: v.optional(v.string()),
        url: v.optional(v.string()),
        achievementId: v.optional(v.string()),
        newText: v.optional(v.string()),
        remove: v.optional(v.boolean()),
        permanent: v.optional(v.boolean()),
        orderedIds: v.optional(v.array(v.string())),
        scope: v.optional(v.string()),
        messageId: v.optional(v.string()),
        receiptItemId: v.optional(v.string()),
        suggestionId: v.optional(v.string()),
        newLogId: v.optional(v.string()),
        existingLogId: v.optional(v.string()),
        overlapMode: v.optional(v.string()),
        entityKind: v.optional(v.string()),
        entityName: v.optional(v.string()),
        linkedTodoIds: v.optional(v.array(v.string())),
        darkMode: v.optional(v.boolean()),
        language: v.optional(v.string()),
        notificationsEnabled: v.optional(v.boolean()),
        notificationSound: v.optional(v.string()),
        dayStartMinutes: v.optional(v.number()),
        dayLengthMinutes: v.optional(v.number()),
        showPrayerTimes: v.optional(v.boolean()),
        companionEnabled: v.optional(v.boolean()),
        userName: v.optional(v.string()),
        userEmail: v.optional(v.string()),
        signOut: v.optional(v.boolean()),
        highlightId: v.optional(v.string()),
        categoryName: v.optional(v.string()),
      })
    ),
    precomputedReceipts: v.optional(
      v.array(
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
        })
      )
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
  },
  handler: async (ctx, args) => {
    // Idempotency guard
    if (args.localId) {
      const existingMsg = await ctx.db
        .query("spongyMessages")
        .withIndex("by_local_id", (q) => q.eq("localId", args.localId))
        .first();
      if (existingMsg) {
        return {
          messageId: existingMsg._id,
          receiptItems: existingMsg.receiptItems || [],
          suggestedLinks: existingMsg.suggestedLinks || [],
          overlapChoice: existingMsg.overlapChoice,
          clientEffects: [],
        };
      }
    }

    const undoBatchId = `batch_${args.recordedAt}_${Math.random().toString(36).slice(2, 7)}`;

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

    const receiptItems: SpongyReceiptEntry[] = [];
    const clientEffects: SpongyClientEffect[] = [];

    let overlapChoice:
      | { newLogId: string; existingLogId: string; resolvedMode?: "trim" | "keep_both" }
      | undefined;

    const validBuckets = new Set(["planned_focus", "reactive_work", "rest", "drift"]);
    const session = await getOrCreateSession(ctx, args.userId, args.dayKey);
    const isArTranscript = /[\u0600-\u06FF]/.test(args.transcript);
    const refMap = new Map<string, string>();
    const lastIds: {
      categoryId?: string;
      subCategoryId?: string;
      projectId?: string;
      goalId?: string;
      todoId?: string;
      noteId?: string;
      logId?: string;
    } = {};
    const resolveRef = (val?: string): string | undefined => {
      if (!val) return undefined;
      if (val.startsWith("$")) return refMap.get(val) ?? undefined;
      return val;
    };
    const recordRef = (
      kind: keyof typeof lastIds,
      id: string,
      refId?: string
    ) => {
      lastIds[kind] = id;
      if (refId) refMap.set(refId, id);
    };
    let idx = 0;

    for (const act of args.actions) {
      idx++;
      const rId = `r_${idx}_${undoBatchId}`;
      const receiptCountBefore = receiptItems.length;
      let failureReason: string | null = null;
      const effTodoId = resolveRef(act.todoId);
      const effLogId = resolveRef(act.logId);
      const effNoteId = resolveRef(act.noteId);
      const effGoalId = resolveRef(act.goalId);
      const effProjectId = resolveRef(act.linkedProjectId);
      const effCategoryId = resolveRef(act.linkedCategoryId);
      const effSubCategoryId = resolveRef(act.linkedSubCategoryId);
      const effLinkedGoalId = resolveRef(act.linkedGoalId);
      const effCarveOutId = resolveRef(act.carveOutFromLogId);
      const effMemoryId = resolveRef(act.memoryId);
      const effWidgetId = resolveRef(act.widgetId);
      const effAchievementId = resolveRef(act.achievementId);
      const effChecklistItemId = resolveRef(act.checklistItemId);
      const effListItemId = resolveRef(act.listItemId);
      const effResourceId = resolveRef(act.resourceId);
      try {
        if (act.type === "start_day") {
          await ctx.db.patch(session._id, {
            startedAt: args.recordedAt,
            startSource: "explicit",
            morningGapStatus: "resolved",
          });
          receiptItems.push({
            id: rId,
            kind: "day_session",
            summary: "Started today's awake window",
            targetId: session._id,
            undone: false,
            canUndo: false,
          });
        } else if (act.type === "close_day") {
          await ctx.db.patch(session._id, { closedAt: args.recordedAt });
          receiptItems.push({
            id: rId,
            kind: "day_session",
            summary: "Wrapped up today",
            targetId: session._id,
            undone: false,
            canUndo: false,
          });
        } else if (act.type === "resolve_morning_gap" && act.gapResolution) {
          const resKind =
            act.gapResolution === "errands" || act.gapResolution === "wasted"
              ? act.gapResolution
              : "slept_in";
          await ctx.db.patch(session._id, { morningGapStatus: "resolved" });
          if (
            (resKind === "errands" || resKind === "wasted") &&
            session.morningGapFromMs &&
            session.morningGapToMs &&
            session.morningGapToMs > session.morningGapFromMs
          ) {
            const gapLogId = await ctx.db.insert("activityLogs", {
              userId: args.userId,
              dayKey: args.dayKey,
              title:
                act.title ||
                (resKind === "errands"
                  ? "Offline errands / morning work"
                  : "Morning lost / drift time"),
              bucket: resKind === "errands" ? "reactive_work" : "drift",
              actor: "spongy",
              startTime: session.morningGapFromMs,
              endTime: session.morningGapToMs,
              durationMs: session.morningGapToMs - session.morningGapFromMs,
              isFuzzyDuration: false,
              source: args.audioStorageId ? "voice" : "chat",
              linkStatus: "none",
              undoBatchId,
              isDeleted: false,
            });
            receiptItems.push({
              id: rId,
              kind: "activity_log",
              summary: `Resolved morning gap (${resKind})`,
              targetId: gapLogId,
              undone: false,
              canUndo: true,
            });
          } else {
            receiptItems.push({
              id: rId,
              kind: "day_session",
              summary: "Resolved morning gap (slept in)",
              targetId: session._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "set_day_mode" && act.dayMode) {
          const mode =
            act.dayMode === "low_energy" ||
            act.dayMode === "day_off_planned" ||
            act.dayMode === "day_off_unplanned"
              ? act.dayMode
              : "normal";
          const modeRes = await applyDayModeWithGuardrails(
            ctx,
            args.userId,
            args.dayKey,
            mode
          );
          receiptItems.push({
            id: rId,
            kind: "day_mode",
            summary: modeRes.avoidanceTriggered
              ? `Day off flagged (allowance reached — low-energy pivot recommended)`
              : `Switched day mode to ${modeRes.mode.replace(/_/g, " ")}`,
            targetId: modeRes.sessionId,
            undone: false,
            canUndo: false,
          });
        } else if (act.type === "log_activity") {
          const targetDayKey = act.targetDayKey || args.dayKey;
          const targetSession =
            targetDayKey === args.dayKey
              ? session
              : await getOrCreateSession(ctx, args.userId, targetDayKey);
          const bucket = (
            act.bucket && validBuckets.has(act.bucket) ? act.bucket : "planned_focus"
          ) as "planned_focus" | "reactive_work" | "rest" | "drift";
          const durationMs = Math.max(60000, act.durationMs ?? 30 * 60000);
          const isFuzzy = act.isFuzzyDuration ?? !(act.startTime && act.endTime);

          if (!targetSession.startedAt) {
            const wakeMins = targetSession.wakeBaselineMins ?? 8 * 60;
            const nowMins = computeLocalMinutesFromTimestamp(
              act.startTime ?? args.recordedAt,
              args.timeZoneOffsetMins
            );
            const shouldCheckGap = nowMins - wakeMins > 60;
            const gapFromMs =
              dayKeyStartUtcMs(targetDayKey, args.timeZoneOffsetMins) +
              wakeMins * 60000;
            await ctx.db.patch(targetSession._id, {
              startedAt: act.startTime ?? args.recordedAt,
              startSource: "implicit",
              morningGapStatus: shouldCheckGap ? "pending" : "none",
              morningGapFromMs: shouldCheckGap ? gapFromMs : undefined,
              morningGapToMs: shouldCheckGap
                ? act.startTime ?? args.recordedAt
                : undefined,
            });
          }

          const normCarveId = effCarveOutId
            ? ctx.db.normalizeId("activityLogs", effCarveOutId)
            : null;
          if (normCarveId) {
            const parent = await ctx.db.get(normCarveId);
            if (parent && !parent.isDeleted) {
              const canExactSplit =
                !isFuzzy &&
                !parent.isFuzzyDuration &&
                typeof act.startTime === "number" &&
                typeof act.endTime === "number" &&
                typeof parent.startTime === "number" &&
                typeof parent.endTime === "number" &&
                act.endTime > act.startTime &&
                parent.endTime > parent.startTime;

              if (canExactSplit && act.startTime! > parent.startTime! && act.endTime! < parent.endTime!) {
                await ctx.db.patch(parent._id, {
                  endTime: act.startTime!,
                  durationMs: Math.max(60000, act.startTime! - parent.startTime!),
                });
                await ctx.db.insert("activityLogs", {
                  userId: parent.userId,
                  dayKey: parent.dayKey,
                  title: parent.title,
                  bucket: parent.bucket,
                  actor: parent.actor ?? "spongy",
                  startTime: act.endTime!,
                  endTime: parent.endTime!,
                  durationMs: Math.max(60000, parent.endTime! - act.endTime!),
                  isFuzzyDuration: false,
                  source: parent.source,
                  linkedTodoId: parent.linkedTodoId,
                  linkedProjectId: parent.linkedProjectId,
                  linkedCategoryId: parent.linkedCategoryId,
                  linkedSubCategoryId: parent.linkedSubCategoryId,
                  linkedGoalId: parent.linkedGoalId,
                  linkStatus: parent.linkStatus,
                  undoBatchId,
                  isDeleted: false,
                });
              } else if (canExactSplit && act.startTime! <= parent.startTime! && act.endTime! < parent.endTime!) {
                await ctx.db.patch(parent._id, {
                  startTime: act.endTime!,
                  durationMs: Math.max(60000, parent.endTime! - act.endTime!),
                });
              } else if (canExactSplit && act.startTime! > parent.startTime! && act.endTime! >= parent.endTime!) {
                await ctx.db.patch(parent._id, {
                  endTime: act.startTime!,
                  durationMs: Math.max(60000, act.startTime! - parent.startTime!),
                });
              } else {
                await ctx.db.patch(parent._id, {
                  durationMs: Math.max(0, parent.durationMs - durationMs),
                });
              }
            }
          }

          let existingOverlapId: string | undefined;
          if (!isFuzzy && !act.parallel && !normCarveId && act.startTime && act.endTime) {
            const existingLogs = await ctx.db
              .query("activityLogs")
              .withIndex("by_user_dayKey", (q) =>
                q.eq("userId", args.userId).eq("dayKey", targetDayKey)
              )
              .take(80);
            for (const el of existingLogs) {
              if (!el.isDeleted && !el.isFuzzyDuration && el.startTime && el.endTime) {
                if (act.startTime < el.endTime && act.endTime > el.startTime) {
                  existingOverlapId = el._id;
                  break;
                }
              }
            }
          }

          const linkedTodoDocId = effTodoId
            ? ctx.db.normalizeId("todos", effTodoId) ?? undefined
            : undefined;
          const linkedProjDocId = effProjectId
            ? ctx.db.normalizeId("projects", effProjectId) ?? undefined
            : undefined;
          const linkedCatDocId = effCategoryId
            ? ctx.db.normalizeId("projectCategories", effCategoryId) ?? undefined
            : undefined;
          const linkedSubCatDocId = effSubCategoryId
            ? ctx.db.normalizeId("projectSubCategories", effSubCategoryId) ?? undefined
            : undefined;
          const linkedGoalDocId = effLinkedGoalId
            ? ctx.db.normalizeId("yearlyGoals", effLinkedGoalId) ?? undefined
            : undefined;

          const logId = await ctx.db.insert("activityLogs", {
            userId: args.userId,
            dayKey: targetDayKey,
            title: act.title || "Logged activity",
            bucket,
            actor: "spongy",
            startTime: act.startTime,
            endTime: act.endTime,
            durationMs,
            isFuzzyDuration: isFuzzy,
            parallelLaneGroupId: act.parallel ? `lane_${undoBatchId}` : undefined,
            parentEnvelopeId: normCarveId ?? undefined,
            source: args.audioStorageId ? "voice" : "chat",
            linkedTodoId: linkedTodoDocId,
            linkedProjectId: linkedProjDocId,
            linkedCategoryId: linkedCatDocId,
            linkedSubCategoryId: linkedSubCatDocId,
            linkedGoalId: linkedGoalDocId,
            linkStatus:
              act.linkStatus === "explicit" || act.linkStatus === "suggested"
                ? act.linkStatus
                : linkedProjDocId || linkedCatDocId || linkedGoalDocId
                ? "explicit"
                : "none",
            undoBatchId,
            isDeleted: false,
          });
          recordRef("logId", logId, act.refId);

          if (linkedTodoDocId && act.markTodoDone) {
            const todo = await ctx.db.get(linkedTodoDocId);
            if (todo) {
              await ctx.db.patch(todo._id, {
                status: "done",
                completedAt: act.endTime ?? args.recordedAt,
                actualDurationMs: durationMs,
                originDayKey: targetDayKey,
                timerStartTime: undefined,
                timeLeftAtPause: undefined,
              });
              clientEffects.push({ type: "cancel_timer", taskId: todo._id });
            }
          }

          if (existingOverlapId) {
            overlapChoice = {
              newLogId: logId,
              existingLogId: existingOverlapId,
            };
          }

          const mins = Math.round(durationMs / 60000);
          receiptItems.push({
            id: rId,
            kind: "activity_log",
            summary: `Logged ${mins}m · ${act.title || "activity"} (${bucket.replace(/_/g, " ")})`,
            targetId: logId,
            targetDayKey,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_log") {
          const existingLog = await resolveLogTarget(ctx, args.userId, act.targetDayKey || args.dayKey, {
            logId: effLogId,
            title: act.title,
            preferOngoingNow: true,
            nowMs: args.recordedAt,
          });
          if (existingLog) {
            const patch: Partial<Doc<"activityLogs">> = {};
            if (act.newText !== undefined) patch.title = act.newText;
            else if (act.title !== undefined && effLogId) patch.title = act.title;
            if (act.bucket && validBuckets.has(act.bucket)) {
              patch.bucket = act.bucket as "planned_focus" | "reactive_work" | "rest" | "drift";
            }
            if (typeof act.durationMs === "number") {
              patch.durationMs = Math.max(60000, act.durationMs);
            }
            if (typeof act.startTime === "number") patch.startTime = act.startTime;
            if (typeof act.endTime === "number") patch.endTime = act.endTime;
            if (typeof act.isFuzzyDuration === "boolean") {
              patch.isFuzzyDuration = act.isFuzzyDuration;
            }
            if (act.targetDayKey) patch.dayKey = act.targetDayKey;
            if (effProjectId) {
              const pId = ctx.db.normalizeId("projects", effProjectId);
              if (pId) { patch.linkedProjectId = pId; patch.linkStatus = "confirmed"; }
            }
            if (effCategoryId) {
              const cId = ctx.db.normalizeId("projectCategories", effCategoryId);
              if (cId) { patch.linkedCategoryId = cId; patch.linkStatus = "confirmed"; }
            }
            if (effSubCategoryId) {
              const scId = ctx.db.normalizeId("projectSubCategories", effSubCategoryId);
              if (scId) { patch.linkedSubCategoryId = scId; patch.linkStatus = "confirmed"; }
            }
            if (effLinkedGoalId || effGoalId) {
              const gId = ctx.db.normalizeId("yearlyGoals", (effLinkedGoalId || effGoalId)!);
              if (gId) { patch.linkedGoalId = gId; patch.linkStatus = "confirmed"; }
            }
            if (effTodoId) {
              const tId = ctx.db.normalizeId("todos", effTodoId);
              if (tId) patch.linkedTodoId = tId;
            }
            if (
              act.linkStatus === "none" ||
              act.linkStatus === "suggested" ||
              act.linkStatus === "confirmed" ||
              act.linkStatus === "explicit"
            ) {
              patch.linkStatus = act.linkStatus;
            }
            if (Array.isArray(act.clearFields)) {
              for (const f of act.clearFields) {
                if (f === "linkedProjectId") patch.linkedProjectId = undefined;
                else if (f === "linkedCategoryId") patch.linkedCategoryId = undefined;
                else if (f === "linkedSubCategoryId") patch.linkedSubCategoryId = undefined;
                else if (f === "linkedGoalId") patch.linkedGoalId = undefined;
                else if (f === "linkedTodoId") patch.linkedTodoId = undefined;
              }
            }
            await ctx.db.patch(existingLog._id, patch);
            const nextMins = Math.round(
              (patch.durationMs ?? existingLog.durationMs) / 60000
            );
            receiptItems.push({
              id: rId,
              kind: "activity_log_update",
              summary: `Updated ${patch.title || existingLog.title} → ${nextMins}m`,
              targetId: existingLog._id,
              targetDayKey: patch.dayKey || existingLog.dayKey,
              undone: false,
              canUndo: false,
            });
          } else {
            failureReason = isArTranscript
              ? "لم يتم العثور على السجل المطلوب لتعديله."
              : "Could not find the activity log to update.";
          }
        } else if (act.type === "restore_log") {
          const targetLog = await resolveLogTarget(ctx, args.userId, act.targetDayKey || args.dayKey, {
            logId: effLogId,
            title: act.title,
            includeDeleted: true,
          });
          let toRestore = targetLog && targetLog.isDeleted ? targetLog : null;
          if (!toRestore) {
            const recentDeleted = (
              await ctx.db
                .query("activityLogs")
                .withIndex("by_user_dayKey", (q) =>
                  q.eq("userId", args.userId).eq("dayKey", act.targetDayKey || args.dayKey)
                )
                .order("desc")
                .take(40)
            ).find((l) => l.isDeleted);
            toRestore = recentDeleted ?? null;
          }
          if (toRestore) {
            await ctx.db.patch(toRestore._id, { isDeleted: false });
            receiptItems.push({
              id: rId,
              kind: "activity_log",
              summary: `Restored log: ${toRestore.title}`,
              targetId: toRestore._id,
              targetDayKey: toRestore.dayKey,
              undone: false,
              canUndo: true,
            });
          } else {
            failureReason = isArTranscript
              ? "لا يوجد سجل محذوف لاستعادته."
              : "No deleted activity log found to restore.";
          }
        } else if (act.type === "activate_log") {
          const targetLog = await resolveLogTarget(ctx, args.userId, act.targetDayKey || args.dayKey, {
            logId: effLogId ?? effTodoId,
            title: act.title,
            preferOngoingNow: true,
            nowMs: args.recordedAt,
          });
          if (targetLog) {
            const res = await activateActivityLogHelper(ctx, {
              userId: args.userId,
              logId: targetLog._id,
              dayKey: args.dayKey,
              nowMs: args.recordedAt,
              clientEffects,
            });
            if (res) {
              recordRef("todoId", res.todoId, act.refId);
              receiptItems.push({
                id: rId,
                kind: "timer_started",
                summary: `Activated & started: ${res.title}`,
                targetId: res.todoId,
                undone: false,
                canUndo: true,
              });
            }
          } else {
            failureReason = isArTranscript
              ? "لم يتم العثور على السجل لتشغيله."
              : "Could not find an activity log to activate.";
          }
        } else if (act.type === "create_todo" && act.title) {
          const isImmediate = Boolean(act.startImmediately);
          const durationMs = act.durationMs;
          const isChecklist = act.itemType === "checklist";
          const parentSubtaskId =
            act.itemType === "subtask" && effTodoId
              ? ctx.db.normalizeId("todos", effTodoId) ?? undefined
              : undefined;
          const isExplicitlyFlexible =
            Boolean(act.isFuzzyDuration) &&
            !isImmediate &&
            typeof act.dueDate !== "number" &&
            typeof act.startTime !== "number";
          let resolvedDueDate: number | undefined;
          if (typeof act.dueDate === "number") {
            resolvedDueDate = act.dueDate;
          } else if (typeof act.startTime === "number") {
            resolvedDueDate = act.startTime;
          } else if (!isExplicitlyFlexible && !parentSubtaskId) {
            const schedHasClock =
              typeof act.scheduledDate === "number" &&
              computeLocalMinutesFromTimestamp(
                act.scheduledDate,
                args.timeZoneOffsetMins
              ) !== 0;
            resolvedDueDate = schedHasClock ? act.scheduledDate : args.recordedAt;
            if (
              typeof resolvedDueDate === "number" &&
              computeLocalMinutesFromTimestamp(
                resolvedDueDate,
                args.timeZoneOffsetMins
              ) === 0
            ) {
              resolvedDueDate += 60000;
            }
          }
          if (isImmediate && !parentSubtaskId) {
            await pauseOtherRunningTodosHelper(
              ctx,
              args.userId,
              args.recordedAt,
              undefined,
              clientEffects
            );
          }
          const linkedCatId = effCategoryId
            ? ctx.db.normalizeId("projectCategories", effCategoryId) ?? undefined
            : undefined;
          const linkedSubCatId = effSubCategoryId
            ? ctx.db.normalizeId("projectSubCategories", effSubCategoryId) ?? undefined
            : undefined;
          const linkedGoalId = effLinkedGoalId
            ? ctx.db.normalizeId("yearlyGoals", effLinkedGoalId) ?? undefined
            : undefined;
          const timerDir =
            act.timerDirection === "up"
              ? "up"
              : durationMs
              ? "down"
              : isImmediate
              ? "up"
              : undefined;
          const newTodoId = await ctx.db.insert("todos", {
            userId: args.userId,
            text: act.title,
            description: act.description,
            type: isChecklist ? "checklist" : "task",
            parentId: parentSubtaskId,
            status: isImmediate ? "in_progress" : "not_started",
            priority: act.priority,
            date: act.scheduledDate ?? resolvedDueDate ?? args.recordedAt,
            dueDate: resolvedDueDate,
            originDayKey: args.dayKey,
            timerDuration: durationMs,
            timerDirection: timerDir,
            timerStartTime: isImmediate ? args.recordedAt : undefined,
            timerFirstStartTime: isImmediate ? args.recordedAt : undefined,
            projectId: effProjectId,
            categoryId: linkedCatId,
            subCategoryId: linkedSubCatId,
            goalId: linkedGoalId,
            hashtags: act.hashtags,
            location: act.location,
            meetingLink: act.meetingLink,
            repeatPeriod: act.repeatPeriod && act.repeatPeriod !== "none" ? act.repeatPeriod : undefined,
            repeatCount: act.repeatPeriod && act.repeatPeriod !== "none" ? act.repeatCount : undefined,
          });
          recordRef("todoId", newTodoId, act.refId);
          if (act.hashtags?.length) {
            await ctx.runMutation(internal.topics.processTodoHashtags, {
              userId: args.userId,
              todoId: newTodoId,
              hashtags: act.hashtags,
              projectId: effProjectId,
              categoryId: linkedCatId,
              subCategoryId: linkedSubCatId,
              isNew: true,
            });
          }
          if (isImmediate && durationMs && timerDir !== "up") {
            clientEffects.push({
              type: "schedule_timer",
              taskId: newTodoId,
              title: act.title,
              durationMs,
            });
          }
          receiptItems.push({
            id: rId,
            kind: isChecklist
              ? "home_checklist_created"
              : parentSubtaskId
              ? "subtask_created"
              : "todo_created",
            summary: isImmediate
              ? `Created & started task: ${act.title}`
              : isChecklist
              ? `Created checklist: ${act.title}`
              : `Created task: ${act.title}`,
            targetId: newTodoId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_todo") {
          const todo = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            title: act.title,
            allowSubtask: true,
            types: ["task", "checklist", "reminder", "meeting", "appointment", "note"],
          });
          if (todo) {
            const patch: Partial<Doc<"todos">> = {};
            if (act.newText !== undefined) patch.text = act.newText;
            else if (act.title !== undefined && effTodoId) patch.text = act.title;
            if (act.description !== undefined) patch.description = act.description;
            if (act.priority !== undefined) patch.priority = act.priority;
            if (act.location !== undefined) patch.location = act.location;
            if (act.meetingLink !== undefined) patch.meetingLink = act.meetingLink;
            if (typeof act.scheduledDate === "number") patch.date = act.scheduledDate;
            if (typeof act.dueDate === "number") patch.dueDate = act.dueDate;
            if (typeof act.durationMs === "number") patch.timerDuration = act.durationMs;
            if (act.timerDirection === "up" || act.timerDirection === "down") {
              patch.timerDirection = act.timerDirection;
            }
            if (act.hashtags !== undefined) patch.hashtags = act.hashtags;
            if (act.repeatPeriod !== undefined) {
              if (act.repeatPeriod === "" || act.repeatPeriod === "none") {
                patch.repeatPeriod = undefined;
                patch.repeatCount = undefined;
              } else {
                patch.repeatPeriod = act.repeatPeriod;
                if (typeof act.repeatCount === "number") patch.repeatCount = act.repeatCount;
              }
            } else if (typeof act.repeatCount === "number") {
              patch.repeatCount = act.repeatCount;
            }
            if (effProjectId !== undefined) patch.projectId = effProjectId;
            if (effCategoryId) {
              const cid = ctx.db.normalizeId("projectCategories", effCategoryId);
              if (cid) patch.categoryId = cid;
            }
            if (effSubCategoryId) {
              const scid = ctx.db.normalizeId("projectSubCategories", effSubCategoryId);
              if (scid) patch.subCategoryId = scid;
            }
            if (effLinkedGoalId) {
              const gid = ctx.db.normalizeId("yearlyGoals", effLinkedGoalId);
              if (gid) patch.goalId = gid;
            }
            if (Array.isArray(act.clearFields)) {
              for (const f of act.clearFields) {
                if (f === "projectId") patch.projectId = undefined;
                else if (f === "categoryId") patch.categoryId = undefined;
                else if (f === "subCategoryId") patch.subCategoryId = undefined;
                else if (f === "goalId") patch.goalId = undefined;
                else if (f === "dueDate") patch.dueDate = undefined;
                else if (f === "repeatPeriod") { patch.repeatPeriod = undefined; patch.repeatCount = undefined; }
                else if (f === "location") patch.location = undefined;
                else if (f === "meetingLink") patch.meetingLink = undefined;
              }
            }
            if (
              act.status === "not_started" ||
              act.status === "not_done" ||
              act.status === "in_progress" ||
              act.status === "paused" ||
              act.status === "done"
            ) {
              patch.status = act.status;
              if (act.status === "done") {
                if (todo.status === "in_progress" && todo.timerStartTime) {
                  patch.actualDurationMs = Math.max(0, args.recordedAt - todo.timerStartTime);
                }
                patch.completedAt = args.recordedAt;
                patch.timerStartTime = undefined;
                patch.timeLeftAtPause = undefined;
                clientEffects.push({ type: "cancel_timer", taskId: todo._id });
              } else if (act.status === "paused" && todo.status === "in_progress") {
                const elapsed = todo.timerStartTime ? Math.max(0, args.recordedAt - todo.timerStartTime) : 0;
                patch.timeLeftAtPause =
                  todo.timerDirection === "up" || !todo.timerDuration
                    ? elapsed
                    : Math.max(0, todo.timerDuration - elapsed);
                patch.timerStartTime = undefined;
                clientEffects.push({ type: "cancel_timer", taskId: todo._id });
              } else if (act.status === "in_progress") {
                if (!todo.parentId) {
                  await pauseOtherRunningTodosHelper(ctx, args.userId, args.recordedAt, todo._id, clientEffects);
                }
                const dur = patch.timerDuration ?? todo.timerDuration;
                const dir = patch.timerDirection ?? todo.timerDirection ?? (dur ? "down" : "up");
                patch.timerDirection = dir;
                patch.timerStartTime =
                  todo.status === "paused" && typeof todo.timeLeftAtPause === "number"
                    ? dir === "up"
                      ? args.recordedAt - todo.timeLeftAtPause
                      : dur
                      ? args.recordedAt - (dur - todo.timeLeftAtPause)
                      : args.recordedAt
                    : args.recordedAt;
                patch.timeLeftAtPause = undefined;
                if (!todo.timerFirstStartTime) patch.timerFirstStartTime = args.recordedAt;
              } else if (act.status === "not_started") {
                patch.timerStartTime = undefined;
                patch.timeLeftAtPause = undefined;
                clientEffects.push({ type: "cancel_timer", taskId: todo._id });
              }
            }
            await ctx.db.patch(todo._id, patch);

            if (act.hashtags !== undefined) {
              await ctx.runMutation(internal.topics.processTodoHashtags, {
                userId: args.userId,
                todoId: todo._id,
                hashtags: act.hashtags,
                projectId: patch.projectId ?? todo.projectId,
                categoryId: patch.categoryId ?? todo.categoryId,
                subCategoryId: patch.subCategoryId ?? todo.subCategoryId,
                isNew: false,
              });
            }
            if (patch.status === "done" || (patch.status && todo.status === "done")) {
              await ctx.runMutation(internal.topics.updateTopicOnCompletion, {
                userId: args.userId,
                todoId: todo._id,
                hashtags: patch.hashtags ?? todo.hashtags,
                completed: patch.status === "done",
              });
            }

            if (
              (todo.type === "reminder" || todo.type === "meeting" || todo.type === "appointment") &&
              (typeof act.dueDate === "number" || act.repeatPeriod !== undefined)
            ) {
              clientEffects.push({ type: "cancel_reminder", taskId: todo._id });
              const nextDue = patch.dueDate ?? todo.dueDate;
              if (nextDue) {
                clientEffects.push({
                  type: "schedule_reminder",
                  taskId: todo._id,
                  title: patch.text ?? todo.text,
                  dueDate: nextDue,
                  repeatPeriod: patch.repeatPeriod ?? todo.repeatPeriod,
                  repeatCount: patch.repeatCount ?? todo.repeatCount,
                });
              }
            }

            receiptItems.push({
              id: rId,
              kind: "todo_updated",
              summary: `Updated task: ${patch.text || todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: false,
            });
          } else {
            failureReason = isArTranscript
              ? "لم يتم العثور على المهمة المطلوبة."
              : "Could not find the task to update.";
          }
        } else if (act.type === "delete_todo") {
          const todo = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            title: act.title,
            allowSubtask: true,
            types: ["task", "checklist", "reminder", "meeting", "appointment", "note"],
          });
          if (todo) {
            const children = await ctx.db
              .query("todos")
              .withIndex("by_parent", (q) => q.eq("parentId", todo._id))
              .take(100);
            if (todo.type === "checklist") {
              for (const child of children) {
                await ctx.db.patch(child._id, { parentId: undefined });
              }
            } else {
              for (const child of children) {
                await ctx.db.delete(child._id);
              }
            }
            if (todo.audioStorageId) {
              try {
                await ctx.storage.delete(todo.audioStorageId);
              } catch {}
            }
            await ctx.db.delete(todo._id);
            clientEffects.push({ type: "cancel_timer", taskId: todo._id });
            if (todo.type === "reminder" || todo.type === "meeting" || todo.type === "appointment") {
              clientEffects.push({ type: "cancel_reminder", taskId: todo._id });
            }
            receiptItems.push({
              id: rId,
              kind: "todo_deleted",
              summary: `Deleted: ${todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: false,
            });
          } else {
            failureReason = isArTranscript
              ? "لم يتم العثور على العنصر لحذفه."
              : "Could not find the item to delete.";
          }
        } else if (act.type === "start_timer") {
          const normLogFromTodoArg =
            !effLogId && effTodoId ? ctx.db.normalizeId("activityLogs", effTodoId) : null;
          const explicitLogId = effLogId
            ? ctx.db.normalizeId("activityLogs", effLogId)
            : normLogFromTodoArg;
          if (explicitLogId) {
            const res = await activateActivityLogHelper(ctx, {
              userId: args.userId,
              logId: explicitLogId,
              dayKey: args.dayKey,
              nowMs: args.recordedAt,
              clientEffects,
            });
            if (res) {
              recordRef("todoId", res.todoId, act.refId);
              receiptItems.push({
                id: rId,
                kind: "timer_started",
                summary: `Started timer: ${res.title}`,
                targetId: res.todoId,
                undone: false,
                canUndo: true,
              });
            }
          } else {
            const todo = await resolveTodoTarget(ctx, args.userId, {
              todoId: effTodoId,
              title: act.title,
              preferPaused: true,
              allowSubtask: true,
            });
            if (todo) {
              if (!todo.parentId) {
                await pauseOtherRunningTodosHelper(
                  ctx,
                  args.userId,
                  args.recordedAt,
                  todo._id,
                  clientEffects
                );
              }
              const durationMs = act.durationMs ?? todo.timerDuration;
              const direction =
                act.timerDirection === "up"
                  ? "up"
                  : durationMs
                  ? "down"
                  : todo.timerDirection || "up";
              let startTs = args.recordedAt;
              if (todo.status === "paused" && typeof todo.timeLeftAtPause === "number") {
                if (direction === "up") {
                  startTs = args.recordedAt - todo.timeLeftAtPause;
                } else if (durationMs) {
                  startTs = args.recordedAt - (durationMs - todo.timeLeftAtPause);
                }
              }
              await ctx.db.patch(todo._id, {
                status: "in_progress",
                timerDuration: durationMs,
                timerDirection: direction,
                timerStartTime: startTs,
                timeLeftAtPause: undefined,
                ...(!todo.timerFirstStartTime ? { timerFirstStartTime: args.recordedAt } : {}),
              });

              if (todo.parentId) {
                const parent = await ctx.db.get(todo.parentId);
                if (parent && parent.status !== "in_progress") {
                  const pDur = parent.timerDuration;
                  const pDir = parent.timerDirection || (pDur ? "down" : "up");
                  let pStart = args.recordedAt;
                  if (parent.status === "paused" && typeof parent.timeLeftAtPause === "number") {
                    pStart =
                      pDir === "up"
                        ? args.recordedAt - parent.timeLeftAtPause
                        : pDur
                        ? args.recordedAt - (pDur - parent.timeLeftAtPause)
                        : args.recordedAt;
                  }
                  await ctx.db.patch(parent._id, {
                    status: "in_progress",
                    timerDirection: pDir,
                    timerStartTime: pStart,
                    timeLeftAtPause: undefined,
                    ...(!parent.timerFirstStartTime ? { timerFirstStartTime: args.recordedAt } : {}),
                  });
                }
              } else {
                const children = await ctx.db
                  .query("todos")
                  .withIndex("by_parent", (q) => q.eq("parentId", todo._id))
                  .take(50);
                for (const child of children) {
                  if (child.status !== "paused") continue;
                  if (!(child.timerDuration || child.timerDirection === "up")) continue;
                  let cStart = args.recordedAt;
                  if (typeof child.timeLeftAtPause === "number") {
                    cStart =
                      child.timerDirection === "up"
                        ? args.recordedAt - child.timeLeftAtPause
                        : child.timerDuration
                        ? args.recordedAt - (child.timerDuration - child.timeLeftAtPause)
                        : args.recordedAt;
                  }
                  await ctx.db.patch(child._id, {
                    status: "in_progress",
                    timerStartTime: cStart,
                    timeLeftAtPause: undefined,
                  });
                }
              }

              if (direction !== "up" && durationMs) {
                const remaining = Math.max(1000, durationMs - (args.recordedAt - startTs));
                clientEffects.push({
                  type: "schedule_timer",
                  taskId: todo._id,
                  title: todo.text,
                  durationMs: remaining,
                });
              }
              receiptItems.push({
                id: rId,
                kind: "timer_started",
                summary: `Started timer: ${todo.text}`,
                targetId: todo._id,
                undone: false,
                canUndo: true,
              });
            } else {
              const fallbackLog = await resolveLogTarget(ctx, args.userId, args.dayKey, {
                title: act.title,
                preferOngoingNow: true,
                nowMs: args.recordedAt,
              });
              if (fallbackLog) {
                const res = await activateActivityLogHelper(ctx, {
                  userId: args.userId,
                  logId: fallbackLog._id,
                  dayKey: args.dayKey,
                  nowMs: args.recordedAt,
                  clientEffects,
                });
                if (res) {
                  recordRef("todoId", res.todoId, act.refId);
                  receiptItems.push({
                    id: rId,
                    kind: "timer_started",
                    summary: `Activated & started: ${res.title}`,
                    targetId: res.todoId,
                    undone: false,
                    canUndo: true,
                  });
                }
              } else {
                failureReason = isArTranscript
                  ? "لم يتم العثور على مهمة أو سجل لتشغيل المؤقت."
                  : "No matching task or activity log found to start.";
              }
            }
          }
        } else if (act.type === "pause_timer") {
          const todo = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            title: act.title,
            preferRunning: true,
            allowSubtask: true,
          });
          if (todo && todo.status === "in_progress") {
            let pauseVal = todo.timeLeftAtPause ?? todo.timerDuration ?? 0;
            if (typeof todo.timerStartTime === "number") {
              const elapsed = Math.max(0, args.recordedAt - todo.timerStartTime);
              pauseVal =
                todo.timerDirection === "up" || !todo.timerDuration
                  ? elapsed
                  : Math.max(0, todo.timerDuration - elapsed);
            }
            await ctx.db.patch(todo._id, {
              status: "paused",
              timeLeftAtPause: pauseVal,
              timerStartTime: undefined,
            });
            clientEffects.push({ type: "cancel_timer", taskId: todo._id });

            if (!todo.parentId) {
              const subs = await ctx.db
                .query("todos")
                .withIndex("by_parent", (q) => q.eq("parentId", todo._id))
                .take(50);
              for (const sub of subs) {
                if (sub.status !== "in_progress") continue;
                let subPause = sub.timeLeftAtPause ?? sub.timerDuration ?? 0;
                if (typeof sub.timerStartTime === "number") {
                  const sElapsed = Math.max(0, args.recordedAt - sub.timerStartTime);
                  subPause =
                    sub.timerDirection === "up" || !sub.timerDuration
                      ? sElapsed
                      : Math.max(0, sub.timerDuration - sElapsed);
                }
                await ctx.db.patch(sub._id, {
                  status: "paused",
                  timeLeftAtPause: subPause,
                  timerStartTime: undefined,
                });
                clientEffects.push({ type: "cancel_timer", taskId: sub._id });
              }
            } else {
              const siblings = await ctx.db
                .query("todos")
                .withIndex("by_parent", (q) => q.eq("parentId", todo.parentId!))
                .take(50);
              const anyStillRunning = siblings.some(
                (s) => s._id !== todo._id && s.status === "in_progress"
              );
              if (!anyStillRunning) {
                const parent = await ctx.db.get(todo.parentId);
                if (parent && parent.status === "in_progress") {
                  let pPause = parent.timeLeftAtPause ?? parent.timerDuration ?? 0;
                  if (typeof parent.timerStartTime === "number") {
                    const pElapsed = Math.max(0, args.recordedAt - parent.timerStartTime);
                    pPause =
                      parent.timerDirection === "up" || !parent.timerDuration
                        ? pElapsed
                        : Math.max(0, parent.timerDuration - pElapsed);
                  }
                  await ctx.db.patch(parent._id, {
                    status: "paused",
                    timeLeftAtPause: pPause,
                    timerStartTime: undefined,
                  });
                  clientEffects.push({ type: "cancel_timer", taskId: parent._id });
                }
              }
            }

            receiptItems.push({
              id: rId,
              kind: "timer_paused",
              summary: `Paused timer: ${todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: false,
            });
          } else {
            const fallbackLog = await resolveLogTarget(ctx, args.userId, args.dayKey, {
              logId: effLogId ?? effTodoId,
              title: act.title,
              preferOngoingNow: true,
              nowMs: args.recordedAt,
            });
            if (fallbackLog) {
              const startAnchor = fallbackLog.startTime ?? fallbackLog._creationTime ?? args.recordedAt;
              const isFutureEnd =
                typeof fallbackLog.endTime === "number" && fallbackLog.endTime > args.recordedAt;
              const totalDur = Math.max(60000, fallbackLog.durationMs || 30 * 60000);
              const elapsed = Math.max(0, args.recordedAt - startAnchor);
              const remaining = Math.max(0, totalDur - elapsed);

              const pausedTodoId = await ctx.db.insert("todos", {
                userId: args.userId,
                text: fallbackLog.title,
                type: "task",
                status: "paused",
                date: startAnchor,
                dueDate: startAnchor,
                originDayKey: args.dayKey,
                timerDuration: totalDur,
                timerDirection: "down",
                timeLeftAtPause: remaining,
                timerFirstStartTime: startAnchor,
                projectId: fallbackLog.linkedProjectId,
                categoryId: fallbackLog.linkedCategoryId,
                subCategoryId: fallbackLog.linkedSubCategoryId,
                goalId: fallbackLog.linkedGoalId,
              });
              if (isFutureEnd) {
                await ctx.db.patch(fallbackLog._id, {
                  isDeleted: true,
                  linkedTodoId: pausedTodoId,
                });
              } else {
                await ctx.db.patch(fallbackLog._id, {
                  linkedTodoId: pausedTodoId,
                  linkStatus: "explicit",
                });
              }
              receiptItems.push({
                id: rId,
                kind: "timer_paused",
                summary: `Paused: ${fallbackLog.title}`,
                targetId: pausedTodoId,
                undone: false,
                canUndo: false,
              });
            } else {
              failureReason = isArTranscript
                ? "لا يوجد مؤقت نشط أو جلسة جارية لإيقافها."
                : "No running timer or active block found to pause.";
            }
          }
        } else if (act.type === "reset_timer") {
          const todo = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            title: act.title,
            allowSubtask: true,
          });
          if (todo) {
            await ctx.db.patch(todo._id, {
              status: "not_started",
              timerStartTime: undefined,
              timerFirstStartTime: undefined,
              timeLeftAtPause: undefined,
            });
            clientEffects.push({ type: "cancel_timer", taskId: todo._id });
            receiptItems.push({
              id: rId,
              kind: "timer_reset",
              summary: `Reset timer: ${todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: false,
            });
          } else {
            failureReason = isArTranscript
              ? "لم يتم العثور على المهمة لإعادة ضبط المؤقت."
              : "Could not find the task to reset timer.";
          }
        } else if (act.type === "remove_timer") {
          const todo = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            title: act.title,
            allowSubtask: true,
          });
          if (todo) {
            await ctx.db.patch(todo._id, {
              timerDuration: undefined,
              timerDirection: undefined,
              timerStartTime: undefined,
              timerFirstStartTime: undefined,
              timeLeftAtPause: undefined,
              status: "not_started",
            });
            clientEffects.push({ type: "cancel_timer", taskId: todo._id });
            receiptItems.push({
              id: rId,
              kind: "timer_reset",
              summary: `Removed timer from: ${todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "shift_tasks_to_tomorrow") {
          const shifted = await shiftFlexibleTasksHelper(
            ctx,
            args.userId,
            args.dayKey,
            args.timeZoneOffsetMins,
            act.targetDayKey
          );
          receiptItems.push({
            id: rId,
            kind: "tasks_shifted",
            summary: `Shifted ${shifted.shiftedCount} flexible task(s) to ${shifted.nextDayKey}`,
            undone: false,
            canUndo: false,
          });
        } else if (act.type === "clear_todos") {
          const allTodos = await ctx.db
            .query("todos")
            .withIndex("by_user", (q) => q.eq("userId", args.userId))
            .take(250);
          const scope = act.scope || "completed";
          let deleted = 0;
          for (const t of allTodos) {
            if (t.type && t.type !== "task") continue;
            if (
              scope === "all" ||
              (scope === "completed" && t.status === "done") ||
              (scope === "today_completed" &&
                t.status === "done" &&
                t.originDayKey === args.dayKey)
            ) {
              await ctx.db.delete(t._id);
              deleted++;
            }
          }
          receiptItems.push({
            id: rId,
            kind: "todo_deleted",
            summary: `Cleared ${deleted} task(s) (${scope})`,
            undone: false,
            canUndo: false,
          });
        } else if (act.type === "add_subtask" && (act.subtaskTitle || act.title)) {
          const parent = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            allowSubtask: false,
          });
          if (parent) {
            const subTitle = act.subtaskTitle || act.title!;
            const subId = await ctx.db.insert("todos", {
              userId: args.userId,
              parentId: parent._id,
              text: subTitle,
              type: "task",
              status: "not_started",
              timerDuration: act.durationMs,
              originDayKey: args.dayKey,
            });
            recordRef("todoId", subId, act.refId);
            receiptItems.push({
              id: rId,
              kind: "subtask_created",
              summary: `Added subtask "${subTitle}" under ${parent.text}`,
              targetId: subId,
              undone: false,
              canUndo: true,
            });
          } else {
            failureReason = isArTranscript
              ? "لم يتم العثور على المهمة الرئيسية لإضافة مهمة فرعية."
              : "Parent task not found for subtask.";
          }
        } else if (act.type === "add_task_checklist" && (act.checklistText || act.title)) {
          const parent = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            allowSubtask: true,
          });
          if (parent) {
            const text = act.checklistText || act.title!;
            const clId = await ctx.db.insert("taskChecklists", {
              userId: args.userId,
              todoId: parent._id,
              text,
              isCompleted: false,
            });
            receiptItems.push({
              id: rId,
              kind: "checklist_created",
              summary: `Added checklist item "${text}"`,
              targetId: clId,
              undone: false,
              canUndo: true,
            });
          }
        } else if (act.type === "toggle_task_checklist" || act.type === "delete_task_checklist") {
          let item: Doc<"taskChecklists"> | null = null;
          if (effChecklistItemId) {
            const cid = ctx.db.normalizeId("taskChecklists", effChecklistItemId);
            if (cid) item = await ctx.db.get(cid);
          }
          if (!item && effTodoId) {
            const parentId = ctx.db.normalizeId("todos", effTodoId);
            if (parentId) {
              const items = await ctx.db
                .query("taskChecklists")
                .withIndex("by_todo", (q) => q.eq("todoId", parentId))
                .take(50);
              item = matchBestByTitle(items, (i) => i.text, act.checklistText || act.title);
            }
          }
          if (item) {
            if (act.type === "delete_task_checklist") {
              await ctx.db.delete(item._id);
              receiptItems.push({
                id: rId,
                kind: "todo_updated",
                summary: `Deleted checklist item "${item.text}"`,
                targetId: item.todoId,
                undone: false,
                canUndo: false,
              });
            } else {
              const nextDone = act.isCompleted !== undefined ? act.isCompleted : !item.isCompleted;
              await ctx.db.patch(item._id, { isCompleted: nextDone });
              receiptItems.push({
                id: rId,
                kind: "todo_updated",
                summary: `${nextDone ? "Checked" : "Unchecked"} "${item.text}"`,
                targetId: item.todoId,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "create_home_checklist" && act.title) {
          const cid = await ctx.db.insert("todos", {
            userId: args.userId,
            text: act.title,
            description: act.description,
            type: "checklist",
            status: "not_started",
            date: act.scheduledDate ?? args.recordedAt,
            originDayKey: args.dayKey,
            hashtags: act.hashtags,
            projectId: effProjectId,
            categoryId: effCategoryId
              ? ctx.db.normalizeId("projectCategories", effCategoryId) ?? undefined
              : undefined,
            goalId: effLinkedGoalId
              ? ctx.db.normalizeId("yearlyGoals", effLinkedGoalId) ?? undefined
              : undefined,
          });
          recordRef("todoId", cid, act.refId);
          if (Array.isArray(act.linkedTodoIds)) {
            for (const rawId of act.linkedTodoIds) {
              const childId = ctx.db.normalizeId("todos", resolveRef(rawId) || "");
              if (childId && childId !== cid) {
                await ctx.db.patch(childId, { parentId: cid });
              }
            }
          }
          receiptItems.push({
            id: rId,
            kind: "home_checklist_created",
            summary: `Created home checklist: ${act.title}`,
            targetId: cid,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "delete_log") {
          const existingLog = await resolveLogTarget(ctx, args.userId, act.targetDayKey || args.dayKey, {
            logId: effLogId,
            title: act.title,
          });
          if (existingLog && !existingLog.isDeleted) {
            await ctx.db.patch(existingLog._id, { isDeleted: true });
            receiptItems.push({
              id: rId,
              kind: "activity_log_deleted",
              summary: `Deleted log: ${existingLog.title}`,
              targetId: existingLog._id,
              targetDayKey: existingLog.dayKey,
              undone: false,
              canUndo: true,
            });
          } else {
            failureReason = isArTranscript
              ? "لم يتم العثور على السجل لحذفه."
              : "Activity log not found to delete.";
          }
        } else if (
          (act.type === "create_reminder" || act.type === "create_event") &&
          act.title
        ) {
          const evType =
            act.eventType === "meeting" || act.eventType === "appointment"
              ? act.eventType
              : "reminder";
          const dueMs = act.dueDate ?? act.startTime ?? args.recordedAt + 30 * 60000;
          const remId = await ctx.db.insert("todos", {
            userId: args.userId,
            text: act.title,
            description: act.description,
            type: evType,
            status: "not_started",
            date: dueMs,
            dueDate: dueMs,
            location: act.location,
            meetingLink: act.meetingLink,
            repeatPeriod: act.repeatPeriod && act.repeatPeriod !== "none" ? act.repeatPeriod : undefined,
            repeatCount: act.repeatPeriod && act.repeatPeriod !== "none" ? act.repeatCount : undefined,
            originDayKey: args.dayKey,
            timerDuration: act.durationMs,
            hashtags: act.hashtags,
          });
          recordRef("todoId", remId, act.refId);
          clientEffects.push({
            type: "schedule_reminder",
            taskId: remId,
            title: act.title,
            dueDate: dueMs,
            repeatPeriod: act.repeatPeriod,
            repeatCount: act.repeatCount,
          });
          receiptItems.push({
            id: rId,
            kind: act.type === "create_event" ? "event_created" : "reminder_created",
            summary: `Set ${evType}: ${act.title}`,
            targetId: remId,
            targetTimeMs: dueMs,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_reminder" || act.type === "update_event") {
          const ev = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            title: act.title,
            types: ["reminder", "meeting", "appointment"],
          });
          if (ev) {
            const patch: Partial<Doc<"todos">> = {};
            if (act.newText !== undefined) patch.text = act.newText;
            if (act.description !== undefined) patch.description = act.description;
            if (act.eventType === "reminder" || act.eventType === "meeting" || act.eventType === "appointment") {
              patch.type = act.eventType;
            }
            if (act.location !== undefined) patch.location = act.location;
            if (act.meetingLink !== undefined) patch.meetingLink = act.meetingLink;
            if (typeof act.dueDate === "number") { patch.dueDate = act.dueDate; patch.date = act.dueDate; }
            if (typeof act.startTime === "number") { patch.dueDate = act.startTime; patch.date = act.startTime; }
            if (typeof act.durationMs === "number") patch.timerDuration = act.durationMs;
            if (act.repeatPeriod !== undefined) {
              if (act.repeatPeriod === "" || act.repeatPeriod === "none") {
                patch.repeatPeriod = undefined;
                patch.repeatCount = undefined;
              } else {
                patch.repeatPeriod = act.repeatPeriod;
                if (typeof act.repeatCount === "number") patch.repeatCount = act.repeatCount;
              }
            }
            await ctx.db.patch(ev._id, patch);
            clientEffects.push({ type: "cancel_reminder", taskId: ev._id });
            const nextDue = patch.dueDate ?? ev.dueDate;
            if (nextDue) {
              clientEffects.push({
                type: "schedule_reminder",
                taskId: ev._id,
                title: patch.text ?? ev.text,
                dueDate: nextDue,
                repeatPeriod: patch.repeatPeriod ?? ev.repeatPeriod,
                repeatCount: patch.repeatCount ?? ev.repeatCount,
              });
            }
            receiptItems.push({
              id: rId,
              kind: "todo_updated",
              summary: `Updated ${patch.type || ev.type}: ${patch.text || ev.text}`,
              targetId: ev._id,
              targetTimeMs: nextDue,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "delete_reminder" || act.type === "delete_event") {
          const ev = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            title: act.title,
            types: ["reminder", "meeting", "appointment"],
          });
          if (ev) {
            await ctx.db.delete(ev._id);
            clientEffects.push({ type: "cancel_reminder", taskId: ev._id });
            receiptItems.push({
              id: rId,
              kind: "todo_deleted",
              summary: `Cancelled ${ev.type}: ${ev.text}`,
              targetId: ev._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "create_note" && (act.title || act.description)) {
          const noteTitle = act.title || (act.description || "").slice(0, 64);
          const noteId = await ctx.db.insert("todos", {
            userId: args.userId,
            text: noteTitle,
            description: act.description,
            type: "note",
            status: "not_started",
            date: args.recordedAt,
            originDayKey: args.dayKey,
            hashtags: act.hashtags,
            projectId: effProjectId,
            goalId: effLinkedGoalId
              ? ctx.db.normalizeId("yearlyGoals", effLinkedGoalId) ?? undefined
              : undefined,
          });
          recordRef("noteId", noteId, act.refId);
          receiptItems.push({
            id: rId,
            kind: "note_created",
            summary: `Saved note: ${noteTitle}`,
            targetId: noteId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_note") {
          const note = await resolveTodoTarget(ctx, args.userId, {
            todoId: effNoteId ?? effTodoId,
            title: act.title,
            types: ["note"],
          });
          if (note) {
            const patch: Partial<Doc<"todos">> = {};
            if (act.newText !== undefined) patch.text = act.newText;
            if (act.description !== undefined) patch.description = act.description;
            else if (act.appendText) {
              patch.description = note.description
                ? `${note.description}\n${act.appendText}`
                : act.appendText;
            }
            if (act.hashtags !== undefined) patch.hashtags = act.hashtags;
            if (effProjectId !== undefined) patch.projectId = effProjectId;
            if (effCategoryId) {
              const cid = ctx.db.normalizeId("projectCategories", effCategoryId);
              if (cid) patch.categoryId = cid;
            }
            if (effLinkedGoalId) {
              const gid = ctx.db.normalizeId("yearlyGoals", effLinkedGoalId);
              if (gid) patch.goalId = gid;
            }
            if (Array.isArray(act.clearFields)) {
              for (const f of act.clearFields) {
                if (f === "projectId") patch.projectId = undefined;
                else if (f === "categoryId") patch.categoryId = undefined;
                else if (f === "goalId") patch.goalId = undefined;
              }
            }
            await ctx.db.patch(note._id, patch);
            receiptItems.push({
              id: rId,
              kind: "note_updated",
              summary: `Updated note: ${patch.text || note.text}`,
              targetId: note._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "delete_note") {
          const note = await resolveTodoTarget(ctx, args.userId, {
            todoId: effNoteId ?? effTodoId,
            title: act.title,
            types: ["note"],
          });
          if (note) {
            if (note.audioStorageId) {
              try {
                await ctx.storage.delete(note.audioStorageId);
              } catch {}
            }
            await ctx.db.delete(note._id);
            receiptItems.push({
              id: rId,
              kind: "note_deleted",
              summary: `Deleted note: ${note.text}`,
              targetId: note._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "remove_note_audio") {
          const note = await resolveTodoTarget(ctx, args.userId, {
            todoId: effNoteId ?? effTodoId,
            title: act.title,
            types: ["note"],
          });
          if (note) {
            if (note.audioStorageId) {
              try {
                await ctx.storage.delete(note.audioStorageId);
              } catch {}
            }
            await ctx.db.patch(note._id, {
              audioStorageId: undefined,
              audioDuration: undefined,
              audioMimeType: undefined,
              audioFileSize: undefined,
              transcript: undefined,
              transcriptLanguage: undefined,
              transcriptStatus: "none",
              transcriptError: undefined,
            });
            receiptItems.push({
              id: rId,
              kind: "note_updated",
              summary: `Removed audio from note: ${note.text}`,
              targetId: note._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "clear_note_chat") {
          const note = await resolveTodoTarget(ctx, args.userId, {
            todoId: effNoteId ?? effTodoId,
            title: act.title,
            types: ["note"],
          });
          if (note) {
            await ctx.db.patch(note._id, { aiChatHistory: [] });
            receiptItems.push({
              id: rId,
              kind: "note_updated",
              summary: `Cleared AI chat on note: ${note.text}`,
              targetId: note._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "create_goal") {
          const rawTitle = typeof act.title === "string" ? act.title.trim() : "";
          const rawDesc = typeof act.description === "string" ? act.description.trim() : "";
          const genericTitleRe =
            /^(new goal|goal|untitled( goal)?|general( goals?)?|my goal|هدف|هدف جديد|هدف عام|أهداف|أهداف عامة|عام|عامة)$/i;
          let goalText = rawTitle;
          if (!goalText || genericTitleRe.test(goalText)) {
            const source = (rawDesc || args.transcript || "").replace(/\s+/g, " ").trim();
            const firstClause =
              source
                .split(/[\n.!?؟؛;]+/)
                .map((s: string) => s.trim())
                .find(Boolean) || source;
            goalText = firstClause.length > 72 ? `${firstClause.slice(0, 72).trim()}…` : firstClause;
          }
          const genericCategoryRe =
            /^(general|general goals|goals|other|miscellaneous|personal|عام|عامة|أهداف عامة|أهداف)$/i;
          const categoryName =
            typeof act.categoryName === "string" &&
            act.categoryName.trim() &&
            !genericCategoryRe.test(act.categoryName.trim())
              ? act.categoryName.trim()
              : undefined;

          if (goalText) {
            const nowDate = new Date(args.recordedAt);
            const year = act.goalYear ?? nowDate.getFullYear();
            const rawMilestones: any[] = Array.isArray(act.milestones) ? (act.milestones as any[]) : [];
            const milestones = rawMilestones.length
              ? rawMilestones
                  .map((m: any, mi: number) => ({
                    id: `ms_${args.recordedAt}_${mi}`,
                    text: typeof m === "string" ? m.trim() : String(m?.text || "").trim(),
                    isCompleted: false,
                  }))
                  .filter((m) => Boolean(m.text))
              : undefined;
            const gId = await ctx.db.insert("yearlyGoals", {
              userId: args.userId,
              year,
              month: act.goalMonth,
              day: act.goalDay,
              text: goalText,
              description: rawDesc || undefined,
              category: categoryName,
              color: act.color || "#e5f19d",
              icon: act.icon || "flag-outline",
              hashtags: act.hashtags,
              milestones: milestones && milestones.length > 0 ? milestones : undefined,
              isCompleted: false,
              createdAt: args.recordedAt,
              projectId: effProjectId,
              categoryId: effCategoryId
                ? ctx.db.normalizeId("projectCategories", effCategoryId) ?? undefined
                : undefined,
              subCategoryId: effSubCategoryId
                ? ctx.db.normalizeId("projectSubCategories", effSubCategoryId) ?? undefined
                : undefined,
            });
            recordRef("goalId", gId, act.refId);
            receiptItems.push({
              id: rId,
              kind: "goal_created",
              summary: `Created goal: ${goalText}`,
              targetId: gId,
              undone: false,
              canUndo: true,
            });
          }
        } else if (act.type === "update_goal") {
          let goal: Doc<"yearlyGoals"> | null = null;
          if (effGoalId) {
            const gid = ctx.db.normalizeId("yearlyGoals", effGoalId);
            if (gid) goal = await ctx.db.get(gid);
          }
          if (!goal && act.title) {
            const goals = await ctx.db
              .query("yearlyGoals")
              .withIndex("by_user_year", (q) => q.eq("userId", args.userId))
              .take(50);
            goal = matchBestByTitle(goals, (g) => g.text, act.title);
          }
          if (goal) {
            const patch: Partial<Doc<"yearlyGoals">> = {};
            if (act.newText !== undefined) patch.text = act.newText;
            if (act.description !== undefined) patch.description = act.description;
            if (act.goalYear !== undefined) patch.year = act.goalYear;
            if (act.goalMonth !== undefined) patch.month = act.goalMonth;
            if (act.goalDay !== undefined) patch.day = act.goalDay;
            if (act.categoryName !== undefined) patch.category = act.categoryName;
            if (act.color !== undefined) patch.color = act.color;
            if (act.icon !== undefined) patch.icon = act.icon;
            if (act.isCompleted !== undefined) patch.isCompleted = act.isCompleted;
            if (effProjectId !== undefined) patch.projectId = effProjectId;
            if (effCategoryId) {
              const cid = ctx.db.normalizeId("projectCategories", effCategoryId);
              if (cid) patch.categoryId = cid;
            }
            if (effSubCategoryId) {
              const scid = ctx.db.normalizeId("projectSubCategories", effSubCategoryId);
              if (scid) patch.subCategoryId = scid;
            }
            if (Array.isArray(act.clearFields)) {
              for (const f of act.clearFields) {
                if (f === "projectId") patch.projectId = undefined;
                else if (f === "categoryId") patch.categoryId = undefined;
                else if (f === "subCategoryId") patch.subCategoryId = undefined;
              }
            }
            await ctx.db.patch(goal._id, patch);
            receiptItems.push({
              id: rId,
              kind: "goal_updated",
              summary: `Updated goal: ${patch.text || goal.text}`,
              targetId: goal._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "delete_goal") {
          let goal: Doc<"yearlyGoals"> | null = null;
          if (effGoalId) {
            const gid = ctx.db.normalizeId("yearlyGoals", effGoalId);
            if (gid) goal = await ctx.db.get(gid);
          }
          if (!goal && act.title) {
            const goals = await ctx.db
              .query("yearlyGoals")
              .withIndex("by_user_year", (q) => q.eq("userId", args.userId))
              .take(50);
            goal = matchBestByTitle(goals, (g) => g.text, act.title);
          }
          if (goal) {
            await ctx.db.delete(goal._id);
            receiptItems.push({
              id: rId,
              kind: "goal_deleted",
              summary: `Deleted goal: ${goal.text}`,
              targetId: goal._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "complete_goal") {
          let goal: Doc<"yearlyGoals"> | null = null;
          if (effGoalId) {
            const gid = ctx.db.normalizeId("yearlyGoals", effGoalId);
            if (gid) goal = await ctx.db.get(gid);
          }
          if (!goal && act.title) {
            const goals = await ctx.db
              .query("yearlyGoals")
              .withIndex("by_user_year", (q) => q.eq("userId", args.userId))
              .take(50);
            goal = matchBestByTitle(goals, (g) => g.text, act.title);
          }
          if (goal) {
            const nextDone = act.isCompleted !== undefined ? act.isCompleted : true;
            await ctx.db.patch(goal._id, { isCompleted: nextDone });
            receiptItems.push({
              id: rId,
              kind: "goal_completed",
              summary: `${nextDone ? "Completed" : "Reopened"} goal: ${goal.text}`,
              targetId: goal._id,
              undone: false,
              canUndo: nextDone,
            });
          }
        } else if (act.type === "toggle_goal_milestone" && effGoalId) {
          const gid = ctx.db.normalizeId("yearlyGoals", effGoalId);
          const goal = gid ? await ctx.db.get(gid) : null;
          if (goal) {
            const current = goal.milestones || [];
            let nextMilestones = current;
            if (act.remove) {
              nextMilestones = current.filter(
                (m) =>
                  !(
                    (act.milestoneId && m.id === act.milestoneId) ||
                    (act.milestoneText &&
                      m.text.toLowerCase().includes(act.milestoneText.toLowerCase()))
                  )
              );
            } else {
              let matched = false;
              nextMilestones = current.map((m) => {
                if (
                  (act.milestoneId && m.id === act.milestoneId) ||
                  (act.milestoneText &&
                    m.text.toLowerCase().includes(act.milestoneText.toLowerCase()))
                ) {
                  matched = true;
                  return {
                    ...m,
                    text: act.newText ?? m.text,
                    isCompleted: act.newText !== undefined ? m.isCompleted : !m.isCompleted,
                  };
                }
                return m;
              });
              if (!matched && act.milestoneText) {
                nextMilestones.push({
                  id: `ms_${args.recordedAt}_${current.length}`,
                  text: act.milestoneText,
                  isCompleted: act.isCompleted ?? true,
                });
              }
            }
            await ctx.db.patch(goal._id, { milestones: nextMilestones });
            receiptItems.push({
              id: rId,
              kind: "goal_milestone",
              summary: act.remove
                ? `Removed milestone on goal: ${goal.text}`
                : act.newText !== undefined
                ? `Renamed milestone on goal: ${goal.text}`
                : `Updated milestone on goal: ${goal.text}`,
              targetId: goal._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "create_achievement" && act.title) {
          const nowDate = new Date(args.recordedAt);
          const aId = await ctx.db.insert("yearlyAchievements", {
            userId: args.userId,
            year: act.goalYear ?? nowDate.getFullYear(),
            month: act.goalMonth,
            day: act.goalDay,
            text: act.title,
            description: act.description,
            category: act.categoryName,
            color: act.color || "#defef9",
            icon: act.icon || "trophy-outline",
            isCompleted: true,
            createdAt: args.recordedAt,
          });
          receiptItems.push({
            id: rId,
            kind: "achievement_created",
            summary: `Logged achievement: ${act.title}`,
            targetId: aId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_achievement" || act.type === "delete_achievement") {
          let ach: Doc<"yearlyAchievements"> | null = null;
          if (effAchievementId) {
            const aid = ctx.db.normalizeId("yearlyAchievements", effAchievementId);
            if (aid) ach = await ctx.db.get(aid);
          }
          if (!ach && act.title) {
            const list = await ctx.db
              .query("yearlyAchievements")
              .withIndex("by_user_year", (q) => q.eq("userId", args.userId))
              .take(50);
            ach = matchBestByTitle(list, (a) => a.text, act.title);
          }
          if (ach) {
            if (act.type === "delete_achievement") {
              await ctx.db.delete(ach._id);
              receiptItems.push({
                id: rId,
                kind: "goal_deleted",
                summary: `Deleted achievement: ${ach.text}`,
                targetId: ach._id,
                undone: false,
                canUndo: false,
              });
            } else {
              const patch: Partial<Doc<"yearlyAchievements">> = {};
              if (act.newText !== undefined) patch.text = act.newText;
              if (act.description !== undefined) patch.description = act.description;
              if (act.isCompleted !== undefined) patch.isCompleted = act.isCompleted;
              if (act.color !== undefined) patch.color = act.color;
              await ctx.db.patch(ach._id, patch);
              receiptItems.push({
                id: rId,
                kind: "goal_updated",
                summary: `Updated achievement: ${patch.text || ach.text}`,
                targetId: ach._id,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "create_category" && act.title) {
          const catId = await ctx.db.insert("projectCategories", {
            userId: args.userId,
            name: act.title,
            icon: act.icon || "layers-outline",
            color: act.color || "#defef9",
            description: act.description,
            goalId: effLinkedGoalId
              ? ctx.db.normalizeId("yearlyGoals", effLinkedGoalId) ?? undefined
              : undefined,
          });
          recordRef("categoryId", catId, act.refId);
          receiptItems.push({
            id: rId,
            kind: "category_created",
            summary: `Created Space: ${act.title}`,
            targetId: catId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_category" || act.type === "delete_category") {
          let cat: Doc<"projectCategories"> | null = null;
          if (effCategoryId) {
            const cid = ctx.db.normalizeId("projectCategories", effCategoryId);
            if (cid) cat = await ctx.db.get(cid);
          }
          if (!cat && act.title) {
            const cats = await ctx.db
              .query("projectCategories")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .take(50);
            cat = matchBestByTitle(cats, (c) => c.name, act.title);
          }
          if (cat) {
            if (act.type === "delete_category") {
              await deleteCategoryRecursiveHelper(ctx, cat._id);
              receiptItems.push({
                id: rId,
                kind: "space_deleted",
                summary: `Deleted Space: ${cat.name}`,
                targetId: cat._id,
                undone: false,
                canUndo: false,
              });
            } else {
              const patch: Partial<Doc<"projectCategories">> = {};
              if (act.newText !== undefined) patch.name = act.newText;
              if (act.description !== undefined) patch.description = act.description;
              if (act.icon !== undefined) patch.icon = act.icon;
              if (act.color !== undefined) patch.color = act.color;
              if (effLinkedGoalId) {
                const gid = ctx.db.normalizeId("yearlyGoals", effLinkedGoalId);
                if (gid) patch.goalId = gid;
              }
              await ctx.db.patch(cat._id, patch);
              receiptItems.push({
                id: rId,
                kind: "space_updated",
                summary: `Updated Space: ${patch.name || cat.name}`,
                targetId: cat._id,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "create_subcategory" && act.title) {
          const parentCatStr = effCategoryId ?? lastIds.categoryId;
          const parentCatId = parentCatStr
            ? ctx.db.normalizeId("projectCategories", parentCatStr)
            : null;
          if (parentCatId) {
            const subCatId = await ctx.db.insert("projectSubCategories", {
              userId: args.userId,
              categoryId: parentCatId,
              name: act.title,
              icon: act.icon || "folder-open-outline",
              color: act.color || "#dbd4fd",
            });
            recordRef("subCategoryId", subCatId, act.refId);
            receiptItems.push({
              id: rId,
              kind: "subcategory_created",
              summary: `Created Sub-Space: ${act.title}`,
              targetId: subCatId,
              undone: false,
              canUndo: true,
            });
          } else {
            failureReason = isArTranscript
              ? "حدد المساحة الأساسية لإنشاء المساحة الفرعية."
              : "Parent Space required to create Sub-Space.";
          }
        } else if (act.type === "update_subcategory" || act.type === "delete_subcategory") {
          let sub: Doc<"projectSubCategories"> | null = null;
          if (effSubCategoryId) {
            const scid = ctx.db.normalizeId("projectSubCategories", effSubCategoryId);
            if (scid) sub = await ctx.db.get(scid);
          }
          if (!sub && act.title) {
            const subs = await ctx.db
              .query("projectSubCategories")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .take(50);
            sub = matchBestByTitle(subs, (s) => s.name, act.title);
          }
          if (sub) {
            if (act.type === "delete_subcategory") {
              await deleteSubCategoryRecursiveHelper(ctx, sub._id);
              receiptItems.push({
                id: rId,
                kind: "space_deleted",
                summary: `Deleted Sub-Space: ${sub.name}`,
                targetId: sub._id,
                undone: false,
                canUndo: false,
              });
            } else {
              const patch: Partial<Doc<"projectSubCategories">> = {};
              if (act.newText !== undefined) patch.name = act.newText;
              if (act.icon !== undefined) patch.icon = act.icon;
              if (act.color !== undefined) patch.color = act.color;
              await ctx.db.patch(sub._id, patch);
              receiptItems.push({
                id: rId,
                kind: "space_updated",
                summary: `Updated Sub-Space: ${patch.name || sub.name}`,
                targetId: sub._id,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "create_project" && act.title) {
          const catStr = effCategoryId ?? lastIds.categoryId;
          const subCatStr = effSubCategoryId ?? (effCategoryId ? undefined : lastIds.subCategoryId);
          const projId = await ctx.db.insert("projects", {
            userId: args.userId,
            name: act.title,
            description: act.description,
            color: act.color || "#dbd4fd",
            icon: act.icon || "rocket-outline",
            status: act.status || "active",
            categoryId: catStr
              ? ctx.db.normalizeId("projectCategories", catStr) ?? undefined
              : undefined,
            subCategoryId: subCatStr
              ? ctx.db.normalizeId("projectSubCategories", subCatStr) ?? undefined
              : undefined,
            goalId: effLinkedGoalId
              ? ctx.db.normalizeId("yearlyGoals", effLinkedGoalId) ?? undefined
              : undefined,
          });
          recordRef("projectId", projId, act.refId);
          receiptItems.push({
            id: rId,
            kind: "project_created",
            summary: `Created project: ${act.title}`,
            targetId: projId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_project" || act.type === "delete_project") {
          let proj: Doc<"projects"> | null = null;
          if (effProjectId) {
            const pid = ctx.db.normalizeId("projects", effProjectId);
            if (pid) proj = await ctx.db.get(pid);
          }
          if (!proj && act.title) {
            const projs = await ctx.db
              .query("projects")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .take(50);
            proj = matchBestByTitle(projs, (p) => p.name, act.title);
          }
          if (proj) {
            if (act.type === "delete_project") {
              await deleteProjectRecursiveHelper(ctx, proj._id);
              receiptItems.push({
                id: rId,
                kind: "space_deleted",
                summary: `Deleted project: ${proj.name}`,
                targetId: proj._id,
                undone: false,
                canUndo: false,
              });
            } else {
              const patch: Partial<Doc<"projects">> = {};
              if (act.newText !== undefined) patch.name = act.newText;
              if (act.description !== undefined) patch.description = act.description;
              if (act.icon !== undefined) patch.icon = act.icon;
              if (act.color !== undefined) patch.color = act.color;
              if (act.status !== undefined) patch.status = act.status;
              if (effCategoryId) {
                const cid = ctx.db.normalizeId("projectCategories", effCategoryId);
                if (cid) patch.categoryId = cid;
              }
              if (effSubCategoryId) {
                const scid = ctx.db.normalizeId("projectSubCategories", effSubCategoryId);
                if (scid) patch.subCategoryId = scid;
              }
              if (effLinkedGoalId) {
                const gid = ctx.db.normalizeId("yearlyGoals", effLinkedGoalId);
                if (gid) patch.goalId = gid;
              }
              await ctx.db.patch(proj._id, patch);
              receiptItems.push({
                id: rId,
                kind: "space_updated",
                summary: `Updated project: ${patch.name || proj.name}`,
                targetId: proj._id,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "add_project_resource" && act.title) {
          const projStr = effProjectId ?? lastIds.projectId;
          const projId = projStr ? ctx.db.normalizeId("projects", projStr) : null;
          if (projId) {
            const resId = await ctx.db.insert("projectResources", {
              userId: args.userId,
              projectId: projId,
              type: act.resourceType || (act.url ? "link" : "note"),
              title: act.title,
              url: act.url,
              note: act.description,
            });
            receiptItems.push({
              id: rId,
              kind: "resource_created",
              summary: `Added resource "${act.title}"`,
              targetId: resId,
              undone: false,
              canUndo: true,
            });
          }
        } else if (act.type === "delete_project_resource") {
          const rid = effResourceId ? ctx.db.normalizeId("projectResources", effResourceId) : null;
          if (rid) {
            const doc = await ctx.db.get(rid);
            if (doc) {
              await ctx.db.delete(doc._id);
              receiptItems.push({
                id: rId,
                kind: "space_updated",
                summary: `Removed resource "${doc.title}"`,
                targetId: doc.projectId,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "add_project_checklist" && (act.checklistText || act.title)) {
          const projStr = effProjectId ?? lastIds.projectId;
          const projId = projStr ? ctx.db.normalizeId("projects", projStr) : null;
          if (projId) {
            const text = act.checklistText || act.title!;
            const cid = await ctx.db.insert("projectChecklists", {
              userId: args.userId,
              projectId: projId,
              text,
              isCompleted: false,
            });
            receiptItems.push({
              id: rId,
              kind: "project_checklist_created",
              summary: `Added project checklist item "${text}"`,
              targetId: cid,
              undone: false,
              canUndo: true,
            });
          }
        } else if (act.type === "toggle_project_checklist" || act.type === "delete_project_checklist") {
          let doc: Doc<"projectChecklists"> | null = null;
          if (effChecklistItemId) {
            const cid = ctx.db.normalizeId("projectChecklists", effChecklistItemId);
            if (cid) doc = await ctx.db.get(cid);
          }
          if (!doc && (act.checklistText || act.title)) {
            const all = await ctx.db
              .query("projectChecklists")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .take(80);
            doc = matchBestByTitle(all, (c) => c.text, act.checklistText || act.title);
          }
          if (doc) {
            if (act.type === "delete_project_checklist") {
              await ctx.db.delete(doc._id);
              receiptItems.push({
                id: rId,
                kind: "space_updated",
                summary: `Deleted project checklist "${doc.text}"`,
                targetId: doc.projectId,
                undone: false,
                canUndo: false,
              });
            } else {
              const nextDone = act.isCompleted !== undefined ? act.isCompleted : !doc.isCompleted;
              await ctx.db.patch(doc._id, { isCompleted: nextDone });
              receiptItems.push({
                id: rId,
                kind: "space_updated",
                summary: `${nextDone ? "Checked" : "Unchecked"} "${doc.text}"`,
                targetId: doc.projectId,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "add_list_item" && act.title) {
          const listType =
            act.listType === "bullet" || act.listType === "toggle" ? act.listType : "checklist";
          const isPlanner = act.listScope === "planner" || (!effCategoryId && !effSubCategoryId);
          const dateVal = isPlanner
            ? dayKeyStartUtcMs(act.targetDayKey || args.dayKey, args.timeZoneOffsetMins)
            : undefined;
          const itemId = await ctx.db.insert("categoryItems", {
            userId: args.userId,
            categoryId:
              !isPlanner && effCategoryId
                ? ctx.db.normalizeId("projectCategories", effCategoryId) ?? undefined
                : undefined,
            subCategoryId:
              !isPlanner && effSubCategoryId
                ? ctx.db.normalizeId("projectSubCategories", effSubCategoryId) ?? undefined
                : undefined,
            date: dateVal,
            listType,
            text: act.title,
            content: act.description,
            isCompleted: false,
            isExpanded: listType === "toggle" ? false : undefined,
            order: args.recordedAt,
          });
          receiptItems.push({
            id: rId,
            kind: "list_item_created",
            summary: `Added ${listType} item: ${act.title}`,
            targetId: itemId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_list_item" || act.type === "delete_list_item") {
          const lid = effListItemId ? ctx.db.normalizeId("categoryItems", effListItemId) : null;
          const doc = lid ? await ctx.db.get(lid) : null;
          if (doc) {
            if (act.type === "delete_list_item") {
              await ctx.db.delete(doc._id);
              receiptItems.push({
                id: rId,
                kind: "space_updated",
                summary: `Deleted list item: ${doc.text}`,
                targetId: doc._id,
                undone: false,
                canUndo: false,
              });
            } else {
              const patch: Partial<Doc<"categoryItems">> = {};
              if (act.newText !== undefined) patch.text = act.newText;
              if (act.description !== undefined) patch.content = act.description;
              if (act.isCompleted !== undefined) patch.isCompleted = act.isCompleted;
              if (act.isExpanded !== undefined) patch.isExpanded = act.isExpanded;
              await ctx.db.patch(doc._id, patch);
              receiptItems.push({
                id: rId,
                kind: "space_updated",
                summary: `Updated list item: ${patch.text || doc.text}`,
                targetId: doc._id,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "undo_last_action") {
          let targetMsgId = act.messageId
            ? ctx.db.normalizeId("spongyMessages", act.messageId)
            : null;
          let targetReceiptId = act.receiptItemId;
          if (!targetMsgId || !targetReceiptId) {
            const msgs = await ctx.db
              .query("spongyMessages")
              .withIndex("by_user_dayKey", (q) =>
                q.eq("userId", args.userId).eq("dayKey", args.dayKey)
              )
              .order("desc")
              .take(15);
            for (const m of msgs) {
              if (m.role !== "spongy" || !m.receiptItems) continue;
              const undoable = [...m.receiptItems].reverse().find((r) => r.canUndo && !r.undone);
              if (undoable) {
                targetMsgId = m._id;
                targetReceiptId = undoable.id;
                break;
              }
            }
          }
          if (targetMsgId && targetReceiptId) {
            const res = await undoReceiptItemHelper(ctx, targetMsgId, targetReceiptId);
            if (res.success) {
              receiptItems.push({
                id: rId,
                kind: "action_undone",
                summary: `Undid: ${res.summary || "last action"}`,
                undone: false,
                canUndo: false,
              });
            }
          } else {
            failureReason = isArTranscript
              ? "لا يوجد إجراء قابل للتراجع عنه."
              : "No recent undoable action found.";
          }
        } else if (act.type === "confirm_suggested_link") {
          const kind = (
            act.entityKind === "category" ||
            act.entityKind === "subcategory" ||
            act.entityKind === "goal"
              ? act.entityKind
              : "project"
          ) as "project" | "category" | "subcategory" | "goal";
          let targetEntityId =
            kind === "project"
              ? effProjectId
              : kind === "category"
              ? effCategoryId
              : kind === "subcategory"
              ? effSubCategoryId
              : effLinkedGoalId || effGoalId;
          if (!targetEntityId && act.entityName) {
            if (kind === "project") {
              targetEntityId = await ctx.db.insert("projects", {
                userId: args.userId,
                name: act.entityName,
                color: "#dbd4fd",
                icon: "folder-outline",
                status: "active",
              });
            } else if (kind === "category") {
              targetEntityId = await ctx.db.insert("projectCategories", {
                userId: args.userId,
                name: act.entityName,
                color: "#defef9",
                icon: "layers-outline",
              });
            } else if (kind === "goal") {
              targetEntityId = await ctx.db.insert("yearlyGoals", {
                userId: args.userId,
                year: new Date(args.recordedAt).getFullYear(),
                text: act.entityName,
                color: "#e5f19d",
                isCompleted: false,
                createdAt: args.recordedAt,
              });
            }
          }
          const logId = effLogId ? ctx.db.normalizeId("activityLogs", effLogId) : null;
          if (targetEntityId && logId) {
            if (kind === "project") {
              const pid = ctx.db.normalizeId("projects", targetEntityId);
              if (pid) await ctx.db.patch(logId, { linkedProjectId: pid, linkStatus: "confirmed" });
            } else if (kind === "category") {
              const cid = ctx.db.normalizeId("projectCategories", targetEntityId);
              if (cid) await ctx.db.patch(logId, { linkedCategoryId: cid, linkStatus: "confirmed" });
            } else if (kind === "subcategory") {
              const scid = ctx.db.normalizeId("projectSubCategories", targetEntityId);
              if (scid) await ctx.db.patch(logId, { linkedSubCategoryId: scid, linkStatus: "confirmed" });
            } else if (kind === "goal") {
              const gid = ctx.db.normalizeId("yearlyGoals", targetEntityId);
              if (gid) await ctx.db.patch(logId, { linkedGoalId: gid, linkStatus: "confirmed" });
            }
            if (act.messageId && act.suggestionId) {
              const mid = ctx.db.normalizeId("spongyMessages", act.messageId);
              if (mid) {
                const msg = await ctx.db.get(mid);
                if (msg?.suggestedLinks) {
                  await ctx.db.patch(mid, {
                    suggestedLinks: msg.suggestedLinks.map((s) =>
                      s.id === act.suggestionId ? { ...s, resolved: true, entityId: targetEntityId } : s
                    ),
                  });
                }
              }
            }
            receiptItems.push({
              id: rId,
              kind: "activity_log_update",
              summary: `Linked log to ${act.entityName || kind}`,
              targetId: logId,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "resolve_overlap") {
          const mode = act.overlapMode === "keep_both" ? "keep_both" : "trim";
          let nLogId = act.newLogId ? ctx.db.normalizeId("activityLogs", act.newLogId) : null;
          let eLogId = act.existingLogId
            ? ctx.db.normalizeId("activityLogs", act.existingLogId)
            : null;
          let msgId = act.messageId ? ctx.db.normalizeId("spongyMessages", act.messageId) : null;
          if (!nLogId || !eLogId) {
            const msgs = await ctx.db
              .query("spongyMessages")
              .withIndex("by_user_dayKey", (q) =>
                q.eq("userId", args.userId).eq("dayKey", args.dayKey)
              )
              .order("desc")
              .take(10);
            const found = msgs.find((m) => m.overlapChoice && !m.overlapChoice.resolvedMode);
            if (found?.overlapChoice) {
              msgId = found._id;
              nLogId = ctx.db.normalizeId("activityLogs", found.overlapChoice.newLogId);
              eLogId = ctx.db.normalizeId("activityLogs", found.overlapChoice.existingLogId);
            }
          }
          if (nLogId && eLogId) {
            const newLog = await ctx.db.get(nLogId);
            const existingLog = await ctx.db.get(eLogId);
            if (newLog && existingLog) {
              if (mode === "trim") {
                if (
                  typeof existingLog.startTime === "number" &&
                  typeof newLog.startTime === "number" &&
                  newLog.startTime > existingLog.startTime
                ) {
                  await ctx.db.patch(existingLog._id, {
                    endTime: newLog.startTime,
                    durationMs: Math.max(0, newLog.startTime - existingLog.startTime),
                  });
                }
              } else {
                const groupId = existingLog.parallelLaneGroupId || `lane_${existingLog._id}`;
                await ctx.db.patch(existingLog._id, { parallelLaneGroupId: groupId });
                await ctx.db.patch(newLog._id, { parallelLaneGroupId: groupId });
              }
              if (msgId) {
                const msg = await ctx.db.get(msgId);
                if (msg?.overlapChoice) {
                  await ctx.db.patch(msgId, {
                    overlapChoice: { ...msg.overlapChoice, resolvedMode: mode },
                  });
                }
              }
              receiptItems.push({
                id: rId,
                kind: "activity_log_update",
                summary: `Resolved overlap (${mode})`,
                targetId: newLog._id,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "update_widget" && effWidgetId) {
          const wid = ctx.db.normalizeId("spongyWidgets", effWidgetId);
          const w = wid ? await ctx.db.get(wid) : null;
          if (w) {
            const patch: Partial<Doc<"spongyWidgets">> = {};
            if (act.title !== undefined) patch.title = act.title;
            if (typeof act.pinToNormal === "boolean") patch.pinToNormal = act.pinToNormal;
            if (act.widgetScope === "day" || act.widgetScope === "pinned") {
              patch.scope = act.widgetScope;
            }
            if (typeof act.isHidden === "boolean") patch.isHidden = act.isHidden;
            if (act.widgetConfigJson !== undefined) patch.configJson = act.widgetConfigJson;
            await ctx.db.patch(w._id, patch);
            receiptItems.push({
              id: rId,
              kind: act.isHidden ? "widget_hidden" : "widget_updated",
              summary: act.isHidden
                ? `Hidden widget: ${w.title}`
                : `Updated widget: ${act.title || w.title}`,
              targetId: w._id,
              undone: false,
              canUndo: Boolean(act.isHidden),
            });
          }
        } else if (act.type === "delete_widget" && effWidgetId) {
          const wid = ctx.db.normalizeId("spongyWidgets", effWidgetId);
          const w = wid ? await ctx.db.get(wid) : null;
          if (w) {
            if (act.permanent) {
              await ctx.db.delete(w._id);
              receiptItems.push({
                id: rId,
                kind: "widget_updated",
                summary: `Deleted widget: ${w.title}`,
                undone: false,
                canUndo: false,
              });
            } else {
              await ctx.db.patch(w._id, { isHidden: true });
              receiptItems.push({
                id: rId,
                kind: "widget_hidden",
                summary: `Removed widget: ${w.title}`,
                targetId: w._id,
                undone: false,
                canUndo: true,
              });
            }
          }
        } else if (act.type === "reorder_widgets" && Array.isArray(act.orderedIds)) {
          let orderIdx = 0;
          for (const rawId of act.orderedIds) {
            const wid = ctx.db.normalizeId("spongyWidgets", rawId);
            if (wid) {
              await ctx.db.patch(wid, { order: orderIdx++ });
            }
          }
          receiptItems.push({
            id: rId,
            kind: "widget_updated",
            summary: `Reordered ${orderIdx} widget(s)`,
            undone: false,
            canUndo: false,
          });
        } else if (act.type === "delete_memory" && (effMemoryId || act.memoryKey)) {
          let targetMem: Doc<"spongyMemories"> | null = null;
          if (effMemoryId) {
            const mid = ctx.db.normalizeId("spongyMemories", effMemoryId);
            if (mid) targetMem = await ctx.db.get(mid);
          } else if (act.memoryKey) {
            targetMem = await ctx.db
              .query("spongyMemories")
              .withIndex("by_user_key", (q) =>
                q.eq("userId", args.userId).eq("key", act.memoryKey!)
              )
              .first();
          }
          if (targetMem) {
            await ctx.db.delete(targetMem._id);
            receiptItems.push({
              id: rId,
              kind: "memory_deleted",
              summary: `Forgot memory: ${targetMem.key}`,
              targetId: targetMem._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "update_settings") {
          const changes: string[] = [];
          const normalizedUserId = ctx.db.normalizeId("users", String(args.userId));
          const userPatch: Partial<Doc<"users">> = {};
          if (act.language === "en" || act.language === "ar") {
            userPatch.language = act.language;
            clientEffects.push({ type: "set_language", language: act.language });
            changes.push(`language → ${act.language}`);
          }
          if (typeof act.notificationsEnabled === "boolean") {
            userPatch.notificationsEnabled = act.notificationsEnabled;
            changes.push(`notifications → ${act.notificationsEnabled ? "on" : "off"}`);
          }
          if (act.notificationSound) {
            userPatch.notificationSound = act.notificationSound;
            clientEffects.push({ type: "set_notification_sound", sound: act.notificationSound });
            changes.push(`sound → ${act.notificationSound}`);
          }
          if (act.userName !== undefined) {
            userPatch.name = act.userName;
            changes.push(`name → ${act.userName}`);
          }
          if (act.userEmail !== undefined) {
            userPatch.email = act.userEmail;
            changes.push(`email updated`);
          }
          if (typeof act.dayStartMinutes === "number") {
            userPatch.dayStartMinutes = act.dayStartMinutes;
            changes.push(`day start updated`);
          }
          if (typeof act.dayLengthMinutes === "number") {
            userPatch.dayLengthMinutes = act.dayLengthMinutes;
            changes.push(`day length updated`);
          }
          if (typeof act.showPrayerTimes === "boolean") {
            userPatch.showPrayerTimes = act.showPrayerTimes;
            changes.push(`prayer times → ${act.showPrayerTimes ? "on" : "off"}`);
          }
          if (normalizedUserId && Object.keys(userPatch).length > 0) {
            await ctx.db.patch(normalizedUserId, userPatch);
          }
          if (typeof act.darkMode === "boolean") {
            clientEffects.push({ type: "set_theme", darkMode: act.darkMode });
            changes.push(`theme → ${act.darkMode ? "dark" : "light"}`);
          }
          if (typeof act.companionEnabled === "boolean") {
            const existingMem = await ctx.db
              .query("spongyMemories")
              .withIndex("by_user_key", (q) =>
                q.eq("userId", args.userId).eq("key", "companion_enabled")
              )
              .first();
            if (existingMem) {
              await ctx.db.patch(existingMem._id, {
                value: act.companionEnabled ? "true" : "false",
                updatedAt: args.recordedAt,
              });
            } else {
              await ctx.db.insert("spongyMemories", {
                userId: args.userId,
                kind: "preference",
                key: "companion_enabled",
                value: act.companionEnabled ? "true" : "false",
                source: "conversation",
                isUserConfirmed: true,
                updatedAt: args.recordedAt,
              });
            }
            changes.push(`companion → ${act.companionEnabled ? "on" : "off"}`);
          }
          if (act.signOut === true) {
            clientEffects.push({ type: "sign_out", signOut: true });
            changes.push("signed out");
          }
          if (changes.length > 0) {
            receiptItems.push({
              id: rId,
              kind: "settings_updated",
              summary: `Updated settings: ${changes.join(", ")}`,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "navigate_app" && (act.route || act.homeMode || effTodoId || effNoteId)) {
          if (act.route === "task_detail" && effTodoId) {
            clientEffects.push({ type: "open_task_detail", taskId: effTodoId });
            receiptItems.push({
              id: rId,
              kind: "navigation",
              summary: "Opened task details",
              undone: false,
              canUndo: false,
            });
          } else {
            clientEffects.push({
              type: "navigate",
              route: act.route,
              homeMode: act.homeMode,
              year: act.goalYear,
              month: act.goalMonth,
              day: act.goalDay,
              noteId: effNoteId ?? (act.route === "note_detail" ? effTodoId : undefined),
              highlightId: act.highlightId,
            });
            receiptItems.push({
              id: rId,
              kind: "navigation",
              summary: act.homeMode
                ? `Switched Home mode to ${act.homeMode}`
                : `Opened ${act.route || "screen"}`,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "complete_todo") {
          const todo = await resolveTodoTarget(ctx, args.userId, {
            todoId: effTodoId,
            title: act.title,
            allowSubtask: true,
          });
          if (todo) {
            let actualDurationMs = todo.actualDurationMs;
            if (todo.status === "in_progress" && typeof todo.timerStartTime === "number") {
              actualDurationMs = Math.max(0, args.recordedAt - todo.timerStartTime);
            } else if (todo.status === "paused" && typeof todo.timeLeftAtPause === "number") {
              actualDurationMs =
                todo.timerDirection === "up" || !todo.timerDuration
                  ? Math.max(0, todo.timeLeftAtPause)
                  : Math.max(0, todo.timerDuration - todo.timeLeftAtPause);
            }
            const patch: Partial<Doc<"todos">> = {
              status: "done",
              completedAt: args.recordedAt,
              originDayKey: args.dayKey,
              timerStartTime: undefined,
              timeLeftAtPause: undefined,
              ...(actualDurationMs !== undefined && actualDurationMs > 0
                ? { actualDurationMs }
                : {}),
            };
            if (typeof act.scheduledDate === "number") patch.date = act.scheduledDate;
            else if (typeof act.dueDate === "number") patch.date = act.dueDate;
            await ctx.db.patch(todo._id, patch);
            clientEffects.push({ type: "cancel_timer", taskId: todo._id });

            const subs = await ctx.db
              .query("todos")
              .withIndex("by_parent", (q) => q.eq("parentId", todo._id))
              .take(50);
            for (const sub of subs) {
              if (sub.status !== "done") {
                await ctx.db.patch(sub._id, {
                  status: "done",
                  completedAt: args.recordedAt,
                  timerStartTime: undefined,
                  timeLeftAtPause: undefined,
                });
                clientEffects.push({ type: "cancel_timer", taskId: sub._id });
              }
            }
            if (todo.hashtags?.length) {
              await ctx.runMutation(internal.topics.updateTopicOnCompletion, {
                userId: args.userId,
                todoId: todo._id,
                hashtags: todo.hashtags,
                completed: true,
              });
            }
            receiptItems.push({
              id: rId,
              kind: "todo",
              summary: `Completed task: ${todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: true,
            });
          } else {
            failureReason = isArTranscript
              ? "لم يتم العثور على المهمة لإكمالها."
              : "Could not find the task to complete.";
          }
        } else if (act.type === "overtime_bridge" && effTodoId) {
          const tid = ctx.db.normalizeId("todos", effTodoId);
          const todo = tid ? await ctx.db.get(tid) : null;
          if (todo) {
            const anchor = todo.autoCompletedAt ?? todo.completedAt ?? args.recordedAt;
            const rawElapsed = Math.max(0, args.recordedAt - anchor);
            const breakMs = Math.max(0, Math.min(rawElapsed, act.breakDurationMs ?? 0));
            const netMs = Math.max(0, rawElapsed - breakMs);
            await ctx.db.patch(todo._id, {
              completedAt: args.recordedAt,
              actualDurationMs: (todo.actualDurationMs ?? todo.timerDuration ?? 0) + netMs,
              autoCompletedAt: undefined,
            });
            if (netMs > 0) {
              const otId = await ctx.db.insert("activityLogs", {
                userId: args.userId,
                dayKey: args.dayKey,
                title: `${todo.text} (overtime)`,
                bucket: "planned_focus",
                actor: "spongy",
                startTime: anchor,
                endTime: args.recordedAt - breakMs,
                durationMs: netMs,
                isFuzzyDuration: false,
                source: "timer",
                linkedTodoId: todo._id,
                linkStatus: "explicit",
                reconciledFromDriftMs: netMs,
                undoBatchId,
              });
              receiptItems.push({
                id: rId,
                kind: "activity_log",
                summary: `Added +${Math.round(netMs / 60000)}m overtime to ${todo.text}`,
                targetId: otId,
                undone: false,
                canUndo: true,
              });
            }
            if (breakMs > 0) {
              await ctx.db.insert("activityLogs", {
                userId: args.userId,
                dayKey: args.dayKey,
                title: "Break during overtime",
                bucket: "rest",
                actor: "spongy",
                durationMs: breakMs,
                isFuzzyDuration: true,
                source: "voice",
                linkStatus: "none",
                undoBatchId,
              });
            }
            if (netMs === 0) {
              receiptItems.push({
                id: rId,
                kind: "overtime_bridge",
                summary: `Reconciled overtime for ${todo.text}`,
                targetId: todo._id,
                undone: false,
                canUndo: false,
              });
            }
          }
        } else if (act.type === "rescue_yesterday" && act.yesterdayDayKey) {
          const ySession = await getOrCreateSession(
            ctx,
            args.userId,
            act.yesterdayDayKey
          );
          await ctx.db.patch(ySession._id, {
            healedYesterday: true,
            avoidanceFlagged: false,
          });
          const logId = await ctx.db.insert("activityLogs", {
            userId: args.userId,
            dayKey: act.yesterdayDayKey,
            title: act.title || "Late pre-sleep work",
            bucket: "planned_focus",
            actor: "streak",
            durationMs: Math.max(60000, act.durationMs ?? 60 * 60000),
            isFuzzyDuration: true,
            source: "voice",
            linkStatus: "none",
            undoBatchId,
          });
          receiptItems.push({
            id: rId,
            kind: "activity_log",
            summary: `Rescued ${act.yesterdayDayKey} & healed streak`,
            targetId: logId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "split_scope_explosion" && effTodoId && act.subtaskTitle) {
          const parentId = ctx.db.normalizeId("todos", effTodoId);
          const parent = parentId ? await ctx.db.get(parentId) : null;
          if (parent) {
            const durationMs = Math.max(0, act.durationMs ?? 0);
            const subId = await ctx.db.insert("todos", {
              userId: args.userId,
              parentId: parent._id,
              text: act.subtaskTitle,
              type: "task",
              status: "done",
              completedAt: args.recordedAt,
              date: args.recordedAt,
              actualDurationMs: durationMs,
              originDayKey: args.dayKey,
            });
            receiptItems.push({
              id: rId,
              kind: "todo_created",
              summary: `Logged completed discovery: ${act.subtaskTitle}`,
              targetId: subId,
              undone: false,
              canUndo: true,
            });
            if (durationMs > 0) {
              const effortLogId = await ctx.db.insert("activityLogs", {
                userId: args.userId,
                dayKey: args.dayKey,
                title: act.subtaskTitle,
                bucket: "planned_focus",
                actor: "spongy",
                durationMs,
                isFuzzyDuration: true,
                source: args.audioStorageId ? "voice" : "chat",
                linkedTodoId: subId,
                linkStatus: "explicit",
                undoBatchId,
                isDeleted: false,
              });
              receiptItems.push({
                id: `${rId}_effort`,
                kind: "activity_log",
                summary: `Credited ${Math.round(durationMs / 60000)}m to ${act.subtaskTitle}`,
                targetId: effortLogId,
                undone: false,
                canUndo: true,
              });
            }
          }
        } else if (act.type === "create_widget" && act.title) {
          const wId = await ctx.db.insert("spongyWidgets", {
            userId: args.userId,
            widgetType: act.widgetType || "tracker",
            title: act.title,
            scope: act.widgetScope === "pinned" ? "pinned" : "day",
            dayKey: act.widgetScope === "pinned" ? undefined : args.dayKey,
            pinToNormal: Boolean(act.pinToNormal),
            order: idx,
            configJson: act.widgetConfigJson || "{}",
            isHidden: false,
          });
          receiptItems.push({
            id: rId,
            kind: "widget",
            summary: `Created widget: ${act.title}`,
            targetId: wId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "save_memory" && act.memoryKey && act.memoryValue) {
          const validKinds = new Set([
            "wake_baseline",
            "sleep_cutoff",
            "rest_day",
            "priority",
            "rule",
            "preference",
            "fact",
          ]);
          const kind = (
            act.memoryKind && validKinds.has(act.memoryKind) ? act.memoryKind : "fact"
          ) as any;
          const existingMem = await ctx.db
            .query("spongyMemories")
            .withIndex("by_user_key", (q) =>
              q.eq("userId", args.userId).eq("key", act.memoryKey!)
            )
            .first();
          let mId: Id<"spongyMemories">;
          if (existingMem) {
            await ctx.db.patch(existingMem._id, {
              kind,
              value: act.memoryValue,
              source: "conversation",
              isUserConfirmed: true,
              updatedAt: args.recordedAt,
            });
            mId = existingMem._id;
          } else {
            mId = await ctx.db.insert("spongyMemories", {
              userId: args.userId,
              kind,
              key: act.memoryKey,
              value: act.memoryValue,
              source: "conversation",
              isUserConfirmed: true,
              updatedAt: args.recordedAt,
            });
          }
          receiptItems.push({
            id: rId,
            kind: "memory",
            summary: `Remembered: ${act.memoryKey} = ${act.memoryValue}`,
            targetId: mId,
            undone: false,
            canUndo: !existingMem,
          });
        }
      } catch (e) {
        console.warn("Skipped invalid Spongy action:", act.type, e);
      }
      if (receiptItems.length === receiptCountBefore) {
        const actionFailureSummary =
          failureReason ??
          (isArTranscript
            ? `تعذر تنفيذ "${act.type}" (إجراء غير مدعوم أو الهدف غير موجود).`
            : `Could not apply "${act.type}" (unsupported action or missing target).`);
        receiptItems.push({
          id: rId,
          kind: "action_failed",
          summary: actionFailureSummary,
          undone: false,
          canUndo: false,
        });
      }
    }

    if (args.precomputedReceipts && args.precomputedReceipts.length > 0) {
      for (const pr of args.precomputedReceipts) {
        receiptItems.push(pr);
      }
    }

    // Enrich every receipt item with panel routing metadata for Jarvis Dispatch HUD
    for (const item of receiptItems) {
      if (item.targetPanel && item.panelLabel) continue;
      if (item.kind === "activity_log" || item.kind === "activity_log_update" || item.kind === "activity_log_deleted") {
        item.targetPanel = "timeline";
        item.panelLabel = "Timeline";
        if (!item.targetDayKey) item.targetDayKey = args.dayKey;
        if (item.targetId) {
          try {
            const lid = ctx.db.normalizeId("activityLogs", item.targetId);
            const logDoc = lid ? await ctx.db.get(lid) : null;
            if (logDoc) {
              item.targetDayKey = logDoc.dayKey;
              if (typeof logDoc.startTime === "number") item.targetTimeMs = logDoc.startTime;
            }
          } catch {}
        }
      } else if (
        item.kind === "todo" ||
        item.kind === "todo_created" ||
        item.kind === "todo_updated" ||
        item.kind === "todo_deleted" ||
        item.kind === "timer_started" ||
        item.kind === "timer_paused" ||
        item.kind === "timer_reset" ||
        item.kind === "subtask_created" ||
        item.kind === "checklist_created" ||
        item.kind === "home_checklist_created" ||
        item.kind === "overtime_bridge"
      ) {
        item.targetPanel = "planner";
        item.panelLabel = "Planner & Tasks";
        item.targetDayKey = args.dayKey;
        if (item.targetId && item.kind !== "checklist_created") {
          try {
            const tid = ctx.db.normalizeId("todos", item.targetId);
            const todoDoc = tid ? await ctx.db.get(tid) : null;
            if (todoDoc) {
              if (typeof todoDoc.dueDate === "number") item.targetTimeMs = todoDoc.dueDate;
              else if (typeof todoDoc.date === "number") item.targetTimeMs = todoDoc.date;
            }
          } catch {}
        }
      } else if (item.kind === "reminder_created" || item.kind === "event_created") {
        item.targetPanel = "planner";
        item.panelLabel = item.kind === "event_created" ? "Events" : "Reminders";
        item.targetDayKey = args.dayKey;
        if (item.targetId) {
          try {
            const tid = ctx.db.normalizeId("todos", item.targetId);
            const remDoc = tid ? await ctx.db.get(tid) : null;
            if (remDoc && typeof remDoc.dueDate === "number") item.targetTimeMs = remDoc.dueDate;
          } catch {}
        }
      } else if (
        item.kind === "note_created" ||
        item.kind === "note_updated" ||
        item.kind === "note_deleted" ||
        item.kind === "note_summarized" ||
        item.kind === "note_tasks_extracted"
      ) {
        item.targetPanel = "notes";
        item.panelLabel = "Notes";
      } else if (
        item.kind === "goal_created" ||
        item.kind === "goal_updated" ||
        item.kind === "goal_deleted" ||
        item.kind === "goal_completed" ||
        item.kind === "goal_milestone" ||
        item.kind === "milestone_toggled" ||
        item.kind === "achievement_created" ||
        item.kind === "goal_blueprint_created"
      ) {
        item.targetPanel = "goals";
        item.panelLabel = "Goals";
      } else if (
        item.kind === "category_created" ||
        item.kind === "subcategory_created" ||
        item.kind === "project_created" ||
        item.kind === "space_updated" ||
        item.kind === "space_deleted" ||
        item.kind === "resource_created" ||
        item.kind === "project_checklist_created" ||
        item.kind === "list_item_created"
      ) {
        item.targetPanel = "spaces";
        item.panelLabel = "Spaces";
      } else if (item.kind === "widget" || item.kind === "widget_hidden" || item.kind === "widget_updated") {
        item.targetPanel = "widgets";
        item.panelLabel = "Widgets";
      } else if (item.kind === "memory" || item.kind === "memory_deleted") {
        item.targetPanel = "memory";
        item.panelLabel = "Memory";
      } else if (item.kind === "day_session" || item.kind === "day_mode" || item.kind === "settings_updated") {
        item.targetPanel = "streak";
        item.panelLabel = item.kind === "settings_updated" ? "Settings" : "Day Control";
        item.targetDayKey = args.dayKey;
      }
    }

    const failedActions = receiptItems.filter((item) => item.kind === "action_failed").length;
    const totalRequested = args.actions.length + (args.precomputedReceipts?.length ?? 0);
    const successfulActions = Math.max(0, totalRequested - failedActions);
    const finalReply =
      failedActions > 0
        ? `${
            /[\u0600-\u06FF]/.test(args.transcript)
              ? `تم تنفيذ ${successfulActions} تغيير(ات)، وتعذر تنفيذ ${failedActions}؛ راجع الإيصال للتفاصيل.`
              : `Applied ${successfulActions} requested change(s), but couldn't apply ${failedActions}; see the receipt for details.`
          }`
        : args.reply;

    const spongyMsgId = await ctx.db.insert("spongyMessages", {
      userId: args.userId,
      dayKey: args.dayKey,
      role: "spongy",
      text: finalReply,
      transcript: args.transcript,
      recordedAt: args.recordedAt + 1,
      syncStatus: "applied",
      receiptItems,
      suggestedLinks: (args.suggestedLinks || []).map((s) => ({
        ...s,
        resolved: false,
      })),
      overlapChoice,
    });

    return {
      messageId: spongyMsgId,
      reply: finalReply,
      receiptItems,
      suggestedLinks: args.suggestedLinks || [],
      overlapChoice,
      clientEffects,
    };
  },
});

export const createSpaceBlueprintCommit = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    categoryName: v.string(),
    categoryIcon: v.optional(v.string()),
    categoryColor: v.optional(v.string()),
    subCategoryName: v.optional(v.string()),
    projectName: v.optional(v.string()),
    projectDescription: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const color = args.categoryColor || "#defef9";
    const categoryId = await ctx.db.insert("projectCategories", {
      userId: args.userId,
      name: args.categoryName,
      icon: args.categoryIcon || "layers-outline",
      color,
    });

    let subCategoryId: Id<"projectSubCategories"> | undefined;
    if (args.subCategoryName?.trim()) {
      subCategoryId = await ctx.db.insert("projectSubCategories", {
        userId: args.userId,
        categoryId,
        name: args.subCategoryName.trim(),
        icon: "folder-open-outline",
        color,
      });
    }

    let projectId: Id<"projects"> | undefined;
    if (args.projectName?.trim()) {
      projectId = await ctx.db.insert("projects", {
        userId: args.userId,
        categoryId,
        subCategoryId,
        name: args.projectName.trim(),
        description: args.projectDescription,
        color,
        icon: "rocket-outline",
        status: "active",
      });
    }

    return { categoryId, subCategoryId, projectId };
  },
});

// ─── Phase 2: Passive Signal Logging & Planner / Insights Queries ─────────────

export async function insertPassiveActivityLog(
  ctx: MutationCtx,
  args: {
    userId: Id<"users"> | string;
    dayKey: string;
    title: string;
    bucket: "planned_focus" | "reactive_work" | "rest" | "drift";
    actor?: "spongy" | "goals" | "spaces" | "streak" | "user";
    durationMs: number;
    startTime?: number;
    endTime?: number;
    isFuzzyDuration: boolean;
    localId: string;
    linkedTodoId?: Id<"todos">;
    linkedProjectId?: Id<"projects">;
    linkedCategoryId?: Id<"projectCategories">;
    linkedSubCategoryId?: Id<"projectSubCategories">;
    linkedGoalId?: Id<"yearlyGoals">;
    linkStatus?: "none" | "suggested" | "confirmed" | "explicit";
  }
): Promise<Id<"activityLogs">> {
  return await insertWithLocalId(ctx, "activityLogs", args.localId, {
    userId: args.userId,
    dayKey: args.dayKey,
    title: args.title,
    bucket: args.bucket,
    actor: args.actor ?? "user",
    startTime: args.startTime,
    endTime: args.endTime,
    durationMs: Math.max(60000, args.durationMs),
    isFuzzyDuration: args.isFuzzyDuration,
    source: "auto_app",
    linkedTodoId: args.linkedTodoId,
    linkedProjectId: args.linkedProjectId,
    linkedCategoryId: args.linkedCategoryId,
    linkedSubCategoryId: args.linkedSubCategoryId,
    linkedGoalId: args.linkedGoalId,
    linkStatus: args.linkStatus ?? "none",
    isDeleted: false,
  });
}

export const recordPassiveSignal = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
    title: v.string(),
    bucket: bucketValidator,
    actor: v.optional(actorValidator),
    durationMs: v.number(),
    startTime: v.optional(v.number()),
    endTime: v.optional(v.number()),
    isFuzzyDuration: v.boolean(),
    localId: v.string(),
    linkedTodoId: v.optional(v.id("todos")),
    linkedProjectId: v.optional(v.id("projects")),
    linkedCategoryId: v.optional(v.id("projectCategories")),
    linkedSubCategoryId: v.optional(v.id("projectSubCategories")),
    linkedGoalId: v.optional(v.id("yearlyGoals")),
    linkStatus: v.optional(
      v.union(
        v.literal("none"),
        v.literal("suggested"),
        v.literal("confirmed"),
        v.literal("explicit")
      )
    ),
  },
  handler: async (ctx, args) => {
    const logId = await insertPassiveActivityLog(ctx, {
      userId: args.userId,
      dayKey: args.dayKey,
      title: args.title,
      bucket: args.bucket,
      actor: args.actor ?? "user",
      durationMs: args.durationMs,
      startTime: args.startTime,
      endTime: args.endTime,
      isFuzzyDuration: args.isFuzzyDuration,
      localId: args.localId,
      linkedTodoId: args.linkedTodoId,
      linkedProjectId: args.linkedProjectId,
      linkedCategoryId: args.linkedCategoryId,
      linkedSubCategoryId: args.linkedSubCategoryId,
      linkedGoalId: args.linkedGoalId,
      linkStatus: args.linkStatus,
    });
    return { logId };
  },
});

export const getDayActivityTimeline = query({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKey: v.string(),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByDay(ctx, args.userId, args.dayKey);

    const rawLogs = await ctx.db
      .query("activityLogs")
      .withIndex("by_user_dayKey", (q) =>
        q.eq("userId", args.userId).eq("dayKey", args.dayKey)
      )
      .take(250);

    const logs = rawLogs.filter((l) => !l.isDeleted);

    const timedBlocks = logs
      .filter(
        (l) =>
          !l.isFuzzyDuration &&
          typeof l.startTime === "number" &&
          typeof l.endTime === "number" &&
          l.endTime > l.startTime
      )
      .sort((a, b) => (a.startTime ?? 0) - (b.startTime ?? 0));

    const fuzzyBlocks = logs.filter(
      (l) =>
        l.isFuzzyDuration ||
        typeof l.startTime !== "number" ||
        typeof l.endTime !== "number" ||
        l.endTime <= l.startTime
    );

    const laneMap = new Map<string, Doc<"activityLogs">[]>();
    for (const log of timedBlocks) {
      if (!log.parallelLaneGroupId) continue;
      const existing = laneMap.get(log.parallelLaneGroupId) || [];
      existing.push(log);
      laneMap.set(log.parallelLaneGroupId, existing);
    }
    const parallelLanes = Array.from(laneMap.entries()).map(([groupId, items]) => ({
      groupId,
      items,
    }));

    const bucketTotals = {
      planned_focus: 0,
      reactive_work: 0,
      rest: 0,
      drift: 0,
      effortTotalMs: 0,
      wallClockMs: computeWallClockMs(logs),
    };

    for (const log of logs) {
      const dur = Math.max(0, log.durationMs || 0);
      bucketTotals[log.bucket] += dur;
      bucketTotals.effortTotalMs += dur;
    }

    return {
      session: session ?? null,
      logs,
      timedBlocks,
      fuzzyBlocks,
      parallelLanes,
      bucketTotals,
    };
  },
});

export const getRangeBucketSummary = query({
  args: {
    userId: v.union(v.id("users"), v.string()),
    dayKeys: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const keySet = new Set(args.dayKeys);

    const sessions = await ctx.db
      .query("daySessions")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(180);

    const sessionMap = new Map<string, Doc<"daySessions">>();
    for (const s of sessions) {
      if (keySet.has(s.dayKey)) sessionMap.set(s.dayKey, s);
    }

    const rawLogs = await ctx.db
      .query("activityLogs")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(1000);

    const logsByDay = new Map<string, Doc<"activityLogs">[]>();
    for (const l of rawLogs) {
      if (l.isDeleted || !keySet.has(l.dayKey)) continue;
      const list = logsByDay.get(l.dayKey) || [];
      list.push(l);
      logsByDay.set(l.dayKey, list);
    }

    const perDay = args.dayKeys.map((dayKey) => {
      const session = sessionMap.get(dayKey);
      const mode = session?.mode ?? "normal";
      const isDayOff = mode === "day_off_planned" || mode === "day_off_unplanned";
      const dayLogs = logsByDay.get(dayKey) || [];

      let planned_focus = 0;
      let reactive_work = 0;
      let rest = 0;
      let drift = 0;
      let effortTotalMs = 0;

      for (const l of dayLogs) {
        const d = Math.max(0, l.durationMs || 0);
        if (l.bucket === "planned_focus") planned_focus += d;
        else if (l.bucket === "reactive_work") reactive_work += d;
        else if (l.bucket === "rest") rest += d;
        else if (l.bucket === "drift") drift += d;
        effortTotalMs += d;
      }

      return {
        dayKey,
        mode,
        isDayOff,
        planned_focus,
        reactive_work,
        rest,
        drift,
        effortTotalMs,
        wallClockMs: computeWallClockMs(dayLogs),
      };
    });

    const totals = {
      planned_focus: 0,
      reactive_work: 0,
      rest: 0,
      drift: 0,
      effortTotalMs: 0,
      wallClockMs: 0,
    };

    let daysOffExcluded = 0;
    let activeDaysCount = 0;

    for (const d of perDay) {
      if (d.isDayOff) {
        daysOffExcluded += 1;
        continue;
      }
      activeDaysCount += 1;
      totals.planned_focus += d.planned_focus;
      totals.reactive_work += d.reactive_work;
      totals.rest += d.rest;
      totals.drift += d.drift;
      totals.effortTotalMs += d.effortTotalMs;
      totals.wallClockMs += d.wallClockMs;
    }

    const divisor = Math.max(1, activeDaysCount);
    const fairDailyAverages = {
      planned_focus: Math.round(totals.planned_focus / divisor),
      reactive_work: Math.round(totals.reactive_work / divisor),
      rest: Math.round(totals.rest / divisor),
      drift: Math.round(totals.drift / divisor),
      effortTotalMs: Math.round(totals.effortTotalMs / divisor),
      wallClockMs: Math.round(totals.wallClockMs / divisor),
    };

    return {
      perDay,
      totals,
      activeDaysCount,
      daysOffExcluded,
      fairDailyAverages,
    };
  },
});
