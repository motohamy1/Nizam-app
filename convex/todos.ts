import { v } from "convex/values";
import { mutation, query, internalQuery, internalMutation } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { Doc, Id } from "./_generated/dataModel";
import { taskStatusValidator } from "./schema";
import { insertWithLocalId } from "./idempotency";
import { insertPassiveActivityLog } from "./spongy";
import {
  MAX_TIMER_SEGMENTS,
  openSegment as domainOpenSegment,
  closeSegment as domainCloseSegment,
  type TimerSegment,
} from "./timerDomain";

function openSegment(prev: TimerSegment[] | undefined, now: number): TimerSegment[] {
  return domainOpenSegment(prev, now).segments;
}

function closeSegment(
  prev: TimerSegment[] | undefined,
  fallbackStart: number | undefined,
  now: number
): TimerSegment[] {
  return domainCloseSegment(prev, fallbackStart, now).segments;
}


async function scheduleStartReminderIfEligible(
  ctx: { scheduler: { runAt: (ts: number, fn: any, args: any) => Promise<any> } },
  todoId: Id<"todos">,
  doc: {
    parentId?: Id<"todos">;
    type?: string;
    status?: string;
    dueDate?: number;
  }
) {
  if (doc.parentId) return;
  if (doc.type && doc.type !== "task") return;
  if (doc.status !== "not_started") return;
  if (typeof doc.dueDate !== "number" || !Number.isFinite(doc.dueDate)) return;
  if (doc.dueDate <= Date.now()) return;

  await ctx.scheduler.runAt(doc.dueDate, internal.notifications.notifyScheduledTaskStart, {
    id: todoId,
    expectedDueDate: doc.dueDate,
  });
}

export const get = query({
  args: { userId: v.union(v.id("users"), v.string()) },
  handler: async (ctx, args) => {
    const todos = await ctx.db
      .query("todos")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order('desc')
      .take(1000);
    return todos
      .filter((t) => !t.parentId)
      .map(({ aiChatHistory, ...rest }) => ({
        ...rest,
        hasAiChat: Boolean(aiChatHistory && aiChatHistory.length > 0),
      }));
  },
});

export const getSubtasks = query({
  args: { parentId: v.id("todos") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("todos")
      .withIndex("by_parent", (q) => q.eq("parentId", args.parentId))
      .order('asc')
      .collect();
  },
});

// All subtask references for a user (bounded), used to show linked-child
// counts on the home checklist without reading full documents per parent.
// Includes timer fields so the home sweeper can extend a parent whose
// countdown ends while a timed subtask is still running.
export const getLinkedChildren = query({
  args: { userId: v.union(v.id("users"), v.string()) },
  handler: async (ctx, args) => {
    const children = await ctx.db
      .query("todos")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .filter((q) => q.neq(q.field("parentId"), undefined))
      .take(1000);
    return children.map((t) => ({
      id: t._id,
      parentId: t.parentId!,
      text: t.text,
      status: t.status,
      timerDuration: t.timerDuration,
      timerStartTime: t.timerStartTime,
      timerDirection: t.timerDirection,
    }));
  },
});

export const getById = query({
  args: { id: v.union(v.id("todos"), v.string()) },
  handler: async (ctx, args) => {
    try {
      const doc = await ctx.db.get(args.id as Id<"todos">);
      if (doc) return doc;
    } catch (_) {}
    if (typeof args.id === "string") {
      const byLocalId = await ctx.db
        .query("todos")
        .withIndex("by_local_id", (q) => q.eq("localId", args.id))
        .first();
      if (byLocalId) return byLocalId;
    }
    return null;
  },
});

export const checkDuplicate = query({
  args: { 
    userId: v.union(v.id("users"), v.string()), 
    text: v.string(), 
    dueDate: v.number() 
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("todos")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .filter((q) => 
        q.and(
          q.eq(q.field("text"), args.text),
          q.eq(q.field("dueDate"), args.dueDate)
        )
      )
      .first();
    return existing !== null;
  },
});



export const addTodo = mutation({
  args: { 
    userId: v.union(v.id("users"), v.string()),
    text: v.string(),
    timerDuration: v.optional(v.number()),
    timerDirection: v.optional(v.string()),
    status: v.optional(v.string()),
    timerStartTime: v.optional(v.number()),
    dueDate: v.optional(v.number()),
    projectId: v.optional(v.string()),
    date: v.optional(v.number()),
    parentId: v.optional(v.id("todos")),
    description: v.optional(v.string()),
    location: v.optional(v.string()),
    meetingLink: v.optional(v.string()),
    priority: v.optional(v.string()),
    categoryId: v.optional(v.id("projectCategories")),
    subCategoryId: v.optional(v.id("projectSubCategories")),
    goalId: v.optional(v.id("yearlyGoals")),
    type: v.optional(v.string()),
    hashtags: v.optional(v.array(v.string())),
    localId: v.optional(v.string()),
    repeatPeriod: v.optional(v.string()),
    repeatCount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Idempotent replay guard: if the same client-generated localId already
    // created a doc, return it instead of inserting a duplicate.
    if (args.localId) {
      const existing = await ctx.db
        .query("todos")
        .withIndex("by_local_id", (q) => q.eq("localId", args.localId))
        .first();
      if (existing) return existing._id;
    }

    let finalStatus = args.status;
    if (!finalStatus) {
      finalStatus = "not_started";
    }

    const isStartingNow = finalStatus === "in_progress";
    const startTs = isStartingNow ? (args.timerStartTime ?? Date.now()) : args.timerStartTime;
    const resolvedTimerDirection =
      args.timerDirection ?? (isStartingNow && !args.timerDuration ? "up" : undefined);

    const todoId = await ctx.db.insert("todos", {
      userId: args.userId,
      text: args.text,
      status: finalStatus as any,
      ...(args.timerDuration && { timerDuration: args.timerDuration }),
      ...(resolvedTimerDirection && { timerDirection: resolvedTimerDirection }),
      ...(startTs !== undefined && { timerStartTime: startTs }),
      ...(isStartingNow && {
        timerFirstStartTime: startTs,
        timerSegments: [{ startedAt: startTs ?? Date.now() }],
      }),
      ...(args.dueDate && { dueDate: args.dueDate }),
      ...(args.projectId && { projectId: args.projectId }),
      ...(args.date && { date: args.date }),
      ...(args.parentId && { parentId: args.parentId }),
      ...(args.description !== undefined && { description: args.description }),
      ...(args.location !== undefined && { location: args.location }),
      ...(args.meetingLink !== undefined && { meetingLink: args.meetingLink }),
      ...(args.priority !== undefined && { priority: args.priority }),
      ...(args.categoryId !== undefined && { categoryId: args.categoryId }),
      ...(args.subCategoryId !== undefined && { subCategoryId: args.subCategoryId }),
      ...(args.goalId !== undefined && { goalId: args.goalId }),
      ...(args.type !== undefined && { type: args.type }),
      ...(args.hashtags !== undefined && { hashtags: args.hashtags }),
      // Normalize: '' is the UI's "no repeat" value — never store it, so a
      // doc without repeat has no repeat keys at all ('' !== 'none' checks
      // elsewhere would otherwise misread it).
      ...(args.repeatPeriod ? { repeatPeriod: args.repeatPeriod } : {}),
      ...(args.repeatCount !== undefined && args.repeatPeriod
        ? { repeatCount: args.repeatCount }
        : {}),
      ...(args.localId && { localId: args.localId }),
      ...(args.status === 'done' && { completedAt: Date.now() }),
    });

    // Process hashtags for topic intelligence
    if (args.hashtags && args.hashtags.length > 0) {
      await ctx.runMutation(internal.topics.processTodoHashtags, {
        userId: args.userId,
        todoId,
        hashtags: args.hashtags,
        projectId: args.projectId,
        categoryId: args.categoryId,
        subCategoryId: args.subCategoryId,
        isNew: true,
      });
    }

    if (args.parentId) {
      const parent = await ctx.db.get(args.parentId);
      if (parent && parent.status === "done") {
        await ctx.db.patch(args.parentId, {
          status: "in_progress",
          completedAt: undefined,
          ...((parent.timerDuration || parent.timerDirection === "up") && !parent.timerStartTime
            ? { timerStartTime: Date.now() }
            : {}),
        });
      }
    }

    // Passive Spongy auto-logging for newly created notes
    if (args.type === "note" && args.userId) {
      try {
        const dayKey = new Date(Date.now()).toISOString().slice(0, 10);
        await insertPassiveActivityLog(ctx, {
          userId: args.userId,
          dayKey,
          title: args.text.slice(0, 80),
          bucket: "planned_focus",
          actor: "user",
          durationMs: 5 * 60000,
          isFuzzyDuration: true,
          localId: `auto_note_${todoId}`,
          linkedTodoId: todoId,
          linkStatus: "none",
        });
      } catch (e) {
        console.warn("Passive note log skipped:", e);
      }
    }

    await scheduleStartReminderIfEligible(ctx, todoId, {
      parentId: args.parentId,
      type: args.type,
      status: finalStatus,
      dueDate: args.dueDate,
    });

    return todoId;
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("todos"),
    status: v.string(),
    autoCompletedAt: v.optional(v.number()),
    actualDurationMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const todo = await ctx.db.get(args.id);
    if (!todo) return;

    const now = Date.now();
    const patch: Record<string, any> = {
      status: args.status as any,
      completedAt: args.status === 'done' ? now : undefined,
    };
    if (args.autoCompletedAt !== undefined) {
      patch.autoCompletedAt = args.autoCompletedAt;
    }
    if (args.actualDurationMs !== undefined) {
      patch.actualDurationMs = args.actualDurationMs;
    }
    if (args.status === 'paused' && todo.status === 'in_progress' && todo.timerStartTime) {
      // Freeze the clock on status-only pauses. Without this the elapsed time
      // is lost and the next start resumes from the full duration — the
      // parent "gaining back" time (looking like a sum with the subtask).
      const elapsed = Math.max(0, now - todo.timerStartTime);
      if (todo.timerDirection === 'up' || !todo.timerDuration) {
        patch.timeLeftAtPause = elapsed;
      } else {
        patch.timeLeftAtPause = Math.max(0, todo.timerDuration - elapsed);
      }
      patch.timerStartTime = undefined;
      patch.timerPausedAt = now;
      patch.timerSegments = closeSegment(todo.timerSegments, todo.timerStartTime, now);
    } else if (args.status === 'done') {
      if (args.actualDurationMs === undefined) {
        let computedActual: number | undefined;
        if (todo.status === 'in_progress' && typeof todo.timerStartTime === 'number') {
          computedActual = Math.max(0, now - todo.timerStartTime);
        } else if (todo.status === 'paused' && typeof todo.timeLeftAtPause === 'number') {
          computedActual =
            todo.timerDirection === 'up' || !todo.timerDuration
              ? Math.max(0, todo.timeLeftAtPause)
              : Math.max(0, todo.timerDuration - todo.timeLeftAtPause);
        }
        if (computedActual !== undefined && computedActual > 0) {
          patch.actualDurationMs = computedActual;
        }
      }
      patch.timerStartTime = undefined;
      patch.timeLeftAtPause = undefined;
      patch.timerPausedAt = undefined;
      const closed = closeSegment(todo.timerSegments, todo.timerStartTime, now);
      if (closed.length > 0) patch.timerSegments = closed;
    } else if (args.status === 'not_started') {
      patch.timerStartTime = undefined;
      patch.timeLeftAtPause = undefined;
      patch.timerPausedAt = undefined;
      patch.timerSegments = undefined;
    }

    await ctx.db.patch(args.id, patch);

    // Passive Spongy auto-logging when a task transitions to done
    if (args.status === "done" && todo.status !== "done" && todo.userId) {
      try {
        const dayKey = todo.originDayKey || new Date(now).toISOString().slice(0, 10);
        const existingLinked = await ctx.db
          .query("activityLogs")
          .withIndex("by_user_dayKey", (q) =>
            q.eq("userId", todo.userId!).eq("dayKey", dayKey)
          )
          .take(60);
        const hasLinkedLog = existingLinked.some(
          (l) => !l.isDeleted && l.linkedTodoId === todo._id
        );
        if (!hasLinkedLog) {
          const durationMs = Math.max(
            60000,
            args.actualDurationMs ?? patch.actualDurationMs ?? todo.actualDurationMs ?? todo.timerDuration ?? 15 * 60000
          );
          const hasExactWindow =
            typeof todo.timerFirstStartTime === "number" && todo.timerFirstStartTime < now;
          await insertPassiveActivityLog(ctx, {
            userId: todo.userId,
            dayKey,
            title: todo.text,
            bucket: "planned_focus",
            actor: "user",
            startTime: hasExactWindow ? todo.timerFirstStartTime : undefined,
            endTime: hasExactWindow ? now : undefined,
            durationMs,
            isFuzzyDuration: !hasExactWindow,
            localId: `auto_todo_done_${todo._id}_${dayKey}`,
            linkedTodoId: todo._id,
            linkedGoalId: todo.goalId,
            linkedCategoryId: todo.categoryId,
            linkedSubCategoryId: todo.subCategoryId,
            linkStatus: todo.goalId || todo.categoryId ? "explicit" : "none",
          });
        }
      } catch (e) {
        console.warn("Passive todo log skipped:", e);
      }
    }

    // If a parent is marked done or not_done or paused, cascade to subtasks.
    if (args.status === "done" || args.status === "not_done" || args.status === "paused" || args.status === "not_started") {
      const subtasks = await ctx.db
        .query("todos")
        .withIndex("by_parent", (q) => q.eq("parentId", args.id))
        .collect();
      
      for (const sub of subtasks) {
        if (args.status === "done") {
          // Mark ALL subtasks as done when parent is completed
          if (sub.status !== "done") {
            await ctx.db.patch(sub._id, {
              status: "done",
              completedAt: Date.now(),
              timerStartTime: undefined,
              timeLeftAtPause: undefined,
            });
          }
        } else if (sub.status === "in_progress") {
          // If pausing parent, pause running subtasks
          if (args.status === "paused") {
            if (sub.timerStartTime) {
              const subElapsed = Date.now() - sub.timerStartTime;
              if (sub.timerDirection === 'up') {
                await ctx.db.patch(sub._id, { status: "paused", timeLeftAtPause: subElapsed });
              } else if (sub.timerDuration) {
                const subRemaining = Math.max(0, sub.timerDuration - subElapsed);
                await ctx.db.patch(sub._id, { status: "paused", timeLeftAtPause: subRemaining });
              } else {
                await ctx.db.patch(sub._id, { status: "paused" });
              }
            } else {
              await ctx.db.patch(sub._id, { status: "paused" });
            }
          } else {
            // For not_done/not_started, just align status for running subtasks
            await ctx.db.patch(sub._id, { status: args.status as any });
          }
        }
      }
    }
  },
});

export const setTimer = mutation({
  args: { 
    id: v.id("todos"), 
    duration: v.optional(v.number()),
    timerDirection: v.optional(v.string()),
    dueDate: v.optional(v.number()), 
    date: v.optional(v.number()) 
  },
  handler: async (ctx, args) => {
    // If this is a subtask, validate against parent budget
    const todo = await ctx.db.get(args.id);
    if (!todo) return;

    let newTimeLeftAtPause = todo.timeLeftAtPause;

    if (args.duration !== undefined) {
      if (todo.parentId) {
        const parent = await ctx.db.get(todo.parentId);
        if (parent?.timerDuration) {
          const siblings = await ctx.db
            .query("todos")
            .withIndex("by_parent", (q) => q.eq("parentId", todo.parentId!))
            .collect();
          const otherSubtasksDuration = siblings
            .filter((s) => s._id !== args.id)
            .reduce((sum, s) => sum + (s.timerDuration || 0), 0);
          if (otherSubtasksDuration + args.duration > parent.timerDuration) {
            throw new Error(
              `Subtask timer exceeds budget. Available: ${Math.floor((parent.timerDuration - otherSubtasksDuration) / 60000)} minutes.`
            );
          }
        }
      }

      // Parent-side guard: a parent envelope must never shrink below the
      // sum of its subtasks' allocated timers. Client offers "expand to fit".
      if (!todo.parentId && args.duration > 0) {
        const children = await ctx.db
          .query("todos")
          .withIndex("by_parent", (q) => q.eq("parentId", args.id))
          .collect();
        const subsTotal = children.reduce((sum, s) => sum + (s.timerDuration || 0), 0);
        if (subsTotal > args.duration) {
          throw new Error(`SUBTASK_BUDGET_EXCEEDED:${subsTotal}`);
        }
      }

      // Calculate elapsed time
      let elapsed = 0;
      if (todo.status === "in_progress" && todo.timerStartTime) {
        elapsed = Date.now() - todo.timerStartTime;
      } else if (todo.status === "paused" && todo.timerDuration !== undefined && todo.timeLeftAtPause !== undefined) {
        elapsed = todo.timerDuration - todo.timeLeftAtPause;
      }

      // Prevent saving a duration smaller than the elapsed time
      if (args.duration < elapsed) {
        throw new Error("Cannot set duration less than already elapsed time.");
      }

      // Adjust timeLeftAtPause by diff if paused
      if (todo.status === "paused" && todo.timerDuration !== undefined && todo.timeLeftAtPause !== undefined) {
        const diff = args.duration - todo.timerDuration;
        newTimeLeftAtPause = Math.max(0, todo.timeLeftAtPause + diff);
      }
    }

    await ctx.db.patch(args.id, { 
      ...(args.duration !== undefined && { timerDuration: args.duration }),
      ...(args.duration !== undefined && newTimeLeftAtPause !== undefined && { timeLeftAtPause: newTimeLeftAtPause }),
      ...(args.timerDirection !== undefined && { timerDirection: args.timerDirection }),
      ...(args.dueDate !== undefined ? { dueDate: args.dueDate } : ('dueDate' in args ? { dueDate: undefined } : {})),
      ...(args.date !== undefined && { date: args.date })
    });

    const refreshed = await ctx.db.get(args.id);
    if (refreshed) {
      await scheduleStartReminderIfEligible(ctx, args.id, refreshed);
    }
  },
});

export const resetTimer = mutation({
  args: { id: v.id("todos") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, {
      timerStartTime: undefined,
      timerFirstStartTime: undefined,
      timeLeftAtPause: undefined,
      timerPausedAt: undefined,
      timerSegments: undefined,
      status: "not_started"
    });
  }
});

export const removeTimer = mutation({
  args: { id: v.id("todos") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, {
      timerDuration: undefined,
      timerDirection: undefined,
      timerStartTime: undefined,
      timeLeftAtPause: undefined,
      timerPausedAt: undefined,
      timerSegments: undefined,
      status: "not_started"
    });
  }
});

export const startTimer = mutation({
  args: { id: v.id("todos") },
  handler: async (ctx, args) => {
    const todo = await ctx.db.get(args.id);
    if (!todo) return;
    // Never restart a clock that is already running — a duplicate start
    // (double-tap, notification action replay) must be a no-op, otherwise
    // elapsed time is silently discarded.
    if (todo.status === "in_progress" && todo.timerStartTime) return;
    
    let newStartTime = Date.now();
    if ((todo.status === "paused" || todo.status === "not_done") && todo.timeLeftAtPause !== undefined) {
      if (todo.timerDirection === 'up') {
        // Count-up: timeLeftAtPause stores elapsed time so far
        newStartTime = Date.now() - todo.timeLeftAtPause;
      } else if (todo.timerDuration) {
        // Count-down: timeLeftAtPause stores remaining time
        newStartTime = Date.now() - (todo.timerDuration - todo.timeLeftAtPause);
      }
    }

    const now = Date.now();
    await ctx.db.patch(args.id, { 
      status: "in_progress",
      timerStartTime: newStartTime,
      timeLeftAtPause: undefined,
      timerPausedAt: undefined,
      timerSegments: openSegment(todo.timerSegments, now),
      ...(!todo.timerFirstStartTime && { timerFirstStartTime: now }),
    });

    // Parent resume wakes frozen subtasks (roll-up model): paused timed
    // children restart from their frozen remaining value.
    const children = await ctx.db
      .query("todos")
      .withIndex("by_parent", (q) => q.eq("parentId", args.id))
      .collect();
    for (const child of children) {
      if (child.status !== "paused") continue;
      if (!(child.timerDuration || child.timerDirection === "up")) continue;
      let childStart = Date.now();
      if (child.timeLeftAtPause !== undefined) {
        if (child.timerDirection === "up") {
          childStart = Date.now() - child.timeLeftAtPause;
        } else if (child.timerDuration) {
          childStart = Date.now() - (child.timerDuration - child.timeLeftAtPause);
        }
      } else if (child.timerStartTime) {
        childStart = child.timerStartTime;
      }
      await ctx.db.patch(child._id, {
        status: "in_progress",
        timerStartTime: childStart,
        timeLeftAtPause: undefined,
      });
    }
  },
});

export const pauseTimer = mutation({
  args: { id: v.id("todos") },
  handler: async (ctx, args) => {
    const todo = await ctx.db.get(args.id);
    if (!todo || todo.status !== "in_progress" || !todo.timerStartTime) return;

    const elapsed = Date.now() - todo.timerStartTime;
    let pauseValue: number;

    if (todo.timerDirection === 'up') {
      // Count-up: store elapsed time so we can resume from it
      pauseValue = elapsed;
    } else {
      if (!todo.timerDuration) return;
      // Count-down: store remaining time
      pauseValue = Math.max(0, todo.timerDuration - elapsed);
    }

    const now = Date.now();
    await ctx.db.patch(args.id, {
      status: "paused",
      timeLeftAtPause: pauseValue,
      timerPausedAt: now,
      timerSegments: closeSegment(todo.timerSegments, todo.timerStartTime, now),
    });

    // Cascade pause to any running subtasks
    const subtasks = await ctx.db
      .query("todos")
      .withIndex("by_parent", (q) => q.eq("parentId", args.id))
      .collect();

    for (const sub of subtasks) {
      if (sub.status === "in_progress" && sub.timerStartTime) {
        const subElapsed = Date.now() - sub.timerStartTime;
        if (sub.timerDirection === 'up') {
          await ctx.db.patch(sub._id, {
            status: "paused",
            timeLeftAtPause: subElapsed
          });
        } else if (sub.timerDuration) {
          const subRemaining = Math.max(0, sub.timerDuration - subElapsed);
          await ctx.db.patch(sub._id, {
            status: "paused",
            timeLeftAtPause: subRemaining
          });
        }
      }
    }
  }
});

// Deterministic, replay-safe timer/status write used by the offline queue.
// The client computes the exact intended state at action time (server-corrected
// clock); applying the same updates twice yields the same result.
export const setTimerRunState = mutation({
  args: {
    updates: v.array(
      v.object({
        id: v.id("todos"),
        status: taskStatusValidator,
        timerStartTime: v.optional(v.union(v.number(), v.null())),
        timeLeftAtPause: v.optional(v.union(v.number(), v.null())),
        timerPausedAt: v.optional(v.union(v.number(), v.null())),
        timerSegments: v.optional(
          v.union(
            v.array(
              v.object({
                startedAt: v.number(),
                endedAt: v.optional(v.number()),
              })
            ),
            v.null()
          )
        ),
      })
    ),
  },
  handler: async (ctx, args) => {
    const serverTime = Date.now();
    for (const update of args.updates) {
      const todo = await ctx.db.get(update.id);
      if (!todo) continue;

      const patch: Partial<Doc<"todos">> = { status: update.status };
      if (update.status === "in_progress") {
        // Idempotent guard: never append a duplicate segment or reset clock
        // when the task is already running.
        if (todo.status === "in_progress" && typeof todo.timerStartTime === "number") {
          continue;
        }
        patch.timerStartTime =
          typeof update.timerStartTime === "number"
            ? update.timerStartTime
            : serverTime;
        patch.timeLeftAtPause = undefined;
        patch.timerPausedAt = undefined;
        patch.timerSegments = Array.isArray(update.timerSegments)
          ? update.timerSegments.slice(-MAX_TIMER_SEGMENTS)
          : openSegment(todo.timerSegments, serverTime);
        if (!todo.timerFirstStartTime) patch.timerFirstStartTime = serverTime;
        if (!todo.timerDuration && !todo.timerDirection) {
          patch.timerDirection = "up";
        }
      } else if (update.status === "paused") {
        patch.timerStartTime = undefined;
        patch.timerPausedAt =
          typeof update.timerPausedAt === "number" ? update.timerPausedAt : serverTime;
        patch.timerSegments = Array.isArray(update.timerSegments)
          ? update.timerSegments.slice(-MAX_TIMER_SEGMENTS)
          : closeSegment(todo.timerSegments, todo.timerStartTime, serverTime);
        const isCountdown =
          todo.timerDirection !== "up" &&
          typeof todo.timerDuration === "number" &&
          todo.timerDuration > 0;
        if (typeof update.timeLeftAtPause === "number") {
          // Guard against stale client overlays sending elapsed time instead of remaining time
          if (isCountdown && todo.status === "in_progress" && typeof todo.timerStartTime === "number") {
            const elapsed = Math.max(0, serverTime - todo.timerStartTime);
            const expectedRemaining = Math.max(0, todo.timerDuration! - elapsed);
            const looksLikeElapsed =
              Math.abs(update.timeLeftAtPause - elapsed) < 5000 &&
              Math.abs(expectedRemaining - elapsed) > 15000;
            patch.timeLeftAtPause = looksLikeElapsed ? expectedRemaining : update.timeLeftAtPause;
          } else {
            patch.timeLeftAtPause = update.timeLeftAtPause;
          }
        } else if (todo.status === "in_progress" && todo.timerStartTime) {
          const elapsed = Math.max(0, serverTime - todo.timerStartTime);
          patch.timeLeftAtPause = isCountdown
            ? Math.max(0, todo.timerDuration! - elapsed)
            : elapsed;
        }
      } else {
        patch.timerStartTime = undefined;
        patch.timerPausedAt = undefined;
        if (update.status === "done") {
          patch.timeLeftAtPause = undefined;
          patch.completedAt = serverTime;
          const closed = closeSegment(todo.timerSegments, todo.timerStartTime, serverTime);
          if (closed.length > 0) patch.timerSegments = closed;
        } else if (update.status === "not_started") {
          patch.timeLeftAtPause = undefined;
          patch.timerSegments = undefined;
        }
      }
      await ctx.db.patch(update.id, patch);
    }
    return { serverTime };
  },
});

// Start a subtask timer and sync the parent timer
export const startSubtaskTimer = mutation({
  args: { id: v.id("todos") },
  handler: async (ctx, args) => {
    const sub = await ctx.db.get(args.id);
    if (!sub || !sub.parentId) return;
    // Must have a timer set (either count-down duration or count-up direction)
    if (!sub.timerDuration && sub.timerDirection !== 'up') return;

    // Start subtask timer
    let subStartTime = Date.now();
    if (sub.status === "paused" && sub.timeLeftAtPause !== undefined) {
      if (sub.timerDirection === 'up') {
        subStartTime = Date.now() - sub.timeLeftAtPause;
      } else if (sub.timerDuration) {
        subStartTime = Date.now() - (sub.timerDuration - sub.timeLeftAtPause);
      }
    }
    await ctx.db.patch(args.id, {
      status: "in_progress",
      timerStartTime: subStartTime,
      timeLeftAtPause: undefined,
    });

    // Auto-start parent if not already running
    const parent = await ctx.db.get(sub.parentId);
    if (parent && parent.status !== "in_progress" && (parent.timerDuration || parent.timerDirection === 'up')) {
      let parentStartTime = Date.now();
      if (parent.status === "paused" && parent.timeLeftAtPause !== undefined) {
        if (parent.timerDirection === 'up') {
          parentStartTime = Date.now() - parent.timeLeftAtPause;
        } else if (parent.timerDuration) {
          parentStartTime = Date.now() - (parent.timerDuration - parent.timeLeftAtPause);
        }
      }
      await ctx.db.patch(sub.parentId, {
        status: "in_progress",
        timerStartTime: parentStartTime,
        timeLeftAtPause: undefined,
      });
    }
  },
});

// Pause a subtask timer and conditionally pause parent
export const pauseSubtaskTimer = mutation({
  args: { id: v.id("todos") },
  handler: async (ctx, args) => {
    const sub = await ctx.db.get(args.id);
    if (!sub || !sub.parentId || sub.status !== "in_progress" || !sub.timerStartTime) return;

    // Pause subtask
    const elapsed = Date.now() - sub.timerStartTime;
    let pauseValue: number;
    if (sub.timerDirection === 'up') {
      pauseValue = elapsed;
    } else {
      if (!sub.timerDuration) return;
      pauseValue = Math.max(0, sub.timerDuration - elapsed);
    }
    await ctx.db.patch(args.id, {
      status: "paused",
      timeLeftAtPause: pauseValue,
    });

    // Check if any sibling subtasks are still running
    const siblings = await ctx.db
      .query("todos")
      .withIndex("by_parent", (q) => q.eq("parentId", sub.parentId!))
      .collect();
    const anyStillRunning = siblings.some(
      (s) => s._id !== args.id && s.status === "in_progress"
    );

    // If no siblings running, pause parent too
    if (!anyStillRunning) {
      const parent = await ctx.db.get(sub.parentId);
      if (parent && parent.status === "in_progress" && parent.timerStartTime) {
        const parentElapsed = Date.now() - parent.timerStartTime;
        if (parent.timerDirection === 'up') {
          await ctx.db.patch(sub.parentId, {
            status: "paused",
            timeLeftAtPause: parentElapsed,
          });
        } else if (parent.timerDuration) {
          const parentRemaining = Math.max(0, parent.timerDuration - parentElapsed);
          await ctx.db.patch(sub.parentId, {
            status: "paused",
            timeLeftAtPause: parentRemaining,
          });
        }
      }
    }
  },
});

export const deleteTodo = mutation({
  args: { id: v.id('todos') },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return;

    const subtasks = await ctx.db
      .query("todos")
      .withIndex("by_parent", (q) => q.eq("parentId", args.id))
      .collect();
      
    for (const sub of subtasks) {
      await ctx.db.delete(sub._id);
    }
    await ctx.db.delete(args.id);
  }
})

// Deleting a checklist item must not destroy the tasks linked beneath it:
// unlink the children back to top level first, then remove the item.
export const deleteChecklistItem = mutation({
  args: { id: v.id('todos') },
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.id);
    if (!existing) return;

    const children = await ctx.db
      .query("todos")
      .withIndex("by_parent", (q) => q.eq("parentId", args.id))
      .collect();

    for (const child of children) {
      await ctx.db.patch(child._id, { parentId: undefined });
    }
    await ctx.db.delete(args.id);
  }
})

export const updateTodo = mutation({
  args: {
    id: v.id('todos'),
    text: v.optional(v.string()),
    description: v.optional(v.string()),
    location: v.optional(v.string()),
    meetingLink: v.optional(v.string()),
    priority: v.optional(v.string()),
    timerDirection: v.optional(v.string()),
    categoryId: v.optional(v.id("projectCategories")),
    subCategoryId: v.optional(v.id("projectSubCategories")),
    goalId: v.optional(v.id("yearlyGoals")),
    type: v.optional(v.string()),
    dueDate: v.optional(v.number()),
    date: v.optional(v.number()),
    userId: v.optional(v.union(v.id("users"), v.string())),
    isCompleted: v.optional(v.boolean()),
    status: v.optional(v.string()),
    timerDuration: v.optional(v.number()),
    timerStartTime: v.optional(v.number()),
    timeLeftAtPause: v.optional(v.number()),
    timerPausedAt: v.optional(v.number()),
    timerSegments: v.optional(
      v.array(
        v.object({
          startedAt: v.number(),
          endedAt: v.optional(v.number()),
        })
      )
    ),
    projectId: v.optional(v.string()),
    parentId: v.optional(v.id("todos")),
    completedAt: v.optional(v.number()),
    hashtags: v.optional(v.array(v.string())),
    repeatPeriod: v.optional(v.string()),
    repeatCount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { id, ...updates } = args;
    const finalUpdates: Record<string, any> = { ...updates };
    // Empty-string or 'none' repeatPeriod is the explicit "clear repeat" signal from
    // the UI — null it out so the doc really stops repeating.
    if (updates.repeatPeriod === '' || updates.repeatPeriod === 'none') {
      finalUpdates.repeatPeriod = undefined;
      finalUpdates.repeatCount = undefined;
    }
    const wasCompleted = updates.status === 'done' || updates.isCompleted === true;
    const wasUncompleted = updates.status && updates.status !== 'done' && updates.isCompleted !== true;
    
    if (wasCompleted) {
      finalUpdates.completedAt = Date.now();
    } else if (wasUncompleted) {
      finalUpdates.completedAt = undefined;
    }
    
    // Get the old todo to compare hashtags
    const oldTodo = await ctx.db.get(id);
    
    await ctx.db.patch(id, finalUpdates as any);

    const updatedAfterPatch = await ctx.db.get(id);
    if (updatedAfterPatch) {
      await scheduleStartReminderIfEligible(ctx, id, updatedAfterPatch);
    }
    
    // Process hashtags if they changed
    if (updates.hashtags !== undefined && args.userId) {
      await ctx.runMutation(internal.topics.processTodoHashtags, {
        userId: args.userId,
        todoId: id,
        hashtags: updates.hashtags,
        projectId: updates.projectId !== undefined ? updates.projectId : oldTodo?.projectId,
        categoryId: updates.categoryId,
        subCategoryId: updates.subCategoryId,
        isNew: false,
      });
      
      // Update topic metrics on completion change
      if (wasCompleted || wasUncompleted) {
        await ctx.runMutation(internal.topics.updateTopicOnCompletion, {
          userId: args.userId,
          todoId: id,
          hashtags: updates.hashtags || oldTodo?.hashtags,
          completed: wasCompleted,
        });
      }
    } else if ((wasCompleted || wasUncompleted) && args.userId && oldTodo?.hashtags) {
      // Hashtags didn't change but completion status did
      await ctx.runMutation(internal.topics.updateTopicOnCompletion, {
        userId: args.userId,
        todoId: id,
        hashtags: oldTodo.hashtags,
        completed: wasCompleted,
      });
    }
  }
})

export const linkProject = mutation({
  args: { id: v.id("todos"), projectId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, { projectId: args.projectId });
  },
});

export const linkTask = mutation({
  args: {
    id: v.id("todos"),
    categoryId: v.optional(v.id("projectCategories")),
    subCategoryId: v.optional(v.id("projectSubCategories")),
    projectId: v.optional(v.string()),
    goalId: v.optional(v.id("yearlyGoals")),
  },
  handler: async (ctx, args) => {
    const { id, ...links } = args;
    const patch: Record<string, any> = {};
    patch.categoryId = links.categoryId !== undefined ? links.categoryId : undefined;
    patch.subCategoryId = links.subCategoryId !== undefined ? links.subCategoryId : undefined;
    patch.projectId = links.projectId !== undefined ? links.projectId : undefined;
    patch.goalId = links.goalId !== undefined ? links.goalId : undefined;
    await ctx.db.patch(id, patch);
  },
});

export const getTasksByGoal = query({
  args: { goalId: v.id("yearlyGoals") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("todos")
      .withIndex("by_goal", (q) => q.eq("goalId", args.goalId))
      .order("desc")
      .collect();
  },
});

export const getTasksByCategory = query({
  args: { categoryId: v.id("projectCategories") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("todos")
      .withIndex("by_category", (q) => q.eq("categoryId", args.categoryId))
      .order("desc")
      .collect();
  },
});

export const getTasksByProject = query({
  args: { projectId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("todos")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .order("desc")
      .collect();
  },
});

export const updateDate = mutation({
  args: { id: v.id("todos"), date: v.number() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.id, { date: args.date });
  },
});

export const clearAllTodos = mutation({
  args: { userId: v.union(v.id("users"), v.string()) },
  handler: async (ctx, args) => {
    const todos = await ctx.db
      .query('todos')
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();

    for (const todo of todos) {
      await ctx.db.delete(todo._id);
    }

    return { deletedCount: todos.length }
  }
})

// ─── Task Checklists ─────────────────────────────────────────────────────────

export const getTaskChecklists = query({
  args: { todoId: v.id("todos") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("taskChecklists")
      .withIndex("by_todo", (q) => q.eq("todoId", args.todoId))
      .collect();
  },
});

export const addTaskChecklistItem = mutation({
  args: {
    userId: v.union(v.id("users"), v.string()),
    todoId: v.id("todos"),
    text: v.string(),
    localId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { localId, ...fields } = args;
    return await insertWithLocalId(ctx, "taskChecklists", localId, {
      ...fields,
      isCompleted: false,
    });
  },
});

export const toggleTaskChecklistItem = mutation({
  args: { id: v.id("taskChecklists") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.id);
    if (!item) return;
    const nextDone = !item.isCompleted;
    await ctx.db.patch(args.id, { isCompleted: nextDone });

    if (nextDone && item.userId) {
      try {
        const dayKey = new Date(Date.now()).toISOString().slice(0, 10);
        await insertPassiveActivityLog(ctx, {
          userId: item.userId,
          dayKey,
          title: item.text,
          bucket: "planned_focus",
          actor: "user",
          durationMs: 5 * 60000,
          isFuzzyDuration: true,
          localId: `auto_tchk_${item._id}_${dayKey}`,
          linkedTodoId: item.todoId,
          linkStatus: "explicit",
        });
      } catch (e) {
        console.warn("Passive checklist log skipped:", e);
      }
    }
  },
});

export const deleteTaskChecklistItem = mutation({
  args: { id: v.id("taskChecklists") },
  handler: async (ctx, args) => {
    const item = await ctx.db.get(args.id);
    if (item) {
      await ctx.db.delete(args.id);
    }
  },
});