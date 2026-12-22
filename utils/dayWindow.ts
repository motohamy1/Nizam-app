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
