export type CardTimeKind =
  | 'done'
  | 'progressed'
  | 'paused'
  | 'time_up'
  | 'upcoming'
  | 'no_time';

export interface CardTimeVisual {
  kind: CardTimeKind;
  progress: number | null;
  isLive: boolean;
  isIndeterminate: boolean;
  label: string;
  compactLabel: string;
}

export interface TimerSnapshot {
  isRunning: boolean;
  isPaused: boolean;
  isCountDown: boolean;
  progress: number | null;
  label: string | null;
  plannedLabel: string | null;
}

export interface BentoCardStateInput {
  done: boolean;
  source: 'todo' | 'plannerItem' | 'prayer' | 'activityLog';
  kind: string;
  rawStatus?: string;
  rawType?: string;
  hasDuration?: boolean;
  startTimeMs?: number;
  endTimeMs?: number;
  nowMs: number;
  isArabic: boolean;
  timer?: TimerSnapshot | null;
}

export interface AnytimeTileStateInput {
  done: boolean;
  rawStatus?: string;
  timer?: TimerSnapshot | null;
  isArabic: boolean;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

export function formatShortDuration(minutes: number, isArabic: boolean): string {
  const safe = Math.max(1, Math.round(minutes));
  if (safe < 60) {
    return isArabic ? `${safe}د` : `${safe}m`;
  }
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (m === 0) {
    return isArabic ? `${h}س` : `${h}h`;
  }
  return isArabic ? `${h}س ${m}د` : `${h}h ${m}m`;
}

const FALLBACK_EVENT_WINDOW_MS = 30 * 60 * 1000;
const UPCOMING_LABEL_HORIZON_MIN = 360;

export function computeBentoCardState(input: BentoCardStateInput): CardTimeVisual {
  const {
    done,
    source,
    kind,
    rawStatus,
    rawType,
    hasDuration,
    startTimeMs,
    endTimeMs,
    nowMs,
    isArabic,
    timer,
  } = input;

  if (done) {
    return {
      kind: 'done',
      progress: 1,
      isLive: false,
      isIndeterminate: false,
      label: isArabic ? 'تم' : 'Done',
      compactLabel: isArabic ? 'تم' : 'Done',
    };
  }

  if (timer?.isRunning) {
    if (timer.isCountDown && timer.progress !== null && timer.progress >= 1) {
      return {
        kind: 'time_up',
        progress: 1,
        isLive: false,
        isIndeterminate: false,
        label: isArabic ? 'انتهى الوقت' : 'Time up',
        compactLabel: isArabic ? 'انتهى' : 'Time up',
      };
    }
    if (timer.isCountDown && timer.progress !== null) {
      const p = clamp01(timer.progress);
      const pct = Math.max(1, Math.min(99, Math.round(p * 100)));
      return {
        kind: 'progressed',
        progress: p,
        isLive: true,
        isIndeterminate: false,
        label: timer.label
          ? isArabic
            ? `متبقي ${timer.label}`
            : `${timer.label} left`
          : isArabic
          ? 'جارٍ'
          : 'Live',
        compactLabel: `${pct}%`,
      };
    }
    const liveLabel = timer.label ?? (isArabic ? 'نشط' : 'Live');
    return {
      kind: 'progressed',
      progress: null,
      isLive: true,
      isIndeterminate: true,
      label: liveLabel,
      compactLabel: liveLabel,
    };
  }

  if (timer?.isPaused) {
    return {
      kind: 'paused',
      progress: timer.isCountDown ? clamp01(timer.progress ?? 0) : null,
      isLive: false,
      isIndeterminate: false,
      label: timer.label
        ? isArabic
          ? `متوقف · ${timer.label}`
          : `Paused · ${timer.label}`
        : isArabic
        ? 'متوقف'
        : 'Paused',
      compactLabel: isArabic ? 'متوقف' : 'Paused',
    };
  }

  if (rawStatus === 'not_done') {
    return {
      kind: 'time_up',
      progress: 1,
      isLive: false,
      isIndeterminate: false,
      label: isArabic ? 'انتهى الوقت' : 'Time up',
      compactLabel: isArabic ? 'انتهى' : 'Time up',
    };
  }

  if (!hasDuration) {
    if (source === 'todo' && kind === 'task') {
      return {
        kind: 'no_time',
        progress: null,
        isLive: false,
        isIndeterminate: false,
        label: isArabic ? 'بدون وقت' : 'No time',
        compactLabel: isArabic ? 'بدون وقت' : 'No time',
      };
    }
    if (typeof startTimeMs === 'number') {
      if (nowMs < startTimeMs) {
        const diffMin = Math.max(1, Math.ceil((startTimeMs - nowMs) / 60000));
        const label =
          diffMin <= UPCOMING_LABEL_HORIZON_MIN
            ? isArabic
              ? `بعد ${formatShortDuration(diffMin, true)}`
              : `In ${formatShortDuration(diffMin, false)}`
            : '';
        const compactLabel =
          diffMin < 60
            ? isArabic
              ? `بعد ${formatShortDuration(diffMin, true)}`
              : `In ${formatShortDuration(diffMin, false)}`
            : '';
        return {
          kind: 'upcoming',
          progress: 0,
          isLive: false,
          isIndeterminate: false,
          label,
          compactLabel,
        };
      }
      if (rawType === 'reminder') {
        return {
          kind: 'time_up',
          progress: 1,
          isLive: false,
          isIndeterminate: false,
          label: isArabic ? 'انتهى الوقت' : 'Time up',
          compactLabel: isArabic ? 'انتهى' : 'Time up',
        };
      }
      const fallbackEnd = startTimeMs + FALLBACK_EVENT_WINDOW_MS;
      if (nowMs >= fallbackEnd) {
        return {
          kind: 'time_up',
          progress: 1,
          isLive: false,
          isIndeterminate: false,
          label: isArabic ? 'انتهى الوقت' : 'Time up',
          compactLabel: isArabic ? 'انتهى' : 'Time up',
        };
      }
      const ratio = clamp01((nowMs - startTimeMs) / FALLBACK_EVENT_WINDOW_MS);
      const remMin = Math.max(1, Math.ceil((fallbackEnd - nowMs) / 60000));
      return {
        kind: 'progressed',
        progress: ratio,
        isLive: true,
        isIndeterminate: false,
        label: isArabic
          ? `متبقي ${formatShortDuration(remMin, true)}`
          : `${formatShortDuration(remMin, false)} left`,
        compactLabel: `${Math.max(1, Math.min(99, Math.round(ratio * 100)))}%`,
      };
    }
    return {
      kind: 'no_time',
      progress: null,
      isLive: false,
      isIndeterminate: false,
      label: isArabic ? 'بدون وقت' : 'No time',
      compactLabel: isArabic ? 'بدون وقت' : 'No time',
    };
  }

  // A countdown task that has not been started must stay hollow at 0% —
  // never fall through to wall-clock elapsed progress.
  if (source === 'todo' && kind === 'task' && hasDuration && rawStatus === 'not_started') {
    return {
      kind: 'upcoming',
      progress: 0,
      isLive: false,
      isIndeterminate: false,
      label: timer?.plannedLabel ?? (isArabic ? 'لم تبدأ' : 'Not started'),
      compactLabel: timer?.plannedLabel ?? '',
    };
  }

  if (
    typeof startTimeMs === 'number' &&
    typeof endTimeMs === 'number' &&
    endTimeMs > startTimeMs
  ) {
    if (nowMs < startTimeMs) {
      const diffMin = Math.max(1, Math.ceil((startTimeMs - nowMs) / 60000));
      const label =
        diffMin <= UPCOMING_LABEL_HORIZON_MIN
          ? isArabic
            ? `بعد ${formatShortDuration(diffMin, true)}`
            : `In ${formatShortDuration(diffMin, false)}`
          : '';
      const compactLabel =
        diffMin < 60
          ? isArabic
            ? `بعد ${formatShortDuration(diffMin, true)}`
            : `In ${formatShortDuration(diffMin, false)}`
          : '';
      return {
        kind: 'upcoming',
        progress: 0,
        isLive: false,
        isIndeterminate: false,
        label,
        compactLabel,
      };
    }
    if (nowMs >= endTimeMs) {
      return {
        kind: 'time_up',
        progress: 1,
        isLive: false,
        isIndeterminate: false,
        label: isArabic ? 'انتهى الوقت' : 'Time up',
        compactLabel: isArabic ? 'انتهى' : 'Time up',
      };
    }
    const ratio = clamp01((nowMs - startTimeMs) / (endTimeMs - startTimeMs));
    const remMin = Math.max(1, Math.ceil((endTimeMs - nowMs) / 60000));
    return {
      kind: 'progressed',
      progress: ratio,
      isLive: true,
      isIndeterminate: false,
      label: isArabic
        ? `متبقي ${formatShortDuration(remMin, true)}`
        : `${formatShortDuration(remMin, false)} left`,
      compactLabel: `${Math.max(1, Math.min(99, Math.round(ratio * 100)))}%`,
    };
  }

  return {
    kind: 'no_time',
    progress: null,
    isLive: false,
    isIndeterminate: false,
    label: isArabic ? 'بدون وقت' : 'No time',
    compactLabel: isArabic ? 'بدون وقت' : 'No time',
  };
}

export function computeAnytimeTileState(input: AnytimeTileStateInput): CardTimeVisual {
  const { done, rawStatus, timer, isArabic } = input;

  if (done) {
    return {
      kind: 'done',
      progress: 1,
      isLive: false,
      isIndeterminate: false,
      label: isArabic ? 'تم' : 'Done',
      compactLabel: isArabic ? 'تم' : 'Done',
    };
  }

  if (timer?.isRunning) {
    if (timer.isCountDown && timer.progress !== null && timer.progress >= 1) {
      return {
        kind: 'time_up',
        progress: 1,
        isLive: false,
        isIndeterminate: false,
        label: isArabic ? 'انتهى الوقت' : 'Time up',
        compactLabel: isArabic ? 'انتهى' : 'Time up',
      };
    }
    if (timer.isCountDown && timer.progress !== null) {
      const p = clamp01(timer.progress);
      const pct = Math.max(1, Math.min(99, Math.round(p * 100)));
      return {
        kind: 'progressed',
        progress: p,
        isLive: true,
        isIndeterminate: false,
        label: timer.label
          ? isArabic
            ? `متبقي ${timer.label}`
            : `${timer.label} left`
          : isArabic
          ? 'جارٍ'
          : 'Live',
        compactLabel: `${pct}%`,
      };
    }
    const liveLabel = timer.label ?? (isArabic ? 'نشط' : 'Live');
    return {
      kind: 'progressed',
      progress: null,
      isLive: true,
      isIndeterminate: true,
      label: liveLabel,
      compactLabel: liveLabel,
    };
  }

  if (timer?.isPaused) {
    return {
      kind: 'paused',
      progress: timer.isCountDown ? clamp01(timer.progress ?? 0) : null,
      isLive: false,
      isIndeterminate: false,
      label: timer.label
        ? isArabic
          ? `متوقف · ${timer.label}`
          : `Paused · ${timer.label}`
        : isArabic
        ? 'متوقف'
        : 'Paused',
      compactLabel: isArabic ? 'متوقف' : 'Paused',
    };
  }

  if (rawStatus === 'not_done') {
    return {
      kind: 'time_up',
      progress: 1,
      isLive: false,
      isIndeterminate: false,
      label: isArabic ? 'انتهى الوقت' : 'Time up',
      compactLabel: isArabic ? 'انتهى' : 'Time up',
    };
  }

  if (timer?.plannedLabel) {
    return {
      kind: 'upcoming',
      progress: 0,
      isLive: false,
      isIndeterminate: false,
      label: timer.plannedLabel,
      compactLabel: timer.plannedLabel,
    };
  }

  return {
    kind: 'no_time',
    progress: null,
    isLive: false,
    isIndeterminate: false,
    label: isArabic ? 'بدون وقت' : 'No time',
    compactLabel: isArabic ? 'بدون وقت' : 'No time',
  };
}
