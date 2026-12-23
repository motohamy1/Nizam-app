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
    const companionEnabled = companionEnabledMem ? companionEnabledMem.value !== "false" : true;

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
        .take(30)
    ).filter((l) => !l.isDeleted);

    const allTodos = await ctx.db
      .query("todos")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .take(50);

    const taskCandidates = allTodos.filter((t) => !t.parentId && (!t.type || t.type === "task"));
    const activeFirst = [
      ...taskCandidates.filter((t) => (t.status || "not_started") !== "done"),
      ...taskCandidates.filter((t) => t.status === "done"),
    ];

    const tasks = activeFirst
      .slice(0, 20)
      .map((t) => {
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
        if (t.timerStartTime) entry.timerStartTime = t.timerStartTime;
        if (t.projectId) entry.projectId = t.projectId;
        if (t.categoryId) entry.categoryId = t.categoryId;
        if (t.goalId) entry.goalId = t.goalId;
        return entry;
      });

    const reminders = allTodos
      .filter(
        (t) =>
          t.type === "reminder" ||
          t.type === "meeting" ||
          t.type === "appointment"
      )
      .slice(0, 12)
      .map((r) => ({
        _id: r._id,
        text: r.text,
        status: r.status || "not_started",
        ...(r.dueDate ? { dueDate: r.dueDate } : {}),
        ...(r.repeatPeriod ? { repeatPeriod: r.repeatPeriod } : {}),
      }));

    const notes = allTodos
      .filter((t) => t.type === "note")
      .slice(0, 8)
      .map((n) => ({
        _id: n._id,
        text: n.text,
        ...(n.hashtags?.length ? { hashtags: n.hashtags } : {}),
      }));

    const goals = await ctx.db
      .query("yearlyGoals")
      .withIndex("by_user_year", (q) => q.eq("userId", args.userId))
      .take(25);

    const categories = await ctx.db
      .query("projectCategories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(20);

    const subCategories = await ctx.db
      .query("projectSubCategories")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(25);

    const projects = await ctx.db
      .query("projects")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(30);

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
      .take(6);

    const [cy, cm, cd] = args.dayKey.split("-").map(Number);
    const dayStartLocal = new Date(cy, (cm || 1) - 1, cd || 1, 0, 0, 0, 0).getTime();
    const catchUpCandidates = allTodos
      .filter((t) => {
        if (t.parentId || (t.type && t.type !== "task")) return false;
        if ((t.status || "not_started") === "done") return false;
        const refTs = t.dueDate ?? t.date;
        if (typeof refTs !== "number") return false;
        return refTs < Date.now() - 5 * 60000 && refTs >= dayStartLocal - 86400000;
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
      ...(reminders.length ? { reminders } : {}),
      ...(notes.length ? { notes } : {}),
      ...(goals.length
        ? {
            goals: goals.map((g) => ({
              _id: g._id,
              text: g.text,
              year: g.year,
              ...(g.month ? { month: g.month } : {}),
              isCompleted: Boolean(g.isCompleted),
              ...(g.milestones?.length ? { milestones: g.milestones } : {}),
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
              ...(p.status ? { status: p.status } : {}),
            })),
          }
        : {}),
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
      ...(recentMsgs.length
        ? {
            recentMessages: recentMsgs.reverse().map((m) => ({
              role: m.role,
              text: (m.transcript || m.text || "").slice(0, 200),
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
  timeZoneOffsetMins?: number
): Promise<{ shiftedCount: number; shiftedIds: Id<"todos">[]; nextDayKey: string }> {
  const todayStart = dayKeyStartUtcMs(dayKey, timeZoneOffsetMins);
  const tomorrowStart = todayStart + 86400000;
  const nextDayKey = getNextDayKey(dayKey);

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
      date: tomorrowStart + 9 * 3600000,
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

export const undoReceiptItem = mutation({
  args: {
    messageId: v.id("spongyMessages"),
    receiptItemId: v.string(),
  },
  handler: async (ctx, args) => {
    const msg = await ctx.db.get(args.messageId);
    if (!msg?.receiptItems) return { success: false };

    const item = msg.receiptItems.find((r) => r.id === args.receiptItemId);
    if (!item || item.undone || !item.canUndo) return { success: false };

    if (item.targetId) {
      try {
        if (item.kind === "activity_log") {
          await ctx.db.patch(item.targetId as Id<"activityLogs">, { isDeleted: true });
        } else if (item.kind === "activity_log_deleted") {
          await ctx.db.patch(item.targetId as Id<"activityLogs">, { isDeleted: false });
        } else if (item.kind === "todo") {
          await ctx.db.patch(item.targetId as Id<"todos">, { status: "not_started", completedAt: undefined });
        } else if (item.kind === "timer_started") {
          await ctx.db.patch(item.targetId as Id<"todos">, { status: "paused", timerStartTime: undefined });
        } else if (
          item.kind === "todo_created" ||
          item.kind === "reminder_created" ||
          item.kind === "note_created" ||
          item.kind === "subtask_created"
        ) {
          await ctx.db.delete(item.targetId as Id<"todos">);
        } else if (item.kind === "checklist_created") {
          await ctx.db.delete(item.targetId as Id<"taskChecklists">);
        } else if (item.kind === "goal_created") {
          await ctx.db.delete(item.targetId as Id<"yearlyGoals">);
        } else if (item.kind === "goal_completed") {
          await ctx.db.patch(item.targetId as Id<"yearlyGoals">, { isCompleted: false });
        } else if (item.kind === "project_created") {
          await ctx.db.delete(item.targetId as Id<"projects">);
        } else if (item.kind === "category_created") {
          await ctx.db.delete(item.targetId as Id<"projectCategories">);
        } else if (item.kind === "subcategory_created") {
          await ctx.db.delete(item.targetId as Id<"projectSubCategories">);
        } else if (item.kind === "widget") {
          await ctx.db.patch(item.targetId as Id<"spongyWidgets">, { isHidden: true });
        } else if (item.kind === "widget_hidden") {
          await ctx.db.patch(item.targetId as Id<"spongyWidgets">, { isHidden: false });
        } else if (item.kind === "memory") {
          await ctx.db.delete(item.targetId as Id<"spongyMemories">);
        }
      } catch (e) {
        console.warn("undoReceiptItem target rollback warning:", e);
      }
    }

    const updated = msg.receiptItems.map((r) =>
      r.id === args.receiptItemId ? { ...r, undone: true } : r
    );
    await ctx.db.patch(msg._id, { receiptItems: updated });
    return { success: true };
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
        milestoneId: v.optional(v.string()),
        milestoneText: v.optional(v.string()),
        milestones: v.optional(v.array(v.string())),
        color: v.optional(v.string()),
        icon: v.optional(v.string()),
        route: v.optional(v.string()),
        homeMode: v.optional(v.string()),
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

    const receiptItems: Array<{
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
    }> = [];

    const clientEffects: Array<{
      type: string;
      taskId?: string;
      title?: string;
      dueDate?: number;
      durationMs?: number;
      repeatPeriod?: string;
      repeatCount?: number;
      route?: string;
      homeMode?: string;
    }> = [];

    let overlapChoice:
      | { newLogId: string; existingLogId: string; resolvedMode?: "trim" | "keep_both" }
      | undefined;

    const validBuckets = new Set(["planned_focus", "reactive_work", "rest", "drift"]);
    const session = await getOrCreateSession(ctx, args.userId, args.dayKey);
    let idx = 0;

    for (const act of args.actions) {
      idx++;
      const rId = `r_${idx}_${undoBatchId}`;
      const receiptCountBefore = receiptItems.length;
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
          const bucket = (
            act.bucket && validBuckets.has(act.bucket) ? act.bucket : "planned_focus"
          ) as "planned_focus" | "reactive_work" | "rest" | "drift";
          const durationMs = Math.max(60000, act.durationMs ?? 30 * 60000);
          const isFuzzy = act.isFuzzyDuration ?? !(act.startTime && act.endTime);

          if (!session.startedAt) {
            const wakeMins = session.wakeBaselineMins ?? 8 * 60;
            const nowMins = computeLocalMinutesFromTimestamp(
              act.startTime ?? args.recordedAt,
              args.timeZoneOffsetMins
            );
            const shouldCheckGap = nowMins - wakeMins > 60;
            const gapFromMs =
              dayKeyStartUtcMs(args.dayKey, args.timeZoneOffsetMins) +
              wakeMins * 60000;
            await ctx.db.patch(session._id, {
              startedAt: act.startTime ?? args.recordedAt,
              startSource: "implicit",
              morningGapStatus: shouldCheckGap ? "pending" : "none",
              morningGapFromMs: shouldCheckGap ? gapFromMs : undefined,
              morningGapToMs: shouldCheckGap
                ? act.startTime ?? args.recordedAt
                : undefined,
            });
          }

          if (act.carveOutFromLogId) {
            try {
              const parent = await ctx.db.get(act.carveOutFromLogId as Id<"activityLogs">);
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
            } catch {}
          }

          // Check overlaps if exact clock times supplied
          let existingOverlapId: string | undefined;
          if (!isFuzzy && !act.parallel && !act.carveOutFromLogId && act.startTime && act.endTime) {
            const existingLogs = await ctx.db
              .query("activityLogs")
              .withIndex("by_user_dayKey", (q) =>
                q.eq("userId", args.userId).eq("dayKey", args.dayKey)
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

          const logId = await ctx.db.insert("activityLogs", {
            userId: args.userId,
            dayKey: args.dayKey,
            title: act.title || "Logged activity",
            bucket,
            actor: "spongy",
            startTime: act.startTime,
            endTime: act.endTime,
            durationMs,
            isFuzzyDuration: isFuzzy,
            parallelLaneGroupId: act.parallel ? `lane_${undoBatchId}` : undefined,
            parentEnvelopeId: act.carveOutFromLogId
              ? (act.carveOutFromLogId as Id<"activityLogs">)
              : undefined,
            source: args.audioStorageId ? "voice" : "chat",
            linkedTodoId: act.todoId ? (act.todoId as Id<"todos">) : undefined,
            linkedProjectId: act.linkedProjectId
              ? (act.linkedProjectId as Id<"projects">)
              : undefined,
            linkedGoalId: act.linkedGoalId
              ? (act.linkedGoalId as Id<"yearlyGoals">)
              : undefined,
            linkStatus:
              act.linkStatus === "explicit" || act.linkStatus === "suggested"
                ? act.linkStatus
                : "none",
            undoBatchId,
            isDeleted: false,
          });

          // Do NOT mirror retroactive/break/drift logs into `todos` — that
          // clutters forward-looking checklists. `DayTimelineSchedule` renders
          // `activityLogs` directly across Spongy, Normal Home, and Planner.
          // Only mark an existing planned todo as done when explicitly requested.
          if (act.todoId && act.markTodoDone) {
            const todo = await ctx.db.get(act.todoId as Id<"todos">);
            if (todo) {
              await ctx.db.patch(todo._id, {
                status: "done",
                completedAt: act.endTime ?? args.recordedAt,
                actualDurationMs: durationMs,
                originDayKey: args.dayKey,
                timerStartTime: undefined,
              });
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
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_log" && act.logId) {
          const existingLog = await ctx.db.get(act.logId as Id<"activityLogs">);
          if (existingLog && !existingLog.isDeleted) {
            const patch: Partial<Doc<"activityLogs">> = {};
            if (act.title !== undefined) patch.title = act.title;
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
            await ctx.db.patch(existingLog._id, patch);
            const nextMins = Math.round(
              (patch.durationMs ?? existingLog.durationMs) / 60000
            );
            receiptItems.push({
              id: rId,
              kind: "activity_log_update",
              summary: `Updated ${existingLog.title} → ${nextMins}m`,
              targetId: existingLog._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "create_todo" && act.title) {
          const isImmediate = Boolean(act.startImmediately);
          const durationMs = act.durationMs;
          const newTodoId = await ctx.db.insert("todos", {
            userId: args.userId,
            text: act.title,
            description: act.description,
            type: "task",
            status: isImmediate ? "in_progress" : "not_started",
            priority: act.priority,
            date: act.scheduledDate ?? args.recordedAt,
            dueDate: act.dueDate,
            originDayKey: args.dayKey,
            timerDuration: durationMs,
            timerDirection: act.timerDirection === "up" ? "up" : durationMs ? "down" : undefined,
            timerStartTime: isImmediate ? args.recordedAt : undefined,
            timerFirstStartTime: isImmediate ? args.recordedAt : undefined,
            projectId: act.linkedProjectId,
            categoryId: act.linkedCategoryId
              ? (act.linkedCategoryId as Id<"projectCategories">)
              : undefined,
            subCategoryId: act.linkedSubCategoryId
              ? (act.linkedSubCategoryId as Id<"projectSubCategories">)
              : undefined,
            goalId: act.linkedGoalId
              ? (act.linkedGoalId as Id<"yearlyGoals">)
              : undefined,
            hashtags: act.hashtags,
          });
          if (isImmediate && durationMs && act.timerDirection !== "up") {
            clientEffects.push({
              type: "schedule_timer",
              taskId: newTodoId,
              title: act.title,
              durationMs,
            });
          }
          receiptItems.push({
            id: rId,
            kind: "todo_created",
            summary: isImmediate
              ? `Created & started task: ${act.title}`
              : `Created task: ${act.title}`,
            targetId: newTodoId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_todo" && act.todoId) {
          const todo = await ctx.db.get(act.todoId as Id<"todos">);
          if (todo) {
            const patch: Partial<Doc<"todos">> = {};
            if (act.title !== undefined) patch.text = act.title;
            if (act.description !== undefined) patch.description = act.description;
            if (act.priority !== undefined) patch.priority = act.priority;
            if (typeof act.scheduledDate === "number") patch.date = act.scheduledDate;
            if (typeof act.dueDate === "number") patch.dueDate = act.dueDate;
            if (typeof act.durationMs === "number") patch.timerDuration = act.durationMs;
            if (act.linkedProjectId !== undefined) patch.projectId = act.linkedProjectId;
            if (act.linkedCategoryId !== undefined) {
              patch.categoryId = act.linkedCategoryId as Id<"projectCategories">;
            }
            if (act.linkedGoalId !== undefined) {
              patch.goalId = act.linkedGoalId as Id<"yearlyGoals">;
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
                patch.completedAt = args.recordedAt;
                patch.timerStartTime = undefined;
              }
            }
            await ctx.db.patch(todo._id, patch);
            receiptItems.push({
              id: rId,
              kind: "todo_updated",
              summary: `Updated task: ${act.title || todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "delete_todo" && act.todoId) {
          const todo = await ctx.db.get(act.todoId as Id<"todos">);
          if (todo) {
            await ctx.db.delete(todo._id);
            clientEffects.push({ type: "cancel_timer", taskId: todo._id });
            receiptItems.push({
              id: rId,
              kind: "todo_deleted",
              summary: `Deleted task: ${todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "start_timer" && act.todoId) {
          const todo = await ctx.db.get(act.todoId as Id<"todos">);
          if (todo) {
            // Pause any other currently running timer so only one focus session runs
            const otherTodos = await ctx.db
              .query("todos")
              .withIndex("by_user", (q) => q.eq("userId", args.userId))
              .take(80);
            for (const other of otherTodos) {
              if (
                other._id !== todo._id &&
                other.status === "in_progress" &&
                other.timerStartTime
              ) {
                const elapsed = Math.max(0, args.recordedAt - other.timerStartTime);
                const pauseVal =
                  other.timerDirection === "up"
                    ? elapsed
                    : Math.max(0, (other.timerDuration || 0) - elapsed);
                await ctx.db.patch(other._id, {
                  status: "paused",
                  timeLeftAtPause: pauseVal,
                });
                clientEffects.push({ type: "cancel_timer", taskId: other._id });
              }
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
          }
        } else if (act.type === "pause_timer" && act.todoId) {
          const todo = await ctx.db.get(act.todoId as Id<"todos">);
          if (todo && todo.status === "in_progress" && todo.timerStartTime) {
            const elapsed = Math.max(0, args.recordedAt - todo.timerStartTime);
            const pauseVal =
              todo.timerDirection === "up"
                ? elapsed
                : Math.max(0, (todo.timerDuration || 0) - elapsed);
            await ctx.db.patch(todo._id, {
              status: "paused",
              timeLeftAtPause: pauseVal,
            });
            clientEffects.push({ type: "cancel_timer", taskId: todo._id });
            receiptItems.push({
              id: rId,
              kind: "timer_paused",
              summary: `Paused timer: ${todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "reset_timer" && act.todoId) {
          const todo = await ctx.db.get(act.todoId as Id<"todos">);
          if (todo) {
            await ctx.db.patch(todo._id, {
              status: "not_started",
              timerStartTime: undefined,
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
          }
        } else if (act.type === "shift_tasks_to_tomorrow") {
          const shifted = await shiftFlexibleTasksHelper(
            ctx,
            args.userId,
            args.dayKey,
            args.timeZoneOffsetMins
          );
          receiptItems.push({
            id: rId,
            kind: "tasks_shifted",
            summary: `Shifted ${shifted.shiftedCount} flexible task(s) to ${shifted.nextDayKey}`,
            undone: false,
            canUndo: false,
          });
        } else if (act.type === "add_subtask" && act.todoId && (act.subtaskTitle || act.title)) {
          const parent = await ctx.db.get(act.todoId as Id<"todos">);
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
            receiptItems.push({
              id: rId,
              kind: "subtask_created",
              summary: `Added subtask "${subTitle}" under ${parent.text}`,
              targetId: subId,
              undone: false,
              canUndo: true,
            });
          }
        } else if (act.type === "add_task_checklist" && act.todoId && (act.checklistText || act.title)) {
          const parent = await ctx.db.get(act.todoId as Id<"todos">);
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
        } else if (act.type === "delete_log" && act.logId) {
          const existingLog = await ctx.db.get(act.logId as Id<"activityLogs">);
          if (existingLog && !existingLog.isDeleted) {
            await ctx.db.patch(existingLog._id, { isDeleted: true });
            receiptItems.push({
              id: rId,
              kind: "activity_log_deleted",
              summary: `Deleted log: ${existingLog.title}`,
              targetId: existingLog._id,
              undone: false,
              canUndo: true,
            });
          }
        } else if (act.type === "create_reminder" && act.title) {
          const dueMs = act.dueDate ?? act.startTime ?? args.recordedAt + 30 * 60000;
          const remId = await ctx.db.insert("todos", {
            userId: args.userId,
            text: act.title,
            description: act.description,
            type: "reminder",
            status: "not_started",
            date: dueMs,
            dueDate: dueMs,
            repeatPeriod: act.repeatPeriod,
            repeatCount: act.repeatCount,
            originDayKey: args.dayKey,
          });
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
            kind: "reminder_created",
            summary: `Set reminder: ${act.title}`,
            targetId: remId,
            undone: false,
            canUndo: true,
          });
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
            projectId: act.linkedProjectId,
            goalId: act.linkedGoalId ? (act.linkedGoalId as Id<"yearlyGoals">) : undefined,
          });
          receiptItems.push({
            id: rId,
            kind: "note_created",
            summary: `Saved note: ${noteTitle}`,
            targetId: noteId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "create_goal" && act.title) {
          const nowDate = new Date(args.recordedAt);
          const year = act.goalYear ?? nowDate.getFullYear();
          const milestones = Array.isArray(act.milestones)
            ? act.milestones.map((m, mi) => ({
                id: `ms_${args.recordedAt}_${mi}`,
                text: m,
                isCompleted: false,
              }))
            : undefined;
          const gId = await ctx.db.insert("yearlyGoals", {
            userId: args.userId,
            year,
            month: act.goalMonth,
            text: act.title,
            description: act.description,
            color: act.color || "#e5f19d",
            icon: act.icon || "flag-outline",
            milestones,
            isCompleted: false,
            createdAt: args.recordedAt,
            projectId: act.linkedProjectId,
            categoryId: act.linkedCategoryId
              ? (act.linkedCategoryId as Id<"projectCategories">)
              : undefined,
          });
          receiptItems.push({
            id: rId,
            kind: "goal_created",
            summary: `Created goal: ${act.title}`,
            targetId: gId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "complete_goal" && act.goalId) {
          const goal = await ctx.db.get(act.goalId as Id<"yearlyGoals">);
          if (goal) {
            await ctx.db.patch(goal._id, { isCompleted: true });
            receiptItems.push({
              id: rId,
              kind: "goal_completed",
              summary: `Completed goal: ${goal.text}`,
              targetId: goal._id,
              undone: false,
              canUndo: true,
            });
          }
        } else if (act.type === "toggle_goal_milestone" && act.goalId) {
          const goal = await ctx.db.get(act.goalId as Id<"yearlyGoals">);
          if (goal) {
            const current = goal.milestones || [];
            let matched = false;
            const nextMilestones = current.map((m) => {
              if (
                (act.milestoneId && m.id === act.milestoneId) ||
                (act.milestoneText &&
                  m.text.toLowerCase().includes(act.milestoneText.toLowerCase()))
              ) {
                matched = true;
                return { ...m, isCompleted: !m.isCompleted };
              }
              return m;
            });
            if (!matched && act.milestoneText) {
              nextMilestones.push({
                id: `ms_${args.recordedAt}_${current.length}`,
                text: act.milestoneText,
                isCompleted: true,
              });
            }
            await ctx.db.patch(goal._id, { milestones: nextMilestones });
            receiptItems.push({
              id: rId,
              kind: "goal_milestone",
              summary: `Updated milestone on goal: ${goal.text}`,
              targetId: goal._id,
              undone: false,
              canUndo: false,
            });
          }
        } else if (act.type === "create_category" && act.title) {
          const catId = await ctx.db.insert("projectCategories", {
            userId: args.userId,
            name: act.title,
            icon: act.icon || "layers-outline",
            color: act.color || "#defef9",
            description: act.description,
            goalId: act.linkedGoalId ? (act.linkedGoalId as Id<"yearlyGoals">) : undefined,
          });
          receiptItems.push({
            id: rId,
            kind: "category_created",
            summary: `Created Space: ${act.title}`,
            targetId: catId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "create_subcategory" && act.title && act.linkedCategoryId) {
          const subCatId = await ctx.db.insert("projectSubCategories", {
            userId: args.userId,
            categoryId: act.linkedCategoryId as Id<"projectCategories">,
            name: act.title,
            icon: act.icon || "folder-open-outline",
            color: act.color || "#dbd4fd",
          });
          receiptItems.push({
            id: rId,
            kind: "subcategory_created",
            summary: `Created Sub-Space: ${act.title}`,
            targetId: subCatId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "create_project" && act.title) {
          const projId = await ctx.db.insert("projects", {
            userId: args.userId,
            name: act.title,
            description: act.description,
            color: act.color || "#dbd4fd",
            icon: act.icon || "rocket-outline",
            status: "active",
            categoryId: act.linkedCategoryId
              ? (act.linkedCategoryId as Id<"projectCategories">)
              : undefined,
            subCategoryId: act.linkedSubCategoryId
              ? (act.linkedSubCategoryId as Id<"projectSubCategories">)
              : undefined,
            goalId: act.linkedGoalId ? (act.linkedGoalId as Id<"yearlyGoals">) : undefined,
          });
          receiptItems.push({
            id: rId,
            kind: "project_created",
            summary: `Created project: ${act.title}`,
            targetId: projId,
            undone: false,
            canUndo: true,
          });
        } else if (act.type === "update_widget" && act.widgetId) {
          const w = await ctx.db.get(act.widgetId as Id<"spongyWidgets">);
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
        } else if (act.type === "delete_widget" && act.widgetId) {
          const w = await ctx.db.get(act.widgetId as Id<"spongyWidgets">);
          if (w) {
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
        } else if (act.type === "delete_memory" && (act.memoryId || act.memoryKey)) {
          let targetMem: Doc<"spongyMemories"> | null = null;
          if (act.memoryId) {
            targetMem = await ctx.db.get(act.memoryId as Id<"spongyMemories">);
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
        } else if (act.type === "navigate_app" && (act.route || act.homeMode)) {
          clientEffects.push({
            type: "navigate",
            route: act.route,
            homeMode: act.homeMode,
          });
          receiptItems.push({
            id: rId,
            kind: "navigation",
            summary: act.homeMode
              ? `Switched Home mode to ${act.homeMode}`
              : `Opened ${act.route}`,
            undone: false,
            canUndo: false,
          });
        } else if (act.type === "complete_todo" && act.todoId) {
          const todo = await ctx.db.get(act.todoId as Id<"todos">);
          if (todo) {
            const patch: Partial<Doc<"todos">> = {
              status: "done",
              completedAt: args.recordedAt,
              originDayKey: args.dayKey,
              timerStartTime: undefined,
            };
            // Anchor completion to the intended day so the task surfaces on the
            // correct day in the normal timeline (getEffectiveTaskDay uses date
            // before falling back to completedAt).
            if (typeof act.scheduledDate === "number") patch.date = act.scheduledDate;
            else if (typeof act.dueDate === "number") patch.date = act.dueDate;
            await ctx.db.patch(todo._id, patch);
            receiptItems.push({
              id: rId,
              kind: "todo",
              summary: `Completed task: ${todo.text}`,
              targetId: todo._id,
              undone: false,
              canUndo: true,
            });
          }
        } else if (act.type === "overtime_bridge" && act.todoId) {
          const todo = await ctx.db.get(act.todoId as Id<"todos">);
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
        } else if (act.type === "split_scope_explosion" && act.todoId && act.subtaskTitle) {
          const parent = await ctx.db.get(act.todoId as Id<"todos">);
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
        const actionFailureSummary = /[\u0600-\u06FF]/.test(args.transcript)
          ? `تعذر تنفيذ "${act.type}" (إجراء غير مدعوم أو الهدف غير موجود).`
          : `Could not apply "${act.type}" (unsupported action or missing target).`;
        receiptItems.push({
          id: rId,
          kind: "action_failed",
          summary: actionFailureSummary,
          undone: false,
          canUndo: false,
        });
      }
    }

    // Enrich every receipt item with panel routing metadata for Jarvis Dispatch HUD
    for (const item of receiptItems) {
      if (item.kind === "activity_log" || item.kind === "activity_log_update" || item.kind === "activity_log_deleted") {
        item.targetPanel = "timeline";
        item.panelLabel = "Timeline";
        item.targetDayKey = args.dayKey;
        if (item.targetId) {
          try {
            const logDoc = await ctx.db.get(item.targetId as Id<"activityLogs">);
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
        item.kind === "overtime_bridge"
      ) {
        item.targetPanel = "planner";
        item.panelLabel = "Planner & Tasks";
        item.targetDayKey = args.dayKey;
        if (item.targetId && item.kind !== "checklist_created") {
          try {
            const todoDoc = await ctx.db.get(item.targetId as Id<"todos">);
            if (todoDoc) {
              if (typeof todoDoc.dueDate === "number") item.targetTimeMs = todoDoc.dueDate;
              else if (typeof todoDoc.date === "number") item.targetTimeMs = todoDoc.date;
            }
          } catch {}
        }
      } else if (item.kind === "reminder_created") {
        item.targetPanel = "planner";
        item.panelLabel = "Reminders";
        item.targetDayKey = args.dayKey;
        if (item.targetId) {
          try {
            const remDoc = await ctx.db.get(item.targetId as Id<"todos">);
            if (remDoc && typeof remDoc.dueDate === "number") item.targetTimeMs = remDoc.dueDate;
          } catch {}
        }
      } else if (item.kind === "note_created") {
        item.targetPanel = "notes";
        item.panelLabel = "Notes";
      } else if (
        item.kind === "goal_created" ||
        item.kind === "goal_completed" ||
        item.kind === "milestone_toggled"
      ) {
        item.targetPanel = "goals";
        item.panelLabel = "Goals";
      } else if (
        item.kind === "category_created" ||
        item.kind === "subcategory_created" ||
        item.kind === "project_created"
      ) {
        item.targetPanel = "spaces";
        item.panelLabel = "Spaces";
      } else if (item.kind === "widget" || item.kind === "widget_hidden" || item.kind === "widget_updated") {
        item.targetPanel = "widgets";
        item.panelLabel = "Widgets";
      } else if (item.kind === "memory" || item.kind === "memory_deleted") {
        item.targetPanel = "memory";
        item.panelLabel = "Memory";
      } else if (item.kind === "day_session" || item.kind === "day_mode") {
        item.targetPanel = "streak";
        item.panelLabel = "Day Control";
        item.targetDayKey = args.dayKey;
      }
    }

    const failedActions = receiptItems.filter((item) => item.kind === "action_failed").length;
    const successfulActions = Math.max(0, args.actions.length - failedActions);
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
