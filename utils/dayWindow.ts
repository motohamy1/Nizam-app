export interface DayWindow {
  startMinutes: number;
  lengthMinutes: number;
}

export const DEFAULT_DAY_WINDOW: DayWindow = { startMinutes: 7 * 60, lengthMinutes: 24 * 60 };

const MIN_LENGTH = 4 * 60;
const MAX_LENGTH = 24 * 60;

export const normalizeDayWindow = (
  startMinutes?: number | null,
  lengthMinutes?: number | null
): DayWindow => {
  if (typeof startMinutes !== 'number' || typeof lengthMinutes !== 'number') {
    return DEFAULT_DAY_WINDOW;
  }
  const start = Math.round(((startMinutes % 1440) + 1440) % 1440 / 60) * 60 % 1440;
  const length = Math.min(MAX_LENGTH, Math.max(MIN_LENGTH, Math.round(lengthMinutes / 60) * 60));
  return { startMinutes: start, lengthMinutes: length };
};

/** Minutes from the window start for a clock time, or null when outside the window. */
export const offsetInWindow = (hour: number, minute: number, window: DayWindow): number | null => {
  const offset = (((hour * 60 + minute - window.startMinutes) % 1440) + 1440) % 1440;
  return offset < window.lengthMinutes ? offset : null;
};

/** Timestamp at which the user's day for the given calendar date begins. */
export const windowStartTimestamp = (year: number, month: number, day: number, window: DayWindow): number =>
  new Date(year, month, day, 0, window.startMinutes).getTime();

/**
 * Timestamp-aware offset in minutes from the window start.
 * Unlike clock-only offsetInWindow, this NEVER wraps modulo 24h, so an
 * early-morning item on Day D (e.g. 3:49 AM) can never jump below 10:02 AM.
 */
export const offsetInWindowFromTimestamp = (
  tsMs: number,
  windowStartMs: number,
  windowLengthMin: number
): number | null => {
  if (!Number.isFinite(tsMs) || !Number.isFinite(windowStartMs) || !Number.isFinite(windowLengthMin)) {
    return null;
  }
  const diffMin = (tsMs - windowStartMs) / 60000;
  return diffMin >= 0 && diffMin < windowLengthMin ? diffMin : null;
};

export interface FlexDayWindowResult {
  window: DayWindow;
  windowStartMs: number;
  windowEndMs: number;
  flexedEarlyMinutes: number;
}

/**
 * Auto-flexes the top boundary of a day's window earlier when calendar Day D
 * contains items logged before the user's configured dayStart (e.g., 3:43 AM on
 * a day configured to start at 7:00 AM). Keeps the end boundary intact so late
 * night items past midnight also stay inside the timeline in true order.
 */
export const resolveFlexDayWindow = (
  baseWindow: DayWindow,
  year: number,
  month: number,
  day: number,
  timestampsMs: Array<number | null | undefined>
): FlexDayWindowResult => {
  const baseStartMs = windowStartTimestamp(year, month, day, baseWindow);
  const baseEndMs = baseStartMs + baseWindow.lengthMinutes * 60000;
  const dayMidnightMs = new Date(year, month, day, 0, 0, 0, 0).getTime();

  let earliestSameDayMs: number | null = null;
  for (const ts of timestampsMs) {
    if (typeof ts !== 'number' || !Number.isFinite(ts)) continue;
    if (ts >= dayMidnightMs && ts < baseStartMs) {
      if (earliestSameDayMs === null || ts < earliestSameDayMs) {
        earliestSameDayMs = ts;
      }
    }
  }

  if (earliestSameDayMs === null) {
    return {
      window: baseWindow,
      windowStartMs: baseStartMs,
      windowEndMs: baseEndMs,
      flexedEarlyMinutes: 0,
    };
  }

  const flexedStartMinutes = Math.max(
    0,
    Math.floor((earliestSameDayMs - dayMidnightMs) / 3600000) * 60
  );
  const windowStartMs = dayMidnightMs + flexedStartMinutes * 60000;
  const maxSameDayWindowEnd = windowStartMs + baseWindow.lengthMinutes * 60000;
  let latestRelevantMs = maxSameDayWindowEnd;
  for (const ts of timestampsMs) {
    if (typeof ts !== 'number' || !Number.isFinite(ts)) continue;
    if (ts > maxSameDayWindowEnd && ts <= baseEndMs) {
      if (ts > latestRelevantMs) latestRelevantMs = ts;
    }
  }
  const lengthMinutes = Math.min(
    MAX_LENGTH,
    Math.max(
      baseWindow.lengthMinutes,
      Math.ceil((latestRelevantMs - windowStartMs) / 3600000) * 60
    )
  );
  const flexedEarlyMinutes = Math.max(0, Math.round((baseStartMs - windowStartMs) / 60000));

  return {
    window: {
      startMinutes: flexedStartMinutes,
      lengthMinutes,
    },
    windowStartMs,
    windowEndMs: windowStartMs + lengthMinutes * 60000,
    flexedEarlyMinutes,
  };
};

export interface AnchorTimestampInput {
  dueDate?: number | null;
  timerFirstStartTime?: number | null;
  timerStartTime?: number | null;
  creationTime?: number | null;
  date?: number | null;
  year: number;
  month: number;
  day: number;
  baseStartMinutes: number;
  isExplicitClock: (ts?: number | null) => boolean;
}

/**
 * Resolves the single authoritative anchor timestamp for a timeline item so
 * timed, count-up, untimed, and formerly "Anytime" items all live on the
 * chronological timeline at their real time of creation or scheduling.
 */
export const resolveAnchorTimestamp = ({
  dueDate,
  timerFirstStartTime,
  timerStartTime,
  creationTime,
  date,
  year,
  month,
  day,
  baseStartMinutes,
  isExplicitClock,
}: AnchorTimestampInput): number => {
  if (isExplicitClock(dueDate)) return dueDate!;
  if (typeof timerFirstStartTime === 'number' && Number.isFinite(timerFirstStartTime)) {
    return timerFirstStartTime;
  }
  if (typeof timerStartTime === 'number' && Number.isFinite(timerStartTime)) {
    return timerStartTime;
  }
  if (typeof creationTime === 'number' && Number.isFinite(creationTime)) {
    const dayStartMs = new Date(year, month, day, 0, 0, 0, 0).getTime();
    const dayEndMs = dayStartMs + 86400000;
    if (creationTime >= dayStartMs && creationTime < dayEndMs) {
      return creationTime;
    }
    const createdDt = new Date(creationTime);
    const createdMinOfDay = createdDt.getHours() * 60 + createdDt.getMinutes();
    if (createdMinOfDay < baseStartMinutes) {
      return new Date(year, month, day, 0, baseStartMinutes, 0, 0).getTime();
    }
    return new Date(year, month, day, createdDt.getHours(), createdDt.getMinutes(), 0, 0).getTime();
  }
  if (isExplicitClock(date)) return date!;
  return new Date(year, month, day, 0, baseStartMinutes, 0, 0).getTime();
};

/** Clock time with minutes, e.g. "9:35 PM". Accepts values past midnight. */
export const formatTimeOfDay = (totalMinutes: number, isArabic: boolean): string => {
  const mod = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(mod / 60);
  const m = mod % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h >= 12 ? (isArabic ? 'م' : 'PM') : isArabic ? 'ص' : 'AM';
  return `${h12}:${m.toString().padStart(2, '0')} ${suffix}`;
};

export const formatClock = (totalMinutes: number, isArabic: boolean): string => {
  const mod = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(mod / 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h >= 12 ? (isArabic ? 'م' : 'PM') : isArabic ? 'ص' : 'AM';
  return `${h12} ${suffix}`;
};
