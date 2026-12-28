import { isExplicitClockTime, type TimerSegment } from './timerActions';

export const LONG_PAUSE_SPLIT_MS = 60 * 60 * 1000;
const MIN_HISTORICAL_PAUSE_GAP_MS = 15 * 1000;
const MIN_LIVE_PAUSE_GAP_MS = 1000;

export type TaskSliceKind = 'work' | 'pause' | 'planned_remaining';

export interface TaskTimelineSlice {
  kind: TaskSliceKind;
  startMs: number;
  endMs: number;
  isLive?: boolean;
}

export interface TaskTimelineGroup {
  partIndex: number;
  totalParts: number;
  startMs: number;
  endMs: number;
  slices: TaskTimelineSlice[];
  pausedBeforeMs?: number;
}

export interface TaskTimelineModel {
  isCountdown: boolean;
  isCountUp: boolean;
  status: string;
  durationMs: number;
  workedMs: number;
  remainingMs: number;
  progress: number;
  anchorStartMs: number;
  expectedEndMs: number;
  hasLongPauseSplit: boolean;
  groups: TaskTimelineGroup[];
}

export interface SequentialDefaultStartResult {
  hasOverlap: boolean;
  conflictingTaskTitle: string | null;
  suggestedStartMs: number;
  concurrentStartMs: number;
}

interface RawWorkSegment {
  startMs: number;
  endMs: number;
  isLive: boolean;
}

function finalizeGroups(rawGroups: Array<{ slices: TaskTimelineSlice[]; pausedBeforeMs?: number }>): TaskTimelineGroup[] {
  const nonEmpty = rawGroups.filter((g) => g.slices.length > 0);
  const totalParts = nonEmpty.length;
  return nonEmpty.map((g, idx) => {
    let minStart = g.slices[0].startMs;
    let maxEnd = g.slices[0].endMs;
    for (const s of g.slices) {
      if (s.startMs < minStart) minStart = s.startMs;
      if (s.endMs > maxEnd) maxEnd = s.endMs;
    }
    return {
      partIndex: idx,
      totalParts,
      startMs: minStart,
      endMs: maxEnd,
      slices: g.slices,
      ...(g.pausedBeforeMs !== undefined ? { pausedBeforeMs: g.pausedBeforeMs } : {}),
    };
  });
}

function isSameCalendarDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function computeTaskTimelineSlices(
  todo: any,
  nowMs: number,
  fallbackAnchorMs?: number
): TaskTimelineModel {
  const status: string = todo?.status || 'not_started';
  const durationMs: number =
    typeof todo?.timerDuration === 'number' && todo.timerDuration > 0
      ? todo.timerDuration
      : 0;
  const isCountdown = todo?.timerDirection !== 'up' && durationMs > 0;
  const isCountUp =
    todo?.timerDirection === 'up' ||
    (!isCountdown && (status === 'in_progress' || status === 'paused'));

  const baseAnchorMs = isExplicitClockTime(todo?.dueDate)
    ? (todo.dueDate as number)
    : typeof fallbackAnchorMs === 'number' && Number.isFinite(fallbackAnchorMs)
    ? fallbackAnchorMs
    : typeof todo?._creationTime === 'number' && Number.isFinite(todo._creationTime)
    ? todo._creationTime
    : nowMs;

  const workSegments: RawWorkSegment[] = [];
  const rawSegs: TimerSegment[] | undefined = Array.isArray(todo?.timerSegments)
    ? todo.timerSegments
    : undefined;

  if (rawSegs && rawSegs.length > 0) {
    const sorted = [...rawSegs]
      .filter((s) => s && typeof s.startedAt === 'number' && Number.isFinite(s.startedAt))
      .sort((a, b) => a.startedAt - b.startedAt);
    for (const seg of sorted) {
      const hasEnd = typeof seg.endedAt === 'number' && Number.isFinite(seg.endedAt);
      const isLive = !hasEnd && status === 'in_progress';
      const endMs = hasEnd
        ? Math.max(seg.startedAt, seg.endedAt as number)
        : Math.max(seg.startedAt, isLive ? nowMs : (todo?.timerPausedAt ?? todo?.completedAt ?? nowMs));
      if (!isLive && endMs <= seg.startedAt) continue;
      workSegments.push({ startMs: seg.startedAt, endMs, isLive });
    }
    if (
      status === 'in_progress' &&
      typeof todo?.timerStartTime === 'number' &&
      !workSegments.some((s) => s.isLive)
    ) {
      const liveStart = Math.min(todo.timerStartTime, nowMs);
      const kept =
        todo.timerFirstStartTime === todo.timerStartTime
          ? []
          : workSegments.filter(
              (s) => s.endMs <= liveStart && isSameCalendarDay(s.endMs, liveStart)
            );
      workSegments.length = 0;
      workSegments.push(...kept, { startMs: liveStart, endMs: nowMs, isLive: true });
    }
  } else if (status === 'in_progress' && typeof todo?.timerStartTime === 'number') {
    const worked = Math.max(0, nowMs - todo.timerStartTime);
    const preferredStart =
      typeof todo.timerFirstStartTime === 'number'
        ? Math.min(todo.timerFirstStartTime, nowMs)
        : todo.timerStartTime;
    const startMs = Math.max(preferredStart, nowMs - worked);
    workSegments.push({ startMs, endMs: nowMs, isLive: true });
  } else if (status === 'paused') {
    const worked = isCountdown
      ? Math.max(0, durationMs - (typeof todo?.timeLeftAtPause === 'number' ? todo.timeLeftAtPause : durationMs))
      : Math.max(0, typeof todo?.timeLeftAtPause === 'number' ? todo.timeLeftAtPause : 0);
    if (worked > 0) {
      const startMs =
        typeof todo?.timerFirstStartTime === 'number'
          ? todo.timerFirstStartTime
          : baseAnchorMs;
      const endMs = Math.min(nowMs, startMs + worked);
      workSegments.push({ startMs: Math.min(startMs, endMs), endMs, isLive: false });
    }
  } else if (
    status === 'done' &&
    typeof todo?.actualDurationMs === 'number' &&
    todo.actualDurationMs > 0
  ) {
    const endMs = typeof todo?.completedAt === 'number' ? todo.completedAt : nowMs;
    const startMs =
      typeof todo?.timerFirstStartTime === 'number'
        ? Math.min(todo.timerFirstStartTime, endMs)
        : endMs - todo.actualDurationMs;
    workSegments.push({ startMs, endMs, isLive: false });
  }

  let totalWorkedMs = 0;
  for (const seg of workSegments) {
    totalWorkedMs += Math.max(0, seg.endMs - seg.startMs);
  }

  // Not started and no historical work segments -> clean hollow planned countdown
  if (status === 'not_started' && workSegments.length === 0) {
    const plannedEnd = baseAnchorMs + (isCountdown ? durationMs : 0);
    const groups = finalizeGroups(
      isCountdown
        ? [
            {
              slices: [
                {
                  kind: 'planned_remaining',
                  startMs: baseAnchorMs,
                  endMs: plannedEnd,
                },
              ],
            },
          ]
        : []
    );
    return {
      isCountdown,
      isCountUp,
      status,
      durationMs,
      workedMs: 0,
      remainingMs: isCountdown ? durationMs : 0,
      progress: 0,
      anchorStartMs: baseAnchorMs,
      expectedEndMs: plannedEnd,
      hasLongPauseSplit: false,
      groups,
    };
  }

  // Reconcile workedMs / remainingMs so paused/legacy tasks with authoritative timeLeftAtPause stay accurate
  let workedMs = totalWorkedMs;
  if (isCountdown && status === 'paused' && typeof todo?.timeLeftAtPause === 'number' && workSegments.length === 0) {
    workedMs = Math.max(0, durationMs - todo.timeLeftAtPause);
  }
  const remainingMs = isCountdown
    ? status === 'done'
      ? 0
      : Math.max(0, durationMs - workedMs)
    : 0;
  const progress = isCountdown && durationMs > 0
    ? status === 'done'
      ? 1
      : Math.max(0, Math.min(1, workedMs / durationMs))
    : status === 'done'
    ? 1
    : 0;

  const rawGroups: Array<{ slices: TaskTimelineSlice[]; pausedBeforeMs?: number }> = [];
  let currentGroup: { slices: TaskTimelineSlice[]; pausedBeforeMs?: number } = { slices: [] };
  let hasLongPauseSplit = false;

  for (let i = 0; i < workSegments.length; i++) {
    const seg = workSegments[i];
    if (i > 0) {
      const prev = workSegments[i - 1];
      const gap = Math.max(0, seg.startMs - prev.endMs);
      if (gap > LONG_PAUSE_SPLIT_MS) {
        hasLongPauseSplit = true;
        rawGroups.push(currentGroup);
        currentGroup = { slices: [], pausedBeforeMs: gap };
      } else if (gap >= MIN_HISTORICAL_PAUSE_GAP_MS) {
        currentGroup.slices.push({
          kind: 'pause',
          startMs: prev.endMs,
          endMs: seg.startMs,
        });
      }
    }
    if (seg.endMs > seg.startMs || seg.isLive) {
      const segEnd = Math.max(seg.startMs, seg.endMs);
      const prevSlice = currentGroup.slices[currentGroup.slices.length - 1];
      // Coalesce consecutive work slices when there was no pause slice between them
      // so tiny adjacent slivers never steal rounded start caps on the wheel.
      if (prevSlice && prevSlice.kind === 'work') {
        prevSlice.endMs = Math.max(prevSlice.endMs, segEnd);
        if (seg.isLive) prevSlice.isLive = true;
      } else {
        currentGroup.slices.push({
          kind: 'work',
          startMs: seg.startMs,
          endMs: segEnd,
          ...(seg.isLive ? { isLive: true } : {}),
        });
      }
    }
  }

  const lastWorkEnd = workSegments.length > 0 ? workSegments[workSegments.length - 1].endMs : undefined;

  if (status === 'paused') {
    const pauseStart =
      typeof todo?.timerPausedAt === 'number' && Number.isFinite(todo.timerPausedAt)
        ? Math.min(todo.timerPausedAt, nowMs)
        : lastWorkEnd !== undefined
        ? Math.min(lastWorkEnd, nowMs)
        : baseAnchorMs;
    const liveGap = Math.max(0, nowMs - pauseStart);
    if (liveGap > LONG_PAUSE_SPLIT_MS) {
      hasLongPauseSplit = true;
      if (currentGroup.slices.length > 0) {
        rawGroups.push(currentGroup);
      }
      currentGroup = { slices: [], pausedBeforeMs: liveGap };
      if (isCountdown && remainingMs > 0) {
        currentGroup.slices.push({
          kind: 'planned_remaining',
          startMs: nowMs,
          endMs: nowMs + remainingMs,
        });
      }
    } else {
      if (liveGap >= MIN_LIVE_PAUSE_GAP_MS) {
        currentGroup.slices.push({
          kind: 'pause',
          startMs: pauseStart,
          endMs: nowMs,
          isLive: true,
        });
      }
      if (isCountdown && remainingMs > 0) {
        currentGroup.slices.push({
          kind: 'planned_remaining',
          startMs: nowMs,
          endMs: nowMs + remainingMs,
        });
      }
    }
  } else if (status === 'in_progress' && isCountdown && remainingMs > 0) {
    currentGroup.slices.push({
      kind: 'planned_remaining',
      startMs: nowMs,
      endMs: nowMs + remainingMs,
    });
  }

  if (currentGroup.slices.length > 0) {
    rawGroups.push(currentGroup);
  }

  const groups = finalizeGroups(rawGroups);
  const anchorStartMs =
    workSegments.length > 0 ? workSegments[0].startMs : baseAnchorMs;
  const expectedEndMs =
    status === 'in_progress' || status === 'paused'
      ? isCountdown
        ? nowMs + remainingMs
        : nowMs
      : status === 'done'
      ? lastWorkEnd ?? (typeof todo?.completedAt === 'number' ? todo.completedAt : nowMs)
      : anchorStartMs + (isCountdown ? durationMs : 0);

  return {
    isCountdown,
    isCountUp,
    status,
    durationMs,
    workedMs,
    remainingMs,
    progress,
    anchorStartMs,
    expectedEndMs,
    hasLongPauseSplit,
    groups,
  };
}

export function computeSequentialDefaultStart(
  todos: any[],
  selectedDayStartMs: number,
  newDurationMs: number,
  nowMs: number
): SequentialDefaultStartResult {
  const isToday = isSameCalendarDay(selectedDayStartMs, nowMs);
  const dayDt = new Date(selectedDayStartMs);
  const initialCandidate = isToday
    ? Math.floor(nowMs / 60000) * 60000
    : new Date(dayDt.getFullYear(), dayDt.getMonth(), dayDt.getDate(), 9, 0, 0, 0).getTime();

  if (!Array.isArray(todos) || todos.length === 0 || newDurationMs <= 0) {
    return {
      hasOverlap: false,
      conflictingTaskTitle: null,
      suggestedStartMs: initialCandidate,
      concurrentStartMs: initialCandidate,
    };
  }

  const intervals: Array<{ startMs: number; endMs: number; title: string }> = [];
  for (const todo of todos) {
    if (!todo || todo.parentId || todo.status === 'done') continue;
    if (todo.type && todo.type !== 'task') continue;
    const isActive = todo.status === 'in_progress' || todo.status === 'paused';
    const hasCountdown =
      todo.timerDirection !== 'up' &&
      typeof todo.timerDuration === 'number' &&
      todo.timerDuration > 0;
    if (!isActive && !hasCountdown) continue;

    // Filter to same calendar day unless actively running/paused
    if (!isActive) {
      const refTs = isExplicitClockTime(todo.dueDate)
        ? todo.dueDate
        : todo.date ?? todo._creationTime;
      if (typeof refTs === 'number' && !isSameCalendarDay(refTs, selectedDayStartMs)) {
        continue;
      }
    }

    const model = computeTaskTimelineSlices(todo, nowMs);
    const startMs = model.anchorStartMs;
    const endMs = isActive && model.isCountUp
      ? Math.max(startMs, nowMs) + 30 * 60000
      : model.expectedEndMs;
    if (endMs > startMs) {
      intervals.push({
        startMs,
        endMs,
        title: todo.text || 'Task',
      });
    }
  }

  if (intervals.length === 0) {
    return {
      hasOverlap: false,
      conflictingTaskTitle: null,
      suggestedStartMs: initialCandidate,
      concurrentStartMs: initialCandidate,
    };
  }

  let candidate = initialCandidate;
  let conflictingTaskTitle: string | null = null;
  for (let i = 0; i < 25; i++) {
    const candidateEnd = candidate + newDurationMs;
    const hit = intervals.find(
      (iv) => candidate < iv.endMs && candidateEnd > iv.startMs
    );
    if (!hit) break;
    if (conflictingTaskTitle === null) {
      conflictingTaskTitle = hit.title;
    }
    const nextStart = Math.ceil(hit.endMs / 60000) * 60000;
    if (nextStart <= candidate) break;
    candidate = nextStart;
  }

  return {
    hasOverlap: candidate > initialCandidate,
    conflictingTaskTitle,
    suggestedStartMs: candidate,
    concurrentStartMs: initialCandidate,
  };
}
