import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const DEFAULT_QUIET_START = 23;
const DEFAULT_QUIET_END = 7;
const MAX_DAILY_PROACTIVE_NUDGES = 2;
const RECENT_ACTIVITY_SUPPRESS_MS = 3 * 60 * 60 * 1000;
const FOURTEEN_DAYS_MS = 14 * 86400000;
const TWO_DAYS_MS = 2 * 86400000;

export interface BehavioralProfile {
  hourlyScores: number[]; // length 24
  peakMorningHour: number;
  peakEveningHour: number;
  consecutiveIgnored: number;
  calmMode: boolean;
  nudgesSentToday: number;
  currentSuppressionReason: string | null;
  topTaskTitle: string | null;
  pendingTodayCount: number;
  streakDays: number;
  hasActiveTimer: boolean;
  sampleCount: number;
  recommendedCopy: {
    morningTitle: string;
    morningBody: string;
    eveningTitle: string;
    eveningBody: string;
  };
}

function toLocalHour(utcMs: number, tzOffsetMins: number): number {
  const local = new Date(utcMs - tzOffsetMins * 60000);
  return local.getUTCHours();
}

function toLocalDayKey(utcMs: number, tzOffsetMins: number): string {
  const local = new Date(utcMs - tzOffsetMins * 60000);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, "0");
  const d = String(local.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isInQuietHours(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

function composeCopy(args: {
  language: string;
  topTaskTitle: string | null;
  pendingTodayCount: number;
  streakDays: number;
}): {
  morningTitle: string;
  morningBody: string;
  eveningTitle: string;
  eveningBody: string;
} {
  const isAr = args.language === "ar";
  const top = args.topTaskTitle;
  const count = args.pendingTodayCount;
  const streak = args.streakDays;

  if (isAr) {
    const morningTitle = top ? `ابدأ بـ "${top}"` : "وقتك المثالي للتركيز";
    const morningBody =
      count > 1 && top
        ? `جلسة ٢٥ دقيقة تفتح يومك. لديك ${count} مهام قيد الانتظار.`
        : top
        ? "ابدأ بجلسة قصيرة وتابع تقدمك."
        : "حدد أهم مهمة واحدة اليوم وانطلق.";

    const eveningTitle =
      streak >= 2 ? `حافظ على سلسلتك (${streak} أيام)` : "مراجعة سريعة ليومك";
    const eveningBody =
      count > 0 && top
        ? `خطوة أخيرة مع "${top}" قبل إغلاق اليوم.`
        : count > 0
        ? `لا تزال لديك ${count} مهام متبقية. أنجز واحدة أو رحّلها بهدوء.`
        : "يوم هادئ؟ خطط لأولوية الغد في ٣٠ ثانية.";
    return { morningTitle, morningBody, eveningTitle, eveningBody };
  }

  const morningTitle = top ? `Ready for "${top}"?` : "Your peak focus window";
  const morningBody =
    count > 1 && top
      ? `One 25m session gets momentum rolling (${count} tasks waiting).`
      : top
      ? "Kick it off with a quick focus block."
      : "Pick one priority for today and start small.";

  const eveningTitle =
    streak >= 2 ? `Keep your ${streak}-day streak alive` : "Quick end-of-day check";
  const eveningBody =
    count > 0 && top
      ? `Finish "${top}" or move it to tomorrow cleanly.`
      : count > 0
      ? `${count} left on today's list — close one or reschedule.`
      : "Set tomorrow's #1 focus in 30 seconds.";
  return { morningTitle, morningBody, eveningTitle, eveningBody };
}

function computeStreakFromTodos(todos: any[], nowMs: number, tzOffsetMins: number): number {
  const doneDays = new Set<string>();
  for (const t of todos) {
    if (t.status === "done" && typeof t.completedAt === "number") {
      doneDays.add(toLocalDayKey(t.completedAt, tzOffsetMins));
    }
  }
  let streak = 0;
  let cursor = nowMs;
  if (!doneDays.has(toLocalDayKey(cursor, tzOffsetMins))) {
    cursor -= 86400000;
  }
  for (let i = 0; i < 60; i++) {
    const key = toLocalDayKey(cursor, tzOffsetMins);
    if (doneDays.has(key)) {
      streak++;
      cursor -= 86400000;
    } else {
      break;
    }
  }
  return streak;
}

async function computeUserBehavioralProfile(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users"> | string,
  nowMs: number,
  tzOffsetOverride?: number
): Promise<{
  profile: BehavioralProfile;
  user: any | null;
  dayKey: string;
  localHour: number;
  lastProactiveSentAt: number;
}> {
  const normalizedUserId =
    typeof userId === "string" ? ctx.db.normalizeId("users", userId) : userId;
  const user = normalizedUserId ? await ctx.db.get(normalizedUserId) : null;
  const tzOffsetMins =
    typeof tzOffsetOverride === "number"
      ? tzOffsetOverride
      : typeof user?.timezoneOffsetMins === "number"
      ? user.timezoneOffsetMins
      : 0;
  const dayKey = toLocalDayKey(nowMs, tzOffsetMins);
  const localHour = toLocalHour(nowMs, tzOffsetMins);
  const lookbackStart = nowMs - FOURTEEN_DAYS_MS;

  const [todos, recentEvents, recentLogs, daySession] = await Promise.all([
    ctx.db
      .query("todos")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .take(200),
    ctx.db
      .query("notificationEvents")
      .withIndex("by_user_and_createdAt", (q) =>
        q.eq("userId", userId).gte("createdAt", lookbackStart)
      )
      .order("desc")
      .take(150),
    ctx.db
      .query("activityLogs")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .take(120),
    ctx.db
      .query("daySessions")
      .withIndex("by_user_dayKey", (q) =>
        q.eq("userId", userId).eq("dayKey", dayKey)
      )
      .first(),
  ]);

  const hourlyScores = new Array<number>(24).fill(0);
  let sampleCount = 0;

  for (const t of todos) {
    if (t.status === "done" && typeof t.completedAt === "number" && t.completedAt >= lookbackStart) {
      const h = toLocalHour(t.completedAt, tzOffsetMins);
      hourlyScores[h] += 3;
      sampleCount++;
    }
  }

  for (const log of recentLogs) {
    if (log.isDeleted) continue;
    const ts = log.startTime ?? log._creationTime;
    if (typeof ts === "number" && ts >= lookbackStart) {
      const h = toLocalHour(ts, tzOffsetMins);
      hourlyScores[h] += 2;
      sampleCount++;
    }
  }

  let nudgesSentToday = 0;
  let lastProactiveSentAt = 0;
  let consecutiveIgnored = 0;
  let countingIgnored = true;

  for (const ev of recentEvents) {
    const isProactive =
      ev.kind === "adaptive_nudge" || ev.kind === "streak_rescue" || ev.kind === "morning" || ev.kind === "evening";
    if (ev.action === "opened" || ev.action === "action_tapped") {
      hourlyScores[ev.localHour % 24] += 4;
      sampleCount++;
      if (isProactive) countingIgnored = false;
    } else if (ev.action === "dismissed") {
      hourlyScores[ev.localHour % 24] -= 2;
    } else if (ev.action === "sent" && isProactive) {
      if (ev.dayKey === dayKey) nudgesSentToday++;
      if (ev.createdAt > lastProactiveSentAt) lastProactiveSentAt = ev.createdAt;
      if (countingIgnored) consecutiveIgnored++;
    }
  }

  const dayStartHour =
    typeof user?.dayStartMinutes === "number"
      ? Math.floor(((user.dayStartMinutes % 1440) + 1440) % 1440 / 60)
      : 8;
  const quietStart = user?.notificationPreferences?.quietHoursStart ?? DEFAULT_QUIET_START;
  const quietEnd = user?.notificationPreferences?.quietHoursEnd ?? DEFAULT_QUIET_END;

  const findBestHour = (candidates: number[], fallback: number): number => {
    let bestHour = fallback;
    let bestScore = -Infinity;
    for (const h of candidates) {
      if (isInQuietHours(h, quietStart, quietEnd)) continue;
      if (hourlyScores[h] > bestScore) {
        bestScore = hourlyScores[h];
        bestHour = h;
      }
    }
    return bestScore > 0 ? bestHour : fallback;
  };

  const morningCandidates = [7, 8, 9, 10, 11, 12, 13];
  const eveningCandidates = [16, 17, 18, 19, 20, 21, 22];
  const defaultMorning = isInQuietHours(dayStartHour + 1, quietStart, quietEnd)
    ? 9
    : (dayStartHour + 1) % 24;
  const peakMorningHour = findBestHour(morningCandidates, defaultMorning);
  const peakEveningHour = findBestHour(eveningCandidates, 19);

  const activeTodos = todos.filter(
    (t) =>
      !t.parentId &&
      (!t.type || t.type === "task") &&
      t.status !== "done" &&
      t.status !== "not_done"
  );
  const hasActiveTimer = activeTodos.some(
    (t) => t.status === "in_progress" && typeof t.timerStartTime === "number"
  );
  const topTask =
    activeTodos.find((t) => t.priority === "high" || t.priority === "urgent") ||
    activeTodos[0] ||
    null;
  const streakDays = computeStreakFromTodos(todos, nowMs, tzOffsetMins);
  const calmMode = consecutiveIgnored >= 3;
  const isDayOff =
    daySession?.mode === "day_off_planned" || daySession?.mode === "day_off_unplanned";

  let currentSuppressionReason: string | null = null;
  if (user?.notificationsEnabled === false) {
    currentSuppressionReason = "disabled";
  } else if (user?.notificationPreferences?.dailyNudges === false) {
    currentSuppressionReason = "daily_nudges_off";
  } else if (isDayOff) {
    currentSuppressionReason = "day_off";
  } else if (isInQuietHours(localHour, quietStart, quietEnd)) {
    currentSuppressionReason = "quiet_hours";
  } else if (hasActiveTimer) {
    currentSuppressionReason = "active_timer";
  } else if (
    typeof user?.lastActiveAt === "number" &&
    nowMs - user.lastActiveAt < RECENT_ACTIVITY_SUPPRESS_MS
  ) {
    currentSuppressionReason = "recently_active";
  } else if (nudgesSentToday >= MAX_DAILY_PROACTIVE_NUDGES) {
    currentSuppressionReason = "daily_cap_reached";
  } else if (calmMode && nowMs - lastProactiveSentAt < TWO_DAYS_MS) {
    currentSuppressionReason = "calm_mode_backoff";
  } else if (activeTodos.length === 0 && streakDays === 0) {
    currentSuppressionReason = "no_pending_work";
  }

  return {
    profile: {
      hourlyScores,
      peakMorningHour,
      peakEveningHour,
      consecutiveIgnored,
      calmMode,
      nudgesSentToday,
      currentSuppressionReason,
      topTaskTitle: topTask?.text ?? null,
      pendingTodayCount: activeTodos.length,
      streakDays,
      hasActiveTimer,
      sampleCount,
      recommendedCopy: composeCopy({
        language: user?.language || "en",
        topTaskTitle: topTask?.text ?? null,
        pendingTodayCount: activeTodos.length,
        streakDays,
      }),
    },
    user,
    dayKey,
    localHour,
    lastProactiveSentAt,
  };
}

export const registerPushToken = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    token: v.string(),
    platform: v.string(),
    deviceName: v.optional(v.string()),
    timezoneOffsetMins: v.optional(v.number()),
    timezone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();

    if (existing) {
      await ctx.db.patch(existing._id, {
        userId: args.userId,
        platform: args.platform,
        deviceName: args.deviceName,
        timezoneOffsetMins: args.timezoneOffsetMins,
        timezone: args.timezone,
        isActive: true,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("pushTokens", {
        userId: args.userId,
        token: args.token,
        platform: args.platform,
        deviceName: args.deviceName,
        timezoneOffsetMins: args.timezoneOffsetMins,
        timezone: args.timezone,
        isActive: true,
        updatedAt: now,
      });
    }

    const userIdNorm =
      typeof args.userId === "string" ? ctx.db.normalizeId("users", args.userId) : args.userId;
    if (userIdNorm) {
      await ctx.db.patch(userIdNorm, {
        ...(typeof args.timezoneOffsetMins === "number"
          ? { timezoneOffsetMins: args.timezoneOffsetMins }
          : {}),
        ...(args.timezone ? { timezone: args.timezone } : {}),
      });
    }
    return { ok: true };
  },
});

export const unregisterPushToken = mutation({
  args: {
    token: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { isActive: false, updatedAt: Date.now() });
    }
    return { ok: true };
  },
});

export const syncAppActivityHeartbeat = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    timezoneOffsetMins: v.optional(v.number()),
    timezone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userIdNorm =
      typeof args.userId === "string" ? ctx.db.normalizeId("users", args.userId) : args.userId;
    if (!userIdNorm) return null;
    await ctx.db.patch(userIdNorm, {
      lastActiveAt: Date.now(),
      ...(typeof args.timezoneOffsetMins === "number"
        ? { timezoneOffsetMins: args.timezoneOffsetMins }
        : {}),
      ...(args.timezone ? { timezone: args.timezone } : {}),
    });
    return null;
  },
});

export const updateNotificationPreferences = mutation({
  args: {
    userId: v.id("users"),
    enabled: v.optional(v.boolean()),
    preferences: v.optional(
      v.object({
        timers: v.optional(v.boolean()),
        reminders: v.optional(v.boolean()),
        dailyNudges: v.optional(v.boolean()),
        streakRescue: v.optional(v.boolean()),
        prayerQuietMode: v.optional(v.boolean()),
        quietHoursStart: v.optional(v.number()),
        quietHoursEnd: v.optional(v.number()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) return null;
    const patch: Record<string, any> = {};
    if (typeof args.enabled === "boolean") {
      patch.notificationsEnabled = args.enabled;
    }
    if (args.preferences) {
      patch.notificationPreferences = {
        ...(user.notificationPreferences || {}),
        ...args.preferences,
      };
    }
    await ctx.db.patch(args.userId, patch);
    return null;
  },
});

export const recordNotificationEvent = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    kind: v.string(),
    action: v.union(
      v.literal("sent"),
      v.literal("opened"),
      v.literal("dismissed"),
      v.literal("action_tapped"),
      v.literal("suppressed")
    ),
    actionId: v.optional(v.string()),
    taskId: v.optional(v.string()),
    localHour: v.number(),
    dayKey: v.string(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("notificationEvents", {
      ...args,
      createdAt: Date.now(),
    });
    return null;
  },
});

export const getBehavioralProfile = query({
  args: {
    userId: v.union(v.id("users"), v.string()),
    nowMs: v.number(),
    timezoneOffsetMins: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<BehavioralProfile> => {
    const { profile } = await computeUserBehavioralProfile(
      ctx,
      args.userId,
      args.nowMs,
      args.timezoneOffsetMins
    );
    return profile;
  },
});

export const listEligiblePushCandidates = internalQuery({
  args: { nowMs: v.number() },
  handler: async (ctx, args) => {
    const activeTokens = await ctx.db
      .query("pushTokens")
      .order("desc")
      .take(300);

    const byUser = new Map<string, string[]>();
    for (const row of activeTokens) {
      if (!row.isActive || !row.token.startsWith("ExponentPushToken[")) continue;
      const key = String(row.userId);
      const arr = byUser.get(key) ?? [];
      arr.push(row.token);
      byUser.set(key, arr);
    }

    const candidates: Array<{
      userId: string;
      tokens: string[];
      title: string;
      body: string;
      kind: string;
      localHour: number;
      dayKey: string;
      channelId: string;
    }> = [];

    for (const [userId, tokens] of byUser.entries()) {
      const { profile, user, dayKey, localHour } = await computeUserBehavioralProfile(
        ctx,
        userId,
        args.nowMs
      );
      if (profile.currentSuppressionReason) continue;

      const isMorningSlot = localHour === profile.peakMorningHour;
      const isEveningSlot = localHour === profile.peakEveningHour;
      if (!isMorningSlot && !isEveningSlot) continue;

      const isStreakRescue =
        isEveningSlot &&
        profile.streakDays >= 2 &&
        user?.notificationPreferences?.streakRescue !== false;

      const title = isMorningSlot
        ? profile.recommendedCopy.morningTitle
        : profile.recommendedCopy.eveningTitle;
      const body = isMorningSlot
        ? profile.recommendedCopy.morningBody
        : profile.recommendedCopy.eveningBody;

      candidates.push({
        userId,
        tokens,
        title,
        body,
        kind: isStreakRescue ? "streak_rescue" : "adaptive_nudge",
        localHour,
        dayKey,
        channelId: "nudges_v3_morning",
      });
    }

    return candidates;
  },
});

export const deactivatePushToken = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("pushTokens")
      .withIndex("by_token", (q) => q.eq("token", args.token))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { isActive: false, updatedAt: Date.now() });
    }
    return null;
  },
});

export const logSentNudge = internalMutation({
  args: {
    userId: v.string(),
    kind: v.string(),
    localHour: v.number(),
    dayKey: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("notificationEvents", {
      userId: args.userId,
      kind: args.kind,
      action: "sent",
      localHour: args.localHour,
      dayKey: args.dayKey,
      createdAt: Date.now(),
    });
    return null;
  },
});

export const runAdaptiveNudgeSweep = internalAction({
  args: {},
  handler: async (ctx) => {
    const nowMs = Date.now();
    const candidates: Array<{
      userId: string;
      tokens: string[];
      title: string;
      body: string;
      kind: string;
      localHour: number;
      dayKey: string;
      channelId: string;
    }> = await ctx.runQuery(internal.notifications.listEligiblePushCandidates, { nowMs });

    if (candidates.length === 0) return { sent: 0 };

    const messages: any[] = [];
    const messageMeta: Array<{ token: string; userId: string; kind: string; localHour: number; dayKey: string }> = [];

    for (const c of candidates) {
      for (const token of c.tokens) {
        messages.push({
          to: token,
          sound: "morning.wav",
          title: c.title,
          body: c.body,
          channelId: c.channelId,
          data: {
            tier: "nudge",
            kind: c.kind,
            route: "/(tabs)",
          },
        });
        messageMeta.push({
          token,
          userId: c.userId,
          kind: c.kind,
          localHour: c.localHour,
          dayKey: c.dayKey,
        });
      }
    }

    let sent = 0;
    const batchSize = 100;
    for (let i = 0; i < messages.length; i += batchSize) {
      const batch = messages.slice(i, i + batchSize);
      const metaBatch = messageMeta.slice(i, i + batchSize);
      try {
        const res = await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Accept-encoding": "gzip, deflate",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(batch),
        });
        const json = (await res.json()) as { data?: Array<{ status?: string; details?: { error?: string } }> };
        const tickets = Array.isArray(json?.data) ? json.data : [];
        const loggedUsers = new Set<string>();

        for (let idx = 0; idx < tickets.length; idx++) {
          const ticket = tickets[idx];
          const meta = metaBatch[idx];
          if (!meta) continue;
          if (ticket?.status === "error" && ticket?.details?.error === "DeviceNotRegistered") {
            await ctx.runMutation(internal.notifications.deactivatePushToken, {
              token: meta.token,
            });
          } else if (ticket?.status === "ok" && !loggedUsers.has(meta.userId)) {
            loggedUsers.add(meta.userId);
            sent++;
            await ctx.runMutation(internal.notifications.logSentNudge, {
              userId: meta.userId,
              kind: meta.kind,
              localHour: meta.localHour,
              dayKey: meta.dayKey,
            });
          }
        }
      } catch (e) {
        console.warn("Expo push batch failed:", e);
      }
    }

    return { sent };
  },
});

export const getScheduledTaskNotifyPayload = internalQuery({
  args: {
    id: v.id("todos"),
    expectedDueDate: v.number(),
  },
  handler: async (ctx, args) => {
    const todo = await ctx.db.get(args.id);
    if (!todo) return null;
    if (todo.parentId || (todo.type && todo.type !== "task")) return null;
    if (todo.status !== "not_started") return null;
    if (todo.dueDate !== args.expectedDueDate) return null;
    if (!todo.userId) return null;

    const normalizedUserId =
      typeof todo.userId === "string"
        ? ctx.db.normalizeId("users", todo.userId)
        : todo.userId;
    const user = normalizedUserId ? await ctx.db.get(normalizedUserId) : null;
    if (user?.notificationsEnabled === false) return null;
    if (user?.notificationPreferences?.reminders === false) return null;

    // Skip redundant remote push when the user is right in the app (< 90s)
    // OR when their active device synced recently (< 12h) and already scheduled
    // the exact local OS deadline notification (prevents double background alerts).
    const nowMs = Date.now();
    if (typeof user?.lastActiveAt === "number") {
      if (nowMs - user.lastActiveAt < 90_000) {
        return null;
      }
      if (
        nowMs - user.lastActiveAt < 12 * 60 * 60 * 1000 &&
        user.lastActiveAt >= (todo._creationTime ?? 0) - 60_000
      ) {
        return null;
      }
    }

    const tokens = await ctx.db
      .query("pushTokens")
      .withIndex("by_user", (q) => q.eq("userId", todo.userId!))
      .collect();
    const activeTokens = tokens.filter((t) => t.isActive).map((t) => t.token);
    if (activeTokens.length === 0) return null;

    const language = user?.language === "ar" ? "ar" : "en";
    const durMs = typeof todo.timerDuration === "number" ? todo.timerDuration : 0;
    let durLabel = "";
    if (durMs > 0) {
      const mins = Math.round(durMs / 60000);
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      if (language === "ar") {
        durLabel = h > 0 ? (m > 0 ? `${h}س ${m}د` : `${h}س`) : `${m}د`;
      } else {
        durLabel = h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
      }
    }

    const title = language === "ar" ? "حان وقت البدء" : "Time to start";
    const body = durLabel ? `${todo.text} · ${durLabel}` : todo.text;

    return {
      taskId: String(todo._id),
      dueDate: args.expectedDueDate,
      tokens: activeTokens,
      title,
      body,
      taskText: todo.text,
    };
  },
});

export const notifyScheduledTaskStart = internalAction({
  args: {
    id: v.id("todos"),
    expectedDueDate: v.number(),
  },
  handler: async (ctx, args) => {
    const payload = await ctx.runQuery(
      internal.notifications.getScheduledTaskNotifyPayload,
      args
    );
    if (!payload || payload.tokens.length === 0) {
      return { sent: 0 };
    }

    const messages = payload.tokens.map((token: string) => ({
      to: token,
      sound: "default",
      title: payload.title,
      body: payload.body,
      categoryId: "nizam_reminder_actionable",
      priority: "high",
      data: {
        taskId: payload.taskId,
        dueDate: payload.dueDate,
        tier: "critical",
        kind: "deadline",
        route: "/(tabs)",
        title: payload.taskText,
      },
    }));

    let sent = 0;
    try {
      const res = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Accept-encoding": "gzip, deflate",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(messages),
      });
      const json = (await res.json()) as {
        data?: Array<{ status?: string; details?: { error?: string } }>;
      };
      const tickets = Array.isArray(json?.data) ? json.data : [];
      for (let i = 0; i < tickets.length; i++) {
        const ticket = tickets[i];
        if (ticket?.status === "error" && ticket?.details?.error === "DeviceNotRegistered") {
          await ctx.runMutation(internal.notifications.deactivatePushToken, {
            token: payload.tokens[i],
          });
        } else if (ticket?.status === "ok") {
          sent++;
        }
      }
    } catch (e) {
      console.warn("Scheduled task start push failed:", e);
    }

    return { sent };
  },
});
