import { useEffect, useMemo } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { formatDayKey, getRecentDayKeys } from '@/hooks/useSpongyOrchestrator';
import { syncSpongyCompanion } from '@/utils/spongyCompanion';

const apiAny = api as any;

export interface UseSpongyCompanionOptions {
  userId: string | null | undefined;
  language?: string;
}

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Headless cross-tab hook keeping the Notification Center / Lock-Screen
 * Companion synchronized with the user's awake day, running timer, and
 * auto-completed countdown tasks. Mount once at the tab layout level so it
 * survives replacing or unmounting any Home/Spongy UI component.
 */
export function useSpongyCompanion({
  userId,
  language = 'en',
}: UseSpongyCompanionOptions): void {
  const isArabic = language === 'ar';
  const todayDayKey = useMemo(() => formatDayKey(Date.now()), []);
  const sevenDayKeys = useMemo(() => getRecentDayKeys(7), []);

  const snapshot = useQuery(
    apiAny.spongy.getDaySnapshot,
    userId ? { userId, dayKey: todayDayKey } : 'skip'
  );

  const streakRhythm = useQuery(
    apiAny.spongy.getStreakRhythm,
    userId ? { userId, dayKeys: sevenDayKeys } : 'skip'
  );

  const todos = useQuery(
    apiAny.todos.get,
    userId ? { userId } : 'skip'
  ) as any[] | undefined;

  const activeTimerTodo = useMemo(() => {
    if (!Array.isArray(todos)) return null;
    return (
      todos.find((t) => t.status === 'in_progress' && typeof t.timerStartTime === 'number') ||
      null
    );
  }, [todos]);

  const autoCompletedTodo = useMemo(() => {
    if (!Array.isArray(todos)) return null;
    return (
      todos.find((t) => t.status === 'done' && typeof t.autoCompletedAt === 'number') ||
      null
    );
  }, [todos]);

  useEffect(() => {
    if (!userId || !snapshot || !streakRhythm) return;

    const isDayOff =
      snapshot.session?.mode === 'day_off_planned' ||
      snapshot.session?.mode === 'day_off_unplanned';
    const enabled = Boolean(streakRhythm.companionEnabled);
    const focusMinutes = Math.round(
      ((snapshot.bucketTotals?.planned_focus || 0) +
        (snapshot.bucketTotals?.reactive_work || 0)) /
        60000
    );

    if (activeTimerTodo) {
      const elapsedMs = Math.max(0, Date.now() - activeTimerTodo.timerStartTime);
      const isCountdown =
        activeTimerTodo.timerDirection !== 'up' &&
        typeof activeTimerTodo.timerDuration === 'number' &&
        activeTimerTodo.timerDuration > 0;
      const displayMs = isCountdown
        ? Math.max(0, activeTimerTodo.timerDuration - elapsedMs)
        : elapsedMs;

      syncSpongyCompanion(
        {
          phase: 'running',
          dayKey: todayDayKey,
          title: activeTimerTodo.text,
          elapsedLabel: formatElapsed(displayMs),
          autoCompleted: false,
        },
        { enabled, isArabic, isDayOff }
      );
      return;
    }

    if (autoCompletedTodo) {
      syncSpongyCompanion(
        {
          phase: 'running',
          dayKey: todayDayKey,
          title: autoCompletedTodo.text,
          elapsedLabel: '00:00',
          autoCompleted: true,
        },
        { enabled, isArabic, isDayOff }
      );
      return;
    }

    if (!snapshot.session?.startedAt) {
      syncSpongyCompanion(
        { phase: 'pre_start', dayKey: todayDayKey },
        { enabled, isArabic, isDayOff }
      );
      return;
    }

    syncSpongyCompanion(
      { phase: 'idle', dayKey: todayDayKey, focusMinutes },
      { enabled, isArabic, isDayOff }
    );
  }, [
    activeTimerTodo,
    autoCompletedTodo,
    isArabic,
    snapshot,
    streakRhythm,
    todayDayKey,
    userId,
  ]);
}
