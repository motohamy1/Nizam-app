import {
  formatDurationLabel,
  formatLocalDateTime,
  formatLocalTimeOnly,
} from "./spongyTime";

export const MAX_TIMER_SEGMENTS = 64;

export type TimerSegment = { startedAt: number; endedAt?: number };

export type TimerDirection = "up" | "down";

export type TaskStatus =
  | "not_started"
  | "not_done"
  | "in_progress"
  | "paused"
  | "done";

export interface DomainEffect {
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
}

export interface TaskLike {
  _id?: string;
  text: string;
  type?: string;
  status?: TaskStatus | string;
  date?: number;
  dueDate?: number;
  originDayKey?: string;
  timerDuration?: number;
  timerDirection?: string;
  timerStartTime?: number;
  timerFirstStartTime?: number;
  timeLeftAtPause?: number;
  timerPausedAt?: number;
  timerSegments?: TimerSegment[];
  actualDurationMs?: number;
  completedAt?: number;
  parentId?: string;
  priority?: string;
  description?: string;
  location?: string;
  meetingLink?: string;
  repeatPeriod?: string;
  repeatCount?: number;
  projectId?: string;
  categoryId?: string;
  subCategoryId?: string;
  goalId?: string;
  hashtags?: string[];
}

export interface DomainTransitionResult<T> {
  ok: boolean;
  errorCode?: string;
  errorMessage?: string;
  data?: T;
  meta?: Record<string, any>;
}

/**
 * Ensures segment list stays <= MAX_TIMER_SEGMENTS without losing worked time.
 * Any dropped oldest segment durations are returned so callers can fold them
 * into `actualDurationMs` or preserve an accurate baseline.
 */
export function trimSegmentsPreservingDuration(
  segments: TimerSegment[]
): { segments: TimerSegment[]; foldedDroppedMs: number } {
  if (segments.length <= MAX_TIMER_SEGMENTS) {
    return { segments, foldedDroppedMs: 0 };
  }
  const dropCount = segments.length - MAX_TIMER_SEGMENTS;
  let foldedDroppedMs = 0;
  for (let i = 0; i < dropCount; i++) {
    const s = segments[i];
    if (typeof s.endedAt === "number" && s.endedAt > s.startedAt) {
      foldedDroppedMs += s.endedAt - s.startedAt;
    }
  }
  return {
    segments: segments.slice(-MAX_TIMER_SEGMENTS),
    foldedDroppedMs,
  };
}

export function cloneSegments(prev: TimerSegment[] | undefined): TimerSegment[] {
  if (!Array.isArray(prev)) return [];
  return prev
    .filter((s) => s && typeof s.startedAt === "number" && Number.isFinite(s.startedAt))
    .map((s) => ({
      startedAt: s.startedAt,
      ...(typeof s.endedAt === "number" && Number.isFinite(s.endedAt)
        ? { endedAt: Math.max(s.startedAt, s.endedAt) }
        : {}),
    }))
    .sort((a, b) => a.startedAt - b.startedAt);
}

export function openSegment(
  prev: TimerSegment[] | undefined,
  now: number
): { segments: TimerSegment[]; foldedDroppedMs: number } {
  const next = cloneSegments(prev);
  if (next.length > 0 && next[next.length - 1].endedAt === undefined) {
    next[next.length - 1].endedAt = Math.max(next[next.length - 1].startedAt, now);
  }
  next.push({ startedAt: now });
  return trimSegmentsPreservingDuration(next);
}

export function closeSegment(
  prev: TimerSegment[] | undefined,
  fallbackStart: number | undefined,
  now: number
): { segments: TimerSegment[]; foldedDroppedMs: number } {
  const next = cloneSegments(prev);
  if (next.length > 0) {
    const last = next[next.length - 1];
    if (last.endedAt === undefined) {
      last.endedAt = Math.max(last.startedAt, now);
    }
    return trimSegmentsPreservingDuration(next);
  }
  if (typeof fallbackStart === "number" && Number.isFinite(fallbackStart)) {
    return {
      segments: [{ startedAt: Math.min(fallbackStart, now), endedAt: now }],
      foldedDroppedMs: 0,
    };
  }
  return { segments: [], foldedDroppedMs: 0 };
}

export function computeWorkedMs(task: TaskLike, nowMs: number): number {
  const segs = cloneSegments(task.timerSegments);
  const hasOpenSeg = segs.some((s) => s.endedAt === undefined);
  if (
    task.status === "in_progress" &&
    !hasOpenSeg &&
    typeof task.timerStartTime === "number"
  ) {
    return Math.max(0, nowMs - task.timerStartTime);
  }
  if (segs.length > 0) {
    let total = 0;
    for (const s of segs) {
      const end =
        typeof s.endedAt === "number"
          ? s.endedAt
          : task.status === "in_progress"
          ? Math.max(s.startedAt, nowMs)
          : Math.max(s.startedAt, task.timerPausedAt ?? task.completedAt ?? s.startedAt);
      total += Math.max(0, end - s.startedAt);
    }
    return total;
  }

  if (task.status === "in_progress" && typeof task.timerStartTime === "number") {
    return Math.max(0, nowMs - task.timerStartTime);
  }

  if (task.status === "paused" && typeof task.timeLeftAtPause === "number") {
    if (task.timerDirection === "up" || !task.timerDuration) {
      return Math.max(0, task.timeLeftAtPause);
    }
    return Math.max(0, task.timerDuration - task.timeLeftAtPause);
  }

  if (typeof task.actualDurationMs === "number" && task.actualDurationMs > 0) {
    return task.actualDurationMs;
  }

  return 0;
}

export interface CreateTaskDomainInput {
  title: string;
  nowMs: number;
  startMs?: number;
  durationMs?: number;
  timerDirection?: TimerDirection;
  requestedStatus?: TaskStatus;
  startImmediately?: boolean;
  isExplicitlyFlexible?: boolean;
  hasElapsedTimeOnly?: boolean;
  parallel?: boolean;
  dayKey: string;
  fallbackDateMs?: number;
}

export interface CreateTaskDomainOutput {
  status: TaskStatus;
  dueDate?: number;
  date: number;
  timerDuration?: number;
  timerDirection?: TimerDirection;
  timerStartTime?: number;
  timerFirstStartTime?: number;
  timerSegments?: TimerSegment[];
  actualDurationMs?: number;
  completedAt?: number;
  shouldPauseOthers: boolean;
  scheduleDurationMs?: number;
  alreadyElapsed?: boolean;
  plannedEndMs?: number;
  overtimeMs?: number;
}

export function buildCreateTaskState(
  input: CreateTaskDomainInput
): DomainTransitionResult<CreateTaskDomainOutput> {
  const { nowMs, startMs, timerDirection, startImmediately, isExplicitlyFlexible } = input;
  const rawDur =
    typeof input.durationMs === "number" && input.durationMs > 0
      ? Math.round(input.durationMs)
      : undefined;

  // Determine intended status
  let status: TaskStatus =
    input.requestedStatus ?? (startImmediately ? "in_progress" : "not_started");

  // Determine intended direction
  let resolvedDir: TimerDirection | undefined = timerDirection;
  if (!resolvedDir) {
    if (status === "in_progress" && input.hasElapsedTimeOnly && rawDur) {
      resolvedDir = "up";
    } else if (rawDur) {
      resolvedDir = "down";
    } else if (startImmediately || status === "in_progress") {
      resolvedDir = "up";
    }
  }

  // Invariant: countdown ("down") MUST have duration > 0
  if (resolvedDir === "down" && !rawDur) {
    return {
      ok: false,
      errorCode: "COUNTDOWN_REQUIRES_DURATION",
      errorMessage:
        "A countdown (Time Down) task requires a positive duration (e.g. durationMinutes: 30 or 150). Ask the user how long it should run.",
    };
  }

  // Compute effective start timestamp
  let effectiveStartMs: number | undefined = startMs;

  if (status === "in_progress" && resolvedDir === "up" && !effectiveStartMs && rawDur && input.hasElapsedTimeOnly) {
    // Retroactive Time-Up: "I've been working for 2h, track as time up"
    effectiveStartMs = nowMs - rawDur;
  }

  if (effectiveStartMs === undefined && !isExplicitlyFlexible) {
    effectiveStartMs = nowMs;
  }

  // Future task guard: if start time is > 1 min in the future and user didn't explicitly force start
  if (
    status === "in_progress" &&
    effectiveStartMs !== undefined &&
    effectiveStartMs > nowMs + 60_000 &&
    !input.startImmediately
  ) {
    status = "not_started";
  }

  // Retroactive Time-Up (Stopwatch) Invariant:
  // Never store timerDuration on a count-up task, or the UI/domain can misinterpret it as a countdown cap.
  const storedTimerDuration = resolvedDir === "up" ? undefined : rawDur;

  if (status === "done") {
    const start = effectiveStartMs ?? (rawDur ? nowMs - rawDur : nowMs);
    const end = rawDur ? start + rawDur : nowMs;
    const worked = Math.max(60000, end - start);
    return {
      ok: true,
      data: {
        status: "done",
        dueDate: start,
        date: start,
        timerDuration: storedTimerDuration,
        timerDirection: resolvedDir,
        timerFirstStartTime: start,
        timerSegments: [{ startedAt: start, endedAt: end }],
        actualDurationMs: worked,
        completedAt: end,
        shouldPauseOthers: false,
      },
    };
  }

  if (status === "in_progress") {
    const anchorStart = effectiveStartMs ?? nowMs;
    const isCountdown = resolvedDir === "down" && Boolean(storedTimerDuration);
    let alreadyElapsed = false;
    let plannedEndMs: number | undefined;
    let overtimeMs: number | undefined;
    let scheduleDurationMs: number | undefined;

    if (isCountdown && storedTimerDuration) {
      plannedEndMs = anchorStart + storedTimerDuration;
      const elapsed = Math.max(0, nowMs - anchorStart);
      if (elapsed >= storedTimerDuration) {
        alreadyElapsed = true;
        overtimeMs = elapsed - storedTimerDuration;
      } else {
        scheduleDurationMs = Math.max(1000, storedTimerDuration - elapsed);
      }
    }

    return {
      ok: true,
      data: {
        status: "in_progress",
        dueDate: anchorStart,
        date: anchorStart,
        timerDuration: storedTimerDuration,
        timerDirection: resolvedDir ?? "up",
        timerStartTime: anchorStart,
        timerFirstStartTime: anchorStart,
        timerSegments: [{ startedAt: anchorStart }],
        shouldPauseOthers: !input.parallel,
        scheduleDurationMs,
        alreadyElapsed,
        plannedEndMs,
        overtimeMs,
      },
      meta: alreadyElapsed
        ? { alreadyElapsed: true, plannedEndMs, overtimeMinutes: Math.round((overtimeMs || 0) / 60000) }
        : undefined,
    };
  }

  return {
    ok: true,
    data: {
      status,
      dueDate: isExplicitlyFlexible ? undefined : effectiveStartMs,
      date: effectiveStartMs ?? input.fallbackDateMs ?? nowMs,
      timerDuration: storedTimerDuration,
      timerDirection: resolvedDir,
      shouldPauseOthers: false,
      plannedEndMs:
        storedTimerDuration && effectiveStartMs
          ? effectiveStartMs + storedTimerDuration
          : undefined,
    },
  };
}

export interface UpdateTaskDomainInput {
  nowMs: number;
  title?: string;
  description?: string;
  priority?: string;
  location?: string;
  meetingLink?: string;
  startMs?: number;
  endMs?: number;
  scheduledDate?: number;
  durationMs?: number;
  timerDirection?: TimerDirection;
  status?: TaskStatus;
  hasElapsedTimeOnly?: boolean;
  hashtags?: string[];
  projectId?: string;
  categoryId?: string;
  subCategoryId?: string;
  goalId?: string;
  repeatPeriod?: string;
  repeatCount?: number;
  clearFields?: string[];
  parallel?: boolean;
}

export interface UpdateTaskDomainOutput {
  patch: Record<string, any>;
  undoSnapshot: Record<string, any>;
  changedFields: string[];
  shouldPauseOthers: boolean;
  effects: DomainEffect[];
  alreadyElapsed?: boolean;
  plannedEndMs?: number;
  overtimeMs?: number;
}

export function buildUpdateTaskPatch(
  existing: TaskLike,
  input: UpdateTaskDomainInput
): DomainTransitionResult<UpdateTaskDomainOutput> {
  const { nowMs } = input;
  const patch: Record<string, any> = {};
  const undoSnapshot: Record<string, any> = {};
  const effects: DomainEffect[] = [];

  const setField = (key: keyof TaskLike, value: any) => {
    const prev = existing[key];
    if (prev === value) return;
    undoSnapshot[key] = prev === undefined ? null : prev;
    patch[key] = value;
  };

  if (input.title !== undefined && input.title.trim()) {
    setField("text", input.title.trim());
  }
  if (input.description !== undefined) setField("description", input.description);
  if (input.priority !== undefined) setField("priority", input.priority);
  if (input.location !== undefined) setField("location", input.location);
  if (input.meetingLink !== undefined) setField("meetingLink", input.meetingLink);
  if (input.hashtags !== undefined) {
    undoSnapshot.hashtags = existing.hashtags ?? null;
    patch.hashtags = input.hashtags;
  }
  if (input.projectId !== undefined) setField("projectId", input.projectId);
  if (input.categoryId !== undefined) setField("categoryId", input.categoryId);
  if (input.subCategoryId !== undefined) setField("subCategoryId", input.subCategoryId);
  if (input.goalId !== undefined) setField("goalId", input.goalId);

  if (input.repeatPeriod !== undefined) {
    if (input.repeatPeriod === "" || input.repeatPeriod === "none") {
      setField("repeatPeriod", undefined);
      setField("repeatCount", undefined);
    } else {
      setField("repeatPeriod", input.repeatPeriod);
      if (input.repeatCount !== undefined) setField("repeatCount", input.repeatCount);
    }
  } else if (input.repeatCount !== undefined) {
    setField("repeatCount", input.repeatCount);
  }

  if (Array.isArray(input.clearFields)) {
    for (const f of input.clearFields) {
      if (
        f === "projectId" ||
        f === "categoryId" ||
        f === "subCategoryId" ||
        f === "goalId" ||
        f === "dueDate" ||
        f === "location" ||
        f === "meetingLink"
      ) {
        setField(f as keyof TaskLike, undefined);
      } else if (f === "repeatPeriod") {
        setField("repeatPeriod", undefined);
        setField("repeatCount", undefined);
      }
    }
  }

  const nextStatus: TaskStatus =
    input.status ?? ((existing.status as TaskStatus) || "not_started");
  const isRunningAfter = nextStatus === "in_progress";
  const isPausedAfter = nextStatus === "paused";
  const wasRunning = existing.status === "in_progress";

  const requestedDir = input.timerDirection;
  const requestedDur =
    typeof input.durationMs === "number" && input.durationMs > 0
      ? Math.round(input.durationMs)
      : undefined;

  let nextDir: TimerDirection | undefined =
    requestedDir ??
    (existing.timerDirection === "up" || existing.timerDirection === "down"
      ? (existing.timerDirection as TimerDirection)
      : undefined);

  // If user provides a duration without specifying direction on a count-up task, keep explicit direction;
  // if no direction existed at all, default to countdown.
  if (!nextDir && requestedDur) nextDir = "down";

  const existingDur =
    typeof existing.timerDuration === "number" && existing.timerDuration > 0
      ? existing.timerDuration
      : undefined;

  let nextDur: number | undefined = requestedDur ?? existingDur;

  // Invariant: Switching to/keeping countdown requires duration > 0
  if ((requestedDir === "down" || nextDir === "down") && !nextDur) {
    return {
      ok: false,
      errorCode: "COUNTDOWN_REQUIRES_DURATION",
      errorMessage:
        "Cannot use countdown (Time Down) because this task has no timerDuration set yet. Pass durationMinutes > 0 (e.g. from conversation history or ask the user), OR set timerDirection='up' if they want an open elapsed timer.",
    };
  }

  // Retroactive Time-Up guard: keep timerDuration undefined on count-up tasks
  if (requestedDir === "up" && !requestedDur && existingDur) {
    nextDur = undefined;
  }

  // Handle startTime / dueDate re-anchoring
  let targetStartMs = input.startMs;
  if (
    targetStartMs === undefined &&
    input.hasElapsedTimeOnly &&
    requestedDur &&
    requestedDir === "up" &&
    (isRunningAfter || wasRunning)
  ) {
    targetStartMs = nowMs - requestedDur;
    nextDur = undefined;
  }

  const timerTimingChanged =
    targetStartMs !== undefined ||
    requestedDir !== undefined ||
    requestedDur !== undefined ||
    input.status !== undefined;

  // Validate countdown duration is not shorter than already elapsed time
  let effectiveWorkedMs = computeWorkedMs(existing, nowMs);
  if (targetStartMs !== undefined && isRunningAfter) {
    const segs = cloneSegments(existing.timerSegments);
    if (segs.length <= 1) {
      effectiveWorkedMs = Math.max(0, nowMs - targetStartMs);
    } else {
      const priorDelta = targetStartMs - segs[0].startedAt;
      effectiveWorkedMs = Math.max(0, effectiveWorkedMs - priorDelta);
    }
  }

  if (
    nextDir === "down" &&
    nextDur !== undefined &&
    (isRunningAfter || isPausedAfter) &&
    targetStartMs === undefined &&
    requestedDur !== undefined &&
    nextDur < effectiveWorkedMs &&
    nowMs - (existing.timerStartTime ?? nowMs) > 60_000
  ) {
    // Only reject if user shrinks an already-running task significantly below elapsed time
    return {
      ok: false,
      errorCode: "DURATION_LESS_THAN_ELAPSED",
      errorMessage: `Requested duration (${formatDurationLabel(nextDur)}) is shorter than already elapsed time (${formatDurationLabel(effectiveWorkedMs)}). Offer to complete it now, set duration to ${Math.ceil(effectiveWorkedMs / 60000)}m, or shift the start time.`,
    };
  }

  if (targetStartMs !== undefined) {
    setField("dueDate", targetStartMs);
    setField("date", input.scheduledDate ?? targetStartMs);
  } else if (input.scheduledDate !== undefined) {
    setField("date", input.scheduledDate);
  }

  if (requestedDir !== undefined) {
    setField("timerDirection", nextDir);
  } else if (nextDir && !existing.timerDirection && nextDur) {
    setField("timerDirection", nextDir);
  }

  if (nextDir === "up" && requestedDir === "up") {
    setField("timerDuration", undefined);
  } else if (requestedDur !== undefined && nextDir !== "up") {
    setField("timerDuration", nextDur);
  }

  let shouldPauseOthers = false;
  let alreadyElapsed = false;
  let plannedEndMs: number | undefined;
  let overtimeMs: number | undefined;

  if (timerTimingChanged) {
    if (nextStatus === "done") {
      const hasExplicitRange =
        targetStartMs !== undefined ||
        input.endMs !== undefined ||
        requestedDur !== undefined;

      if (hasExplicitRange) {
        const finalStart =
          targetStartMs ??
          existing.timerFirstStartTime ??
          existing.dueDate ??
          (requestedDur ? nowMs - requestedDur : nowMs);
        const finalEnd =
          input.endMs !== undefined && input.endMs > finalStart
            ? input.endMs
            : requestedDur
            ? finalStart + requestedDur
            : Math.max(finalStart + 60000, nowMs);
        const finalWorked = Math.max(60000, finalEnd - finalStart);

        setField("dueDate", finalStart);
        setField("date", input.scheduledDate ?? finalStart);
        setField("timerFirstStartTime", finalStart);
        setField("completedAt", finalEnd);
        setField("actualDurationMs", finalWorked);
        undoSnapshot.timerSegments = existing.timerSegments ?? null;
        patch.timerSegments = [{ startedAt: finalStart, endedAt: finalEnd }];
      } else if (wasRunning && typeof existing.timerStartTime === "number") {
        setField("actualDurationMs", Math.max(0, computeWorkedMs(existing, nowMs)));
        const closed = closeSegment(existing.timerSegments, existing.timerStartTime, nowMs);
        undoSnapshot.timerSegments = existing.timerSegments ?? null;
        patch.timerSegments = closed.segments;
        setField("completedAt", existing.completedAt ?? nowMs);
      } else {
        setField("completedAt", existing.completedAt ?? nowMs);
      }
      setField("status", "done");
      setField("timerStartTime", undefined);
      setField("timeLeftAtPause", undefined);
      setField("timerPausedAt", undefined);
      if (existing._id) effects.push({ type: "cancel_timer", taskId: existing._id });
    } else if (nextStatus === "paused") {
      if (wasRunning) {
        const worked = targetStartMs !== undefined ? Math.max(0, nowMs - targetStartMs) : computeWorkedMs(existing, nowMs);
        setField("status", "paused");
        setField("timerPausedAt", nowMs);
        setField("timerStartTime", undefined);
        const closed = closeSegment(existing.timerSegments, targetStartMs ?? existing.timerStartTime, nowMs);
        undoSnapshot.timerSegments = existing.timerSegments ?? null;
        patch.timerSegments = closed.segments;
        setField(
          "timeLeftAtPause",
          nextDir === "up" || !nextDur ? worked : Math.max(0, nextDur - worked)
        );
        if (existing._id) effects.push({ type: "cancel_timer", taskId: existing._id });
      } else {
        // Recomputing paused task fields
        if (targetStartMs !== undefined) {
          setField("timerFirstStartTime", targetStartMs);
          const segs = cloneSegments(existing.timerSegments);
          if (segs.length > 0) {
            segs[0].startedAt = targetStartMs;
            undoSnapshot.timerSegments = existing.timerSegments ?? null;
            patch.timerSegments = segs;
          }
        }
        if (nextDir === "up") {
          setField("timeLeftAtPause", effectiveWorkedMs);
        } else if (nextDur !== undefined) {
          setField("timeLeftAtPause", Math.max(0, nextDur - effectiveWorkedMs));
        }
      }
    } else if (nextStatus === "in_progress") {
      shouldPauseOthers = !wasRunning && !input.parallel;
      const effDir: TimerDirection = nextDir ?? (nextDur ? "down" : "up");
      setField("status", "in_progress");
      setField("timerDirection", effDir);
      setField("timeLeftAtPause", undefined);
      setField("timerPausedAt", undefined);
      if (existing.completedAt !== undefined) {
        setField("completedAt", undefined);
      }
      if (existing.status === "done" && existing.actualDurationMs !== undefined) {
        setField("actualDurationMs", undefined);
      }

      // Preserve existing segments if re-anchoring an active task with a valid live tail;
      // otherwise reset cleanly to a single open segment so stale closed segments never break duration/UI.
      const prevSegs = cloneSegments(existing.timerSegments);
      let newTimerStart: number;
      let preservedMultiSeg = false;

      if (targetStartMs !== undefined) {
        newTimerStart = targetStartMs;
        setField("timerFirstStartTime", targetStartMs);
        const hasLiveTail =
          wasRunning &&
          prevSegs.length > 1 &&
          prevSegs[prevSegs.length - 1].endedAt === undefined &&
          typeof prevSegs[0].endedAt === "number" &&
          prevSegs[0].endedAt > targetStartMs;
        if (hasLiveTail) {
          preservedMultiSeg = true;
          undoSnapshot.timerSegments = existing.timerSegments ?? null;
          patch.timerSegments = [
            { ...prevSegs[0], startedAt: targetStartMs },
            ...prevSegs.slice(1),
          ];
        } else {
          undoSnapshot.timerSegments = existing.timerSegments ?? null;
          patch.timerSegments = [{ startedAt: targetStartMs }];
        }
      } else if (wasRunning) {
        // Keep the existing running clock anchor (do NOT reset to nowMs!)
        newTimerStart = existing.timerStartTime ?? nowMs;
        if (prevSegs.length > 0 && prevSegs[prevSegs.length - 1].endedAt !== undefined) {
          undoSnapshot.timerSegments = existing.timerSegments ?? null;
          patch.timerSegments = [{ startedAt: newTimerStart }];
        }
      } else if (existing.status === "paused") {
        // Resuming from paused: preserve elapsed worked time seamlessly
        newTimerStart = nowMs - effectiveWorkedMs;
        const opened = openSegment(existing.timerSegments, nowMs);
        undoSnapshot.timerSegments = existing.timerSegments ?? null;
        patch.timerSegments = opened.segments;
        if (!existing.timerFirstStartTime) setField("timerFirstStartTime", newTimerStart);
      } else {
        newTimerStart = existing.dueDate && existing.dueDate <= nowMs ? existing.dueDate : nowMs;
        setField("timerFirstStartTime", existing.timerFirstStartTime ?? newTimerStart);
        undoSnapshot.timerSegments = existing.timerSegments ?? null;
        patch.timerSegments = [{ startedAt: newTimerStart }];
      }

      setField("timerStartTime", newTimerStart);

      if (existing._id) effects.push({ type: "cancel_timer", taskId: existing._id });
      if (effDir === "down" && nextDur) {
        const workedNow =
          preservedMultiSeg || (prevSegs.length > 1 && targetStartMs === undefined)
            ? effectiveWorkedMs
            : Math.max(0, nowMs - newTimerStart);
        plannedEndMs = nowMs + Math.max(0, nextDur - workedNow);
        if (workedNow >= nextDur) {
          alreadyElapsed = true;
          overtimeMs = workedNow - nextDur;
        } else {
          const remainingMs = Math.max(1000, nextDur - workedNow);
          if (existing._id) {
            effects.push({
              type: "schedule_timer",
              taskId: existing._id,
              title: (patch.text as string) ?? existing.text,
              durationMs: remainingMs,
            });
          }
        }
      }
    } else if (nextStatus === "not_started" || nextStatus === "not_done") {
      setField("status", nextStatus);
      setField("timerStartTime", undefined);
      setField("timeLeftAtPause", undefined);
      setField("timerPausedAt", undefined);
      if (existing._id) effects.push({ type: "cancel_timer", taskId: existing._id });
    }
  }

  const changedFields = Object.keys(patch);
  if (changedFields.length === 0) {
    return {
      ok: false,
      errorCode: "NO_CHANGES_APPLIED",
      errorMessage:
        "No fields actually changed — the task already matches those values. Do not claim an update happened.",
      meta: { currentStatus: existing.status, currentDirection: existing.timerDirection },
    };
  }

  return {
    ok: true,
    data: {
      patch,
      undoSnapshot,
      changedFields,
      shouldPauseOthers,
      effects,
      alreadyElapsed,
      plannedEndMs,
      overtimeMs,
    },
    meta: alreadyElapsed
      ? { alreadyElapsed: true, plannedEndMs, overtimeMinutes: Math.round((overtimeMs || 0) / 60000) }
      : undefined,
  };
}

export type AddWorkSessionMode =
  | "append_timed"
  | "append_fuzzy"
  | "extend_last_segment";

export interface AddWorkSessionInput {
  mode: AddWorkSessionMode;
  nowMs: number;
  startMs?: number;
  endMs?: number;
  durationMs: number;
  stillWorking?: boolean;
}

export interface AddWorkSessionOutput {
  patch: Record<string, any>;
  undoSnapshot: Record<string, any>;
  sessionStartMs?: number;
  sessionEndMs?: number;
  addedMs: number;
  totalWorkedMs: number;
  collisionWindow?: { startMs: number; endMs: number };
  shouldPauseOthers: boolean;
  effects: DomainEffect[];
}

export function buildAddWorkSessionTransition(
  existing: TaskLike,
  input: AddWorkSessionInput
): DomainTransitionResult<AddWorkSessionOutput> {
  const addedMs = Math.round(input.durationMs);
  if (!Number.isFinite(addedMs) || addedMs <= 0) {
    return {
      ok: false,
      errorCode: "INVALID_DURATION",
      errorMessage: "Work session duration must be greater than 0 minutes.",
    };
  }

  const prevSegs = cloneSegments(existing.timerSegments);
  const prevActual =
    typeof existing.actualDurationMs === "number" && existing.actualDurationMs > 0
      ? existing.actualDurationMs
      : computeWorkedMs(existing, input.nowMs);

  const undoSnapshot: Record<string, any> = {
    status: existing.status ?? null,
    actualDurationMs: existing.actualDurationMs ?? null,
    timerSegments: existing.timerSegments ?? null,
    timerStartTime: existing.timerStartTime ?? null,
    timerFirstStartTime: existing.timerFirstStartTime ?? null,
    timerDirection: existing.timerDirection ?? null,
    completedAt: existing.completedAt ?? null,
  };

  if (input.mode === "append_fuzzy") {
    const totalWorkedMs = prevActual + addedMs;
    return {
      ok: true,
      data: {
        patch: { actualDurationMs: totalWorkedMs },
        undoSnapshot,
        addedMs,
        totalWorkedMs,
        shouldPauseOthers: false,
        effects: [],
      },
    };
  }

  if (input.mode === "extend_last_segment") {
    let segs = [...prevSegs];
    if (segs.length === 0) {
      const start =
        existing.timerFirstStartTime ??
        existing.dueDate ??
        (input.nowMs - prevActual - addedMs);
      const end = start + prevActual;
      segs = [{ startedAt: start, endedAt: end }];
    }
    const lastIdx = segs.length - 1;
    const oldEnd = segs[lastIdx].endedAt ?? input.nowMs;
    const newEnd = input.endMs && input.endMs > oldEnd ? input.endMs : oldEnd + addedMs;
    const actualAdded = Math.max(0, newEnd - oldEnd);
    segs[lastIdx] = { ...segs[lastIdx], endedAt: newEnd };
    const totalWorkedMs = segs.reduce(
      (sum, s) => sum + Math.max(0, (s.endedAt ?? input.nowMs) - s.startedAt),
      0
    );
    const trimmed = trimSegmentsPreservingDuration(segs);

    return {
      ok: true,
      data: {
        patch: {
          timerSegments: trimmed.segments,
          actualDurationMs: totalWorkedMs,
          ...(existing.status === "done" ? { completedAt: newEnd } : {}),
        },
        undoSnapshot,
        sessionStartMs: oldEnd,
        sessionEndMs: newEnd,
        addedMs: actualAdded,
        totalWorkedMs,
        collisionWindow: { startMs: oldEnd, endMs: newEnd },
        shouldPauseOthers: false,
        effects: [],
      },
    };
  }

  // mode === "append_timed"
  const sessionStart = input.startMs ?? input.nowMs - addedMs;
  const sessionEnd = input.stillWorking
    ? undefined
    : input.endMs && input.endMs > sessionStart
    ? input.endMs
    : sessionStart + addedMs;

  const baseSegs =
    prevSegs.length > 0
      ? prevSegs
      : prevActual > 0
      ? [
          {
            startedAt: existing.timerFirstStartTime ?? existing.dueDate ?? sessionStart - prevActual - 60000,
            endedAt:
              (existing.timerFirstStartTime ?? existing.dueDate ?? sessionStart - prevActual - 60000) +
              prevActual,
          },
        ]
      : [];

  const nextSegsRaw: TimerSegment[] = [
    ...baseSegs,
    sessionEnd !== undefined
      ? { startedAt: sessionStart, endedAt: sessionEnd }
      : { startedAt: sessionStart },
  ].sort((a, b) => a.startedAt - b.startedAt);

  const trimmed = trimSegmentsPreservingDuration(nextSegsRaw);
  const actualAdded =
    sessionEnd !== undefined
      ? Math.max(0, sessionEnd - sessionStart)
      : Math.max(0, input.nowMs - sessionStart);
  const totalWorkedMs = prevActual + actualAdded;

  const patch: Record<string, any> = {
    timerSegments: trimmed.segments,
    actualDurationMs: totalWorkedMs,
    timerFirstStartTime: existing.timerFirstStartTime ?? nextSegsRaw[0].startedAt,
  };
  const effects: DomainEffect[] = [];

  if (input.stillWorking) {
    patch.status = "in_progress";
    patch.completedAt = undefined;
    patch.timerPausedAt = undefined;
    patch.timeLeftAtPause = undefined;
    patch.timerStartTime = sessionStart;
    if (!existing.timerDirection) patch.timerDirection = "up";
  }

  return {
    ok: true,
    data: {
      patch,
      undoSnapshot,
      sessionStartMs: sessionStart,
      sessionEndMs: sessionEnd ?? input.nowMs,
      addedMs: actualAdded,
      totalWorkedMs,
      collisionWindow: {
        startMs: sessionStart,
        endMs: sessionEnd ?? input.nowMs,
      },
      shouldPauseOthers: Boolean(input.stillWorking),
      effects,
    },
  };
}

export function buildCarveBreakTransition(
  existing: TaskLike,
  breakStartMs: number,
  breakEndMs: number,
  nowMs: number
): DomainTransitionResult<{
  patch: Record<string, any>;
  undoSnapshot: Record<string, any>;
  breakDurationMs: number;
  effects: DomainEffect[];
}> {
  if (breakEndMs <= breakStartMs) {
    return {
      ok: false,
      errorCode: "INVALID_BREAK_WINDOW",
      errorMessage: "Break end time must be after break start time.",
    };
  }

  const breakDurMs = breakEndMs - breakStartMs;
  const origSegs = cloneSegments(existing.timerSegments);
  const workingSegs: TimerSegment[] =
    origSegs.length > 0
      ? origSegs
      : existing.timerStartTime
      ? [{ startedAt: existing.timerStartTime, endedAt: existing.status === "in_progress" ? undefined : existing.completedAt ?? nowMs }]
      : [];

  if (workingSegs.length === 0) {
    return {
      ok: false,
      errorCode: "NO_ACTIVE_SEGMENT",
      errorMessage: "This task has no recorded work interval to carve a break from.",
    };
  }

  const nextSegs: TimerSegment[] = [];
  let carved = false;

  for (const seg of workingSegs) {
    const effEnd = seg.endedAt ?? nowMs;
    if (breakEndMs <= seg.startedAt || breakStartMs >= effEnd) {
      nextSegs.push(seg);
      continue;
    }
    carved = true;
    if (breakStartMs > seg.startedAt) {
      nextSegs.push({ startedAt: seg.startedAt, endedAt: breakStartMs });
    }
    if (seg.endedAt === undefined) {
      // Currently open segment: resume after break
      if (breakEndMs <= nowMs) {
        nextSegs.push({ startedAt: breakEndMs });
      }
    } else if (breakEndMs < seg.endedAt) {
      nextSegs.push({ startedAt: breakEndMs, endedAt: seg.endedAt });
    }
  }

  if (!carved) {
    return {
      ok: false,
      errorCode: "BREAK_OUTSIDE_TASK",
      errorMessage: "The specified break window does not overlap this task's work session.",
    };
  }

  const trimmed = trimSegmentsPreservingDuration(nextSegs);
  const newWorkedMs = trimmed.segments.reduce(
    (sum, s) => sum + Math.max(0, (s.endedAt ?? nowMs) - s.startedAt),
    0
  );

  const undoSnapshot: Record<string, any> = {
    timerSegments: existing.timerSegments ?? null,
    timerStartTime: existing.timerStartTime ?? null,
    actualDurationMs: existing.actualDurationMs ?? null,
  };
  const patch: Record<string, any> = {
    timerSegments: trimmed.segments,
    actualDurationMs: newWorkedMs,
  };
  const effects: DomainEffect[] = [];

  if (existing.status === "in_progress") {
    patch.timerStartTime = nowMs - newWorkedMs;
    if (existing._id) effects.push({ type: "cancel_timer", taskId: existing._id });
    if (existing.timerDirection !== "up" && existing.timerDuration && existing._id) {
      const rem = Math.max(1000, existing.timerDuration - newWorkedMs);
      effects.push({
        type: "schedule_timer",
        taskId: existing._id,
        title: existing.text,
        durationMs: rem,
      });
    }
  }

  return {
    ok: true,
    data: {
      patch,
      undoSnapshot,
      breakDurationMs: breakDurMs,
      effects,
    },
  };
}

export interface TimelineCollision {
  id: string;
  kind: "fixed_event" | "flexible_planned_task" | "active_task" | "past_log";
  title: string;
  startMs: number;
  endMs: number;
}

export interface ShiftInstruction {
  taskId: string;
  title: string;
  oldStartMs: number;
  newStartMs: number;
  durationMs: number;
}

/**
 * Computes a sequential ripple shift plan for overlapping flexible planned tasks,
 * jumping cleanly around fixed events (meetings, appointments, reminders).
 */
export function computeRippleShiftPlan(
  flexibleTasks: Array<{ id: string; title: string; startMs: number; endMs: number }>,
  fixedEvents: Array<{ startMs: number; endMs: number }>,
  boundaryEndMs: number
): ShiftInstruction[] {
  const sortedFlex = [...flexibleTasks].sort((a, b) => a.startMs - b.startMs);
  const sortedFixed = [...fixedEvents].sort((a, b) => a.startMs - b.startMs);
  const shifts: ShiftInstruction[] = [];
  let cursor = boundaryEndMs;

  for (const task of sortedFlex) {
    if (task.startMs >= cursor) {
      cursor = Math.max(cursor, task.endMs);
      continue;
    }
    const dur = Math.max(15 * 60000, task.endMs - task.startMs);
    let candidate = cursor;

    // Jump over any fixed event that this shifted slot would hit
    for (const fixed of sortedFixed) {
      if (candidate < fixed.endMs && candidate + dur > fixed.startMs) {
        candidate = fixed.endMs;
      }
    }

    shifts.push({
      taskId: task.id,
      title: task.title,
      oldStartMs: task.startMs,
      newStartMs: candidate,
      durationMs: dur,
    });
    cursor = candidate + dur;
  }

  return shifts;
}

export function summarizeTaskState(
  task: TaskLike,
  nowMs: number,
  timeZoneOffsetMins: number
): Record<string, any> {
  const workedMs = computeWorkedMs(task, nowMs);
  const dir =
    task.timerDirection === "up"
      ? "up"
      : task.timerDirection === "down" || (task.timerDuration && task.timerDuration > 0)
      ? "down"
      : undefined;
  const durMs = typeof task.timerDuration === "number" && task.timerDuration > 0 ? task.timerDuration : undefined;
  const remainingMs =
    dir === "down" && durMs !== undefined
      ? task.status === "done"
        ? 0
        : Math.max(0, durMs - workedMs)
      : undefined;
  const anchorStart =
    task.timerFirstStartTime ?? task.timerStartTime ?? task.dueDate;
  const expectedEndMs =
    dir === "down" && durMs !== undefined && task.status !== "done"
      ? task.status === "in_progress"
        ? nowMs + (remainingMs ?? 0)
        : anchorStart
        ? anchorStart + durMs
        : undefined
      : undefined;

  return {
    id: task._id,
    title: task.text,
    type: task.type || "task",
    status: task.status || "not_started",
    ...(dir ? { timerDirection: dir } : {}),
    ...(durMs ? { durationMinutes: Math.round(durMs / 60000) } : {}),
    ...(anchorStart ? { startLocal: formatLocalTimeOnly(anchorStart, timeZoneOffsetMins), startDateTime: formatLocalDateTime(anchorStart, timeZoneOffsetMins) } : {}),
    ...(expectedEndMs ? { expectedEndLocal: formatLocalTimeOnly(expectedEndMs, timeZoneOffsetMins) } : {}),
    ...(workedMs > 0 ? { elapsedMinutes: Math.round(workedMs / 60000) } : {}),
    ...(remainingMs !== undefined ? { remainingMinutes: Math.round(remainingMs / 60000) } : {}),
    ...(Array.isArray(task.timerSegments) && task.timerSegments.length > 0
      ? { segmentCount: task.timerSegments.length }
      : {}),
  };
}

export function findSequentialSlotStartMs(
  existingIntervals: Array<{ startMs: number; endMs: number }>,
  durationMs: number,
  nowMs: number,
  minStartMs?: number
): number {
  const roundedNow = Math.ceil(nowMs / (5 * 60000)) * (5 * 60000);
  let candidate =
    typeof minStartMs === "number" && Number.isFinite(minStartMs)
      ? Math.max(roundedNow, minStartMs)
      : roundedNow;

  const valid = existingIntervals
    .filter((iv) => Number.isFinite(iv.startMs) && Number.isFinite(iv.endMs) && iv.endMs > iv.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  const dur = Math.max(60000, durationMs);
  for (let i = 0; i < 40; i++) {
    const candidateEnd = candidate + dur;
    const hit = valid.find((iv) => candidate < iv.endMs && candidateEnd > iv.startMs);
    if (!hit) break;
    const next = Math.ceil(hit.endMs / (5 * 60000)) * (5 * 60000);
    if (next <= candidate) break;
    candidate = next;
  }
  return candidate;
}

export function buildTaskReceiptSummary(
  verb: string,
  task: TaskLike,
  nowMs: number,
  timeZoneOffsetMins: number
): string {
  const s = summarizeTaskState(task, nowMs, timeZoneOffsetMins);
  const parts: string[] = [`${verb}: ${task.text}`];
  if (task.status === "done") {
    const startPart = s.startLocal || "";
    const endPart =
      typeof task.completedAt === "number"
        ? `→${formatLocalTimeOnly(task.completedAt, timeZoneOffsetMins)}`
        : "";
    const durPart =
      typeof s.elapsedMinutes === "number" && s.elapsedMinutes > 0
        ? ` (${formatDurationLabel(s.elapsedMinutes * 60000)})`
        : "";
    if (startPart || durPart) {
      parts.push(`${startPart}${endPart}${durPart}`.trim());
    }
    return parts.join(" · ");
  }
  if (s.timerDirection === "down") {
    const startPart = s.startLocal ? `${s.startLocal}` : "";
    const endPart = s.expectedEndLocal ? `→${s.expectedEndLocal}` : "";
    const remPart =
      typeof s.remainingMinutes === "number" && task.status !== "done"
        ? ` (${formatDurationLabel(s.remainingMinutes * 60000)} left)`
        : "";
    parts.push(`Countdown ${startPart}${endPart}${remPart}`.trim());
  } else if (s.timerDirection === "up") {
    const startPart = s.startLocal ? ` from ${s.startLocal}` : "";
    const elPart =
      typeof s.elapsedMinutes === "number" && s.elapsedMinutes > 0
        ? ` (${formatDurationLabel(s.elapsedMinutes * 60000)} elapsed)`
        : "";
    parts.push(`Time Up${startPart}${elPart}`);
  } else if (s.startLocal) {
    parts.push(`at ${s.startLocal}`);
  }
  return parts.join(" · ");
}
