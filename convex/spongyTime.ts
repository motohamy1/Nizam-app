export interface SemanticTimeSpec {
  localTime?: string;
  dateKey?: string;
  dateOffsetDays?: number;
  relativeMinutes?: number;
  anchor?: "now" | "day_start" | "wake_baseline";
}

export interface ClockContext {
  dayKey: string;
  recordedAt: number;
  timeZoneOffsetMins: number;
  wakeBaselineMins?: number;
  sleepCutoffMins?: number;
}

export interface ResolvedTime {
  ms: number;
  localTime: string;
  localDateTime: string;
  dayKey: string;
  isMidnightAdjusted: boolean;
  ambiguous12h?: boolean;
}

export interface ResolvedTimeWindow {
  startMs?: number;
  endMs?: number;
  durationMs?: number;
  startLocal?: string;
  endLocal?: string;
  startDayKey?: string;
  endDayKey?: string;
  crossedMidnight: boolean;
  error?: string;
}

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function toAsciiDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
}

export function normalizeNumericInput(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = toAsciiDigits(val).trim();
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

export function normalizeTimeZoneOffset(tz?: number): number {
  if (typeof tz === "number" && Number.isFinite(tz) && tz >= -840 && tz <= 840) {
    return tz;
  }
  return 0;
}

export function dayKeyStartUtcMs(dayKey: string, timeZoneOffsetMins: number): number {
  const clean = toAsciiDigits(dayKey).trim();
  const [y, m, d] = clean.split("-").map((n) => parseInt(n, 10));
  const tz = normalizeTimeZoneOffset(timeZoneOffsetMins);
  return Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0, 0) + tz * 60000;
}

export function epochToLocalParts(
  epochMs: number,
  timeZoneOffsetMins: number
): {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
  weekday: string;
  dayKey: string;
} {
  const tz = normalizeTimeZoneOffset(timeZoneOffsetMins);
  const dt = new Date(epochMs - tz * 60000);
  const year = dt.getUTCFullYear();
  const month = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  const hours = dt.getUTCHours();
  const minutes = dt.getUTCMinutes();
  const seconds = dt.getUTCSeconds();
  const dayKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return {
    year,
    month,
    day,
    hours,
    minutes,
    seconds,
    weekday: WEEKDAY_NAMES[dt.getUTCDay()],
    dayKey,
  };
}

export function formatLocalTimeOnly(epochMs: number, timeZoneOffsetMins: number): string {
  const p = epochToLocalParts(epochMs, timeZoneOffsetMins);
  return `${String(p.hours).padStart(2, "0")}:${String(p.minutes).padStart(2, "0")}`;
}

export function formatLocalDateTime(epochMs: number, timeZoneOffsetMins: number): string {
  const p = epochToLocalParts(epochMs, timeZoneOffsetMins);
  return `${p.dayKey} ${String(p.hours).padStart(2, "0")}:${String(p.minutes).padStart(2, "0")}`;
}

export function formatDurationLabel(ms: number): string {
  const totalMins = Math.max(0, Math.round(ms / 60000));
  if (totalMins < 60) return `${totalMins}m`;
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function addDaysToDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = toAsciiDigits(dayKey).split("-").map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + Math.round(deltaDays)));
  return dt.toISOString().slice(0, 10);
}

export function weekdayOfDayKey(dayKey: string): string {
  const [y, m, d] = toAsciiDigits(dayKey).split("-").map((n) => parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return WEEKDAY_NAMES[dt.getUTCDay()];
}

export function buildCalendarHint(dayKey: string): Array<{ label: string; dayKey: string; weekday: string }> {
  const out: Array<{ label: string; dayKey: string; weekday: string }> = [];
  for (let delta = -1; delta <= 6; delta++) {
    const dk = addDaysToDayKey(dayKey, delta);
    const label = delta === -1 ? "yesterday" : delta === 0 ? "today" : delta === 1 ? "tomorrow" : `+${delta}d`;
    out.push({ label, dayKey: dk, weekday: weekdayOfDayKey(dk) });
  }
  return out;
}

export function resolveEffectiveDayKey(
  epochMs: number,
  timeZoneOffsetMins: number,
  sleepCutoffMins?: number
): string {
  const parts = epochToLocalParts(epochMs, timeZoneOffsetMins);
  const cutoffHour = resolveEarlyMorningCutoffHour(sleepCutoffMins);
  if (parts.hours < cutoffHour) {
    return addDaysToDayKey(parts.dayKey, -1);
  }
  return parts.dayKey;
}

export function resolveEarlyMorningCutoffHour(sleepCutoffMins?: number): number {
  if (typeof sleepCutoffMins !== "number" || !Number.isFinite(sleepCutoffMins)) return 5;
  const norm = ((Math.round(sleepCutoffMins) % 1440) + 1440) % 1440;
  if (norm <= 420) return Math.max(1, Math.ceil(norm / 60));
  return 2;
}

export function parseLocalTimeString(raw: string): {
  hours: number;
  minutes: number;
  hasMeridiem: boolean;
} | null {
  const cleaned = toAsciiDigits(raw).trim().toLowerCase();
  if (!cleaned) return null;

  const amPmMatch = cleaned.match(/^(\d{1,2})(?::(\d{1,2}))?\s*(am|pm|a\.m\.|p\.m\.|ص|م|صباحا|صباحاً|مساء|مساءً)$/);
  if (amPmMatch) {
    let h = parseInt(amPmMatch[1], 10);
    const m = amPmMatch[2] ? parseInt(amPmMatch[2], 10) : 0;
    const mer = amPmMatch[3];
    if (m < 0 || m > 59 || h < 1 || h > 12) return null;
    const isPm = mer.startsWith("p") || mer === "م" || mer.startsWith("مسا");
    if (isPm && h !== 12) h += 12;
    if (!isPm && h === 12) h = 0;
    return { hours: h, minutes: m, hasMeridiem: true };
  }

  const h24Match = cleaned.match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/);
  if (h24Match) {
    const h = parseInt(h24Match[1], 10);
    const m = parseInt(h24Match[2], 10);
    if (h < 0 || h > 23 || m < 0 || m > 59) return null;
    // Two-digit 24h hours (e.g. "07:00", "08:30", "10:00", "11:00") are explicit;
    // only single-digit hours like "7:00" remain ambiguous for AM/PM disambiguation.
    return { hours: h, minutes: m, hasMeridiem: h24Match[1].length === 2 || h >= 13 || h === 0 };
  }

  const bareHour = cleaned.match(/^(\d{1,2})$/);
  if (bareHour) {
    const h = parseInt(bareHour[1], 10);
    if (h < 0 || h > 23) return null;
    return { hours: h, minutes: 0, hasMeridiem: h >= 13 || h === 0 };
  }

  return null;
}

export function resolveSemanticTimeMs(
  spec: SemanticTimeSpec | string | number | undefined | null,
  ctx: ClockContext,
  tenseHint: "past" | "future" | "neutral" = "neutral"
): ResolvedTime | null {
  if (spec === undefined || spec === null) return null;

  const tz = normalizeTimeZoneOffset(ctx.timeZoneOffsetMins);

  if (typeof spec === "number") {
    if (!Number.isFinite(spec)) return null;
    const local = epochToLocalParts(spec, tz);
    return {
      ms: spec,
      localTime: formatLocalTimeOnly(spec, tz),
      localDateTime: formatLocalDateTime(spec, tz),
      dayKey: local.dayKey,
      isMidnightAdjusted: false,
    };
  }

  const normalized: SemanticTimeSpec =
    typeof spec === "string" ? { localTime: spec } : spec;

  if (typeof normalized.relativeMinutes === "number" && Number.isFinite(normalized.relativeMinutes)) {
    const baseMs =
      normalized.anchor === "wake_baseline"
        ? dayKeyStartUtcMs(ctx.dayKey, tz) + (ctx.wakeBaselineMins ?? 480) * 60000
        : normalized.anchor === "day_start"
        ? dayKeyStartUtcMs(ctx.dayKey, tz)
        : ctx.recordedAt;
    const ms = baseMs + normalized.relativeMinutes * 60000;
    const local = epochToLocalParts(ms, tz);
    return {
      ms,
      localTime: formatLocalTimeOnly(ms, tz),
      localDateTime: formatLocalDateTime(ms, tz),
      dayKey: local.dayKey,
      isMidnightAdjusted: false,
    };
  }

  if (normalized.anchor === "now" && !normalized.localTime && !normalized.dateKey && normalized.dateOffsetDays === undefined) {
    const local = epochToLocalParts(ctx.recordedAt, tz);
    return {
      ms: ctx.recordedAt,
      localTime: formatLocalTimeOnly(ctx.recordedAt, tz),
      localDateTime: formatLocalDateTime(ctx.recordedAt, tz),
      dayKey: local.dayKey,
      isMidnightAdjusted: false,
    };
  }

  let targetDayKey = ctx.dayKey;
  if (normalized.dateKey && /^\d{4}-\d{2}-\d{2}$/.test(toAsciiDigits(normalized.dateKey).trim())) {
    targetDayKey = toAsciiDigits(normalized.dateKey).trim();
  } else if (typeof normalized.dateOffsetDays === "number" && Number.isFinite(normalized.dateOffsetDays)) {
    targetDayKey = addDaysToDayKey(ctx.dayKey, normalized.dateOffsetDays);
  }

  if (normalized.anchor === "wake_baseline" && !normalized.localTime) {
    const wakeMins = ctx.wakeBaselineMins ?? 480;
    const ms = dayKeyStartUtcMs(targetDayKey, tz) + wakeMins * 60000;
    return {
      ms,
      localTime: formatLocalTimeOnly(ms, tz),
      localDateTime: formatLocalDateTime(ms, tz),
      dayKey: targetDayKey,
      isMidnightAdjusted: false,
    };
  }

  if (!normalized.localTime) {
    if (normalized.dateKey || normalized.dateOffsetDays !== undefined) {
      const ms = dayKeyStartUtcMs(targetDayKey, tz) + 60000;
      return {
        ms,
        localTime: "00:01",
        localDateTime: `${targetDayKey} 00:01`,
        dayKey: targetDayKey,
        isMidnightAdjusted: true,
      };
    }
    return null;
  }

  const parsed = parseLocalTimeString(normalized.localTime);
  if (!parsed) return null;

  let hours = parsed.hours;
  const minutes = parsed.minutes;
  let ambiguous12h = false;

  // Smart AM/PM disambiguation only for un-meridiemed hours 1..11 on today when hint is strong
  const isToday = targetDayKey === ctx.dayKey;
  if (isToday && !parsed.hasMeridiem && hours >= 1 && hours <= 11 && tenseHint !== "neutral") {
    const nowParts = epochToLocalParts(ctx.recordedAt, tz);
    const nowMins = nowParts.hours * 60 + nowParts.minutes;
    const amMins = hours * 60 + minutes;
    const pmMins = (hours + 12) * 60 + minutes;
    if (tenseHint === "past") {
      if (pmMins <= nowMins) {
        hours += 12;
      }
    } else if (tenseHint === "future") {
      if (amMins < nowMins && pmMins >= nowMins) {
        hours += 12;
      }
    }
  } else if (isToday && !parsed.hasMeridiem && hours >= 1 && hours <= 11) {
    ambiguous12h = true;
  }

  let ms = dayKeyStartUtcMs(targetDayKey, tz) + (hours * 60 + minutes) * 60000;
  let isMidnightAdjusted = false;
  if (hours === 0 && minutes === 0) {
    // Avoid the 00:00 sentinel collision with utils/timerActions.ts isExplicitClockTime
    ms += 60000;
    isMidnightAdjusted = true;
  }

  const resolvedParts = epochToLocalParts(ms, tz);
  return {
    ms,
    localTime: formatLocalTimeOnly(ms, tz),
    localDateTime: formatLocalDateTime(ms, tz),
    dayKey: resolvedParts.dayKey,
    isMidnightAdjusted,
    ambiguous12h,
  };
}

export function resolveTimeWindow(
  input: {
    startTime?: SemanticTimeSpec | string | number | null;
    endTime?: SemanticTimeSpec | string | number | null;
    durationMinutes?: number | string | null;
    tenseHint?: "past" | "future" | "neutral";
    inferStartFromDurationIfFinished?: boolean;
  },
  ctx: ClockContext
): ResolvedTimeWindow {
  const tz = normalizeTimeZoneOffset(ctx.timeZoneOffsetMins);
  const rawDurMins = normalizeNumericInput(input.durationMinutes);
  if (rawDurMins !== undefined && rawDurMins <= 0) {
    return { crossedMidnight: false, error: "durationMinutes must be greater than 0." };
  }
  const explicitDurMs = rawDurMins !== undefined ? Math.round(rawDurMins * 60000) : undefined;

  const startRes = resolveSemanticTimeMs(
    input.startTime,
    ctx,
    input.tenseHint ?? "neutral"
  );
  const endRes = resolveSemanticTimeMs(
    input.endTime,
    ctx,
    input.tenseHint ?? "neutral"
  );

  let startMs = startRes?.ms;
  let endMs = endRes?.ms;
  let durationMs = explicitDurMs;
  let crossedMidnight = false;

  if (startMs !== undefined && endMs !== undefined) {
    if (endMs <= startMs) {
      // Overnight span (e.g. 23:30 to 01:00)
      if (startMs - endMs < 18 * 3600000) {
        endMs += 86400000;
        crossedMidnight = true;
      } else {
        return {
          crossedMidnight: false,
          error: `endTime (${formatLocalDateTime(endMs, tz)}) must be after startTime (${formatLocalDateTime(startMs, tz)}).`,
        };
      }
    }
    durationMs = Math.max(60000, endMs - startMs);
  } else if (startMs !== undefined && durationMs !== undefined) {
    endMs = startMs + durationMs;
    if (epochToLocalParts(endMs, tz).dayKey !== epochToLocalParts(startMs, tz).dayKey) {
      crossedMidnight = true;
    }
  } else if (endMs !== undefined && durationMs !== undefined) {
    startMs = endMs - durationMs;
  } else if (startMs === undefined && endMs === undefined && durationMs !== undefined && input.inferStartFromDurationIfFinished) {
    endMs = ctx.recordedAt;
    startMs = ctx.recordedAt - durationMs;
  }

  return {
    startMs,
    endMs,
    durationMs,
    startLocal: startMs !== undefined ? formatLocalDateTime(startMs, tz) : undefined,
    endLocal: endMs !== undefined ? formatLocalDateTime(endMs, tz) : undefined,
    startDayKey: startMs !== undefined ? epochToLocalParts(startMs, tz).dayKey : undefined,
    endDayKey: endMs !== undefined ? epochToLocalParts(endMs, tz).dayKey : undefined,
    crossedMidnight,
  };
}

const MONTH_NAMES_SHORT_EN = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MONTH_NAMES_AR = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];

export function isDateOnlyTimeSpec(spec: unknown): boolean {
  if (!spec || typeof spec !== "object") return false;
  const s = spec as Record<string, unknown>;
  const hasDate =
    (typeof s.dateKey === "string" && s.dateKey.trim().length > 0) ||
    normalizeNumericInput(s.dateOffsetDays) !== undefined;
  const hasClock =
    (typeof s.localTime === "string" && s.localTime.trim().length > 0) ||
    normalizeNumericInput(s.relativeMinutes) !== undefined ||
    s.anchor === "now" ||
    s.anchor === "wake_baseline" ||
    s.anchor === "day_start";
  return hasDate && !hasClock;
}

export function extractTargetDayKey(
  targetDayKey: unknown,
  startTime: unknown,
  ctx: ClockContext
): string | undefined {
  if (typeof targetDayKey === "string") {
    const clean = toAsciiDigits(targetDayKey).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  }
  if (isDateOnlyTimeSpec(startTime)) {
    const resolved = resolveSemanticTimeMs(
      startTime as SemanticTimeSpec,
      ctx,
      "future"
    );
    return resolved?.dayKey;
  }
  return undefined;
}

export function computeNextMonthInfo(dayKey: string): {
  curYear: number;
  curMonth0: number;
  nextYear: number;
  nextMonth0: number;
  curLabelEn: string;
  nextLabelEn: string;
  nextLabelAr: string;
} {
  const clean = toAsciiDigits(dayKey).trim();
  const curYear = Number(clean.slice(0, 4)) || new Date().getUTCFullYear();
  const curMonth1 = Number(clean.slice(5, 7)) || 1;
  const curMonth0 = Math.max(0, Math.min(11, curMonth1 - 1));
  const nextMonth0 = (curMonth0 + 1) % 12;
  const nextYear = curMonth0 === 11 ? curYear + 1 : curYear;
  return {
    curYear,
    curMonth0,
    nextYear,
    nextMonth0,
    curLabelEn: `${MONTH_NAMES_SHORT_EN[curMonth0]} ${curYear}`,
    nextLabelEn: `${MONTH_NAMES_SHORT_EN[nextMonth0]} ${nextYear}`,
    nextLabelAr: `${MONTH_NAMES_AR[nextMonth0]} ${nextYear}`,
  };
}

export function formatGoalPeriodLabel(
  year: number,
  month0?: number,
  isAr = false
): string {
  if (typeof month0 === "number" && Number.isInteger(month0) && month0 >= 0 && month0 <= 11) {
    return isAr
      ? `${MONTH_NAMES_AR[month0]} ${year}`
      : `${MONTH_NAMES_SHORT_EN[month0]} ${year}`;
  }
  return String(year);
}
