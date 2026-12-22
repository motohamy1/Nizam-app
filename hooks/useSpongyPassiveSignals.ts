import { useEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatDayKey } from '@/hooks/useSpongyOrchestrator';
import { getDynamicPrayerTimes } from '@/utils/prayerTimes';

const apiAny = api as any;
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

export interface RunawayTimerInfo {
  todoId: string;
  title: string;
  startedAt: number;
  elapsedMs: number;
}

export interface SpongyPassiveDiagnostics {
  dayKey: string;
  silentGapMs: number;
  hasSilentMultiHourGap: boolean;
  runawayTimers: RunawayTimerInfo[];
}

export interface UseSpongyPassiveSignalsOptions {
  userId: string | null | undefined;
  enabled?: boolean;
}

/**
 * Headless cross-tab hook for passive day-record signals:
 * - Idempotently logs elapsed prayer windows as `rest` blocks in `activityLogs`
 *   once the awake day has started (unless disabled via `prayer_auto_log=false` memory).
 * - Exposes diagnostics for silent multi-hour gaps (>= 2h) and runaway active timers (> 4h).
 */
export function useSpongyPassiveSignals({
  userId,
  enabled = true,
}: UseSpongyPassiveSignalsOptions): SpongyPassiveDiagnostics {
  const todayDayKey = useMemo(() => formatDayKey(Date.now()), []);
  const loggedPrayerKeysRef = useRef<Set<string>>(new Set());
  const loggedTodoKeysRef = useRef<Set<string>>(new Set());

  const snapshot = useQuery(
    apiAny.spongy.getDaySnapshot,
    userId && enabled ? { userId, dayKey: todayDayKey } : 'skip'
  );

  const todos = useQuery(
    apiAny.todos.get,
    userId && enabled ? { userId } : 'skip'
  ) as any[] | undefined;

  const recordPassiveSignal = useMutation(apiAny.spongy.recordPassiveSignal);

  const prayerAutoLogEnabled = useMemo(() => {
    const memories: any[] = snapshot?.memories || [];
    const pref = memories.find((m) => m.key === 'prayer_auto_log');
    return pref ? pref.value !== 'false' : true;
  }, [snapshot?.memories]);

  useEffect(() => {
    if (!enabled || !userId || !snapshot?.session?.startedAt || !prayerAutoLogEnabled) {
      return;
    }

    const dayStartedAt: number = snapshot.session.startedAt;
    const isDayOff =
      snapshot.session.mode === 'day_off_planned' ||
      snapshot.session.mode === 'day_off_unplanned';
    if (isDayOff) return;

    let cancelled = false;
    const nowDate = new Date();
    const nowMs = nowDate.getTime();

    getDynamicPrayerTimes(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate()
    )
      .then((prayers) => {
        if (cancelled || !Array.isArray(prayers)) return;
        for (const p of prayers) {
          const start = new Date(
            nowDate.getFullYear(),
            nowDate.getMonth(),
            nowDate.getDate(),
            p.hour,
            p.minute,
            0,
            0
          ).getTime();
          const durationMs = Math.max(5, p.duration || 15) * 60000;
          const end = start + durationMs;
          const localId = `auto_prayer_${todayDayKey}_${p.key}`;

          if (start < dayStartedAt || start > nowMs) continue;
          if (loggedPrayerKeysRef.current.has(localId)) continue;

          loggedPrayerKeysRef.current.add(localId);
          recordPassiveSignal({
            userId,
            dayKey: todayDayKey,
            title: `${p.en} prayer`,
            bucket: 'rest',
            actor: 'user',
            startTime: start,
            endTime: end,
            durationMs,
            isFuzzyDuration: false,
            localId,
            linkStatus: 'none',
          }).catch(() => {
            loggedPrayerKeysRef.current.delete(localId);
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    prayerAutoLogEnabled,
    recordPassiveSignal,
    snapshot?.session?.mode,
    snapshot?.session?.startedAt,
    todayDayKey,
    userId,
  ]);

  // Idempotently auto-log completed tasks from today into `activityLogs`
  // so direct touch completions outside Spongy still feed the unified day record.
  useEffect(() => {
    if (!enabled || !userId || !Array.isArray(todos) || !snapshot) return;
    const isDayOff =
      snapshot.session?.mode === 'day_off_planned' ||
      snapshot.session?.mode === 'day_off_unplanned';
    if (isDayOff) return;

    const existingLinkedTodoIds = new Set<string>(
      (snapshot.logs || [])
        .filter((l: any) => !l.isDeleted && l.linkedTodoId)
        .map((l: any) => String(l.linkedTodoId))
    );

    const [y, m, d] = todayDayKey.split('-').map(Number);
    const todayStartMs = new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();

    for (const todo of todos) {
      if (todo.parentId || (todo.type && todo.type !== 'task')) continue;
      if (todo.status !== 'done' || typeof todo.completedAt !== 'number') continue;
      if (todo.completedAt < todayStartMs) continue;

      const todoIdStr = String(todo._id);
      if (existingLinkedTodoIds.has(todoIdStr)) continue;

      const localId = `auto_todo_${todayDayKey}_${todoIdStr}`;
      if (loggedTodoKeysRef.current.has(localId)) continue;
      loggedTodoKeysRef.current.add(localId);

      const durMs = Math.max(
        5 * 60000,
        todo.actualDurationMs || todo.timerDuration || 25 * 60000
      );
      const endMs = todo.completedAt;
      const startMs = Math.max(todayStartMs, endMs - durMs);

      recordPassiveSignal({
        userId,
        dayKey: todayDayKey,
        title: todo.text || 'Completed task',
        bucket: 'planned_focus',
        actor: 'user',
        startTime: startMs,
        endTime: endMs,
        durationMs: Math.max(60000, endMs - startMs),
        isFuzzyDuration: false,
        linkedTodoId: todo._id,
        linkedProjectId: todo.projectId,
        linkedGoalId: todo.goalId,
        linkStatus: todo.projectId || todo.goalId ? 'explicit' : 'none',
        localId,
      }).catch(() => {
        loggedTodoKeysRef.current.delete(localId);
      });
    }
  }, [enabled, recordPassiveSignal, snapshot, todayDayKey, todos, userId]);

  return useMemo(() => {
    const now = Date.now();
    const logs: any[] = snapshot?.logs || [];
    const startedAt: number | undefined = snapshot?.session?.startedAt;

    let lastActivityAt = startedAt ?? 0;
    for (const l of logs) {
      const candidate = l.endTime ?? l.startTime ?? l._creationTime ?? 0;
      if (candidate > lastActivityAt) lastActivityAt = candidate;
    }

    const silentGapMs =
      startedAt && lastActivityAt > 0 ? Math.max(0, now - lastActivityAt) : 0;

    const runawayTimers: RunawayTimerInfo[] = [];
    if (Array.isArray(todos)) {
      for (const t of todos) {
        if (t.status === 'in_progress' && typeof t.timerStartTime === 'number') {
          const elapsedMs = now - t.timerStartTime;
          if (elapsedMs > FOUR_HOURS_MS) {
            runawayTimers.push({
              todoId: String(t._id),
              title: t.text,
              startedAt: t.timerStartTime,
              elapsedMs,
            });
          }
        }
      }
    }

    return {
      dayKey: todayDayKey,
      silentGapMs,
      hasSilentMultiHourGap: silentGapMs >= TWO_HOURS_MS,
      runawayTimers,
    };
  }, [snapshot?.logs, snapshot?.session?.startedAt, todayDayKey, todos]);
}
