import { useMemo } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import {
  formatDayKey,
  getRecentDayKeys,
  type SpongyBucketTotals,
  type SpongyDayMode,
} from '@/hooks/useSpongyOrchestrator';

const apiAny = api as any;

export type SpongyInsightsPeriod = 'day' | 'week' | 'month';

export interface UseSpongyInsightsDataOptions {
  period: SpongyInsightsPeriod;
  anchorDateMs?: number;
  customDayKeys?: string[];
}

export interface SpongyDayBucketEntry extends SpongyBucketTotals {
  dayKey: string;
  mode: SpongyDayMode;
  /** True for `day_off_planned` or `day_off_unplanned` — excluded from fair averages. */
  isDayOff: boolean;
}

export interface SpongyInsightsData {
  /** True while the initial Convex query is still resolving. */
  isLoading: boolean;
  /** Ordered `YYYY-MM-DD` keys covered by this summary. */
  dayKeys: string[];
  /** Per-day 4-bucket breakdown including rest-day flags. */
  perDay: SpongyDayBucketEntry[];
  /** Aggregate 4-bucket totals across active (non-Day-Off) days. */
  totals: SpongyBucketTotals;
  /** Number of active days included in `fairDailyAverages`. */
  activeDaysCount: number;
  /** Number of Days Off excluded so averages stay honest and unpenalized. */
  daysOffExcluded: number;
  /** Daily averages computed across `activeDaysCount` only. */
  fairDailyAverages: SpongyBucketTotals;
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
 * Headless data hook exposing fair 4-bucket `activityLogs` rollups and daily
 * averages for Insights (`app/(tabs)/insights.tsx` or any custom UI).
 */
export function useSpongyInsightsData(
  userId: string | null | undefined,
  options: UseSpongyInsightsDataOptions
): SpongyInsightsData {
  const { period, anchorDateMs, customDayKeys } = options;

  const dayKeys = useMemo(() => {
    if (customDayKeys && customDayKeys.length > 0) return customDayKeys;
    const anchor = anchorDateMs ?? Date.now();
    if (period === 'day') return [formatDayKey(anchor)];
    if (period === 'week') return getRecentDayKeys(7, anchor);
    return getRecentDayKeys(30, anchor);
  }, [anchorDateMs, customDayKeys, period]);

  const raw = useQuery(
    apiAny.spongy.getRangeBucketSummary,
    userId ? { userId, dayKeys } : 'skip'
  );

  return useMemo(() => {
    if (userId && raw === undefined) {
      return {
        isLoading: true,
        dayKeys,
        perDay: [],
        totals: EMPTY_TOTALS,
        activeDaysCount: 0,
        daysOffExcluded: 0,
        fairDailyAverages: EMPTY_TOTALS,
      };
    }

    return {
      isLoading: false,
      dayKeys,
      perDay: (raw?.perDay ?? []) as SpongyDayBucketEntry[],
      totals: (raw?.totals ?? EMPTY_TOTALS) as SpongyBucketTotals,
      activeDaysCount: raw?.activeDaysCount ?? 0,
      daysOffExcluded: raw?.daysOffExcluded ?? 0,
      fairDailyAverages: (raw?.fairDailyAverages ?? EMPTY_TOTALS) as SpongyBucketTotals,
    };
  }, [dayKeys, raw, userId]);
}
