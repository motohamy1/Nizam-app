import { useMemo } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import {
  formatDayKey,
  type SpongyActivityLog,
  type SpongyBucketTotals,
  type SpongyDaySession,
} from '@/hooks/useSpongyOrchestrator';

const apiAny = api as any;

export interface SpongyParallelLaneGroup {
  groupId: string;
  items: SpongyActivityLog[];
}

export interface SpongyPlannerData {
  /** True while the initial Convex query is still resolving. */
  isLoading: boolean;
  /** Resolved `YYYY-MM-DD` awake-day key being queried. */
  dayKey: string;
  /** Awake-session metadata (start time, sleep cutoff, mode, morning gap). */
  session: SpongyDaySession | null;
  /** All non-deleted activity logs for this day. */
  logs: SpongyActivityLog[];
  /** Clock-anchored blocks sorted ascending by `startTime`, ready for a 24h timeline. */
  timedBlocks: SpongyActivityLog[];
  /** Duration-only ("fuzzy") blocks without fixed clock start/end hours. */
  fuzzyBlocks: SpongyActivityLog[];
  /** Intentional multitasking / overlapping blocks grouped by `parallelLaneGroupId`. */
  parallelLanes: SpongyParallelLaneGroup[];
  /** 4-bucket effort totals plus honest non-double-counted `wallClockMs`. */
  bucketTotals: SpongyBucketTotals;
}

const EMPTY_TOTALS: SpongyBucketTotals = {
  planned_focus: 0,
  reactive_work: 0,
  rest: 0,
  drift: 0,
  effortTotalMs: 0,
  wallClockMs: 0,
};

/**
 * Headless data hook exposing a day's 4-bucket `activityLogs` structured for
 * Planner timelines (`DayTimelineSchedule.tsx` or any custom UI).
 */
export function useSpongyPlannerData(
  userId: string | null | undefined,
  dateMsOrDayKey: number | string
): SpongyPlannerData {
  const dayKey = useMemo(
    () =>
      typeof dateMsOrDayKey === 'string'
        ? dateMsOrDayKey
        : formatDayKey(dateMsOrDayKey),
    [dateMsOrDayKey]
  );

  const raw = useQuery(
    apiAny.spongy.getDayActivityTimeline,
    userId ? { userId, dayKey } : 'skip'
  );

  return useMemo(() => {
    if (userId && raw === undefined) {
      return {
        isLoading: true,
        dayKey,
        session: null,
        logs: [],
        timedBlocks: [],
        fuzzyBlocks: [],
        parallelLanes: [],
        bucketTotals: EMPTY_TOTALS,
      };
    }

    return {
      isLoading: false,
      dayKey,
      session: (raw?.session ?? null) as SpongyDaySession | null,
      logs: (raw?.logs ?? []) as SpongyActivityLog[],
      timedBlocks: (raw?.timedBlocks ?? []) as SpongyActivityLog[],
      fuzzyBlocks: (raw?.fuzzyBlocks ?? []) as SpongyActivityLog[],
      parallelLanes: (raw?.parallelLanes ?? []) as SpongyParallelLaneGroup[],
      bucketTotals: (raw?.bucketTotals ?? EMPTY_TOTALS) as SpongyBucketTotals,
    };
  }, [dayKey, raw, userId]);
}
