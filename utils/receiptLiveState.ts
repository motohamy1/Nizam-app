export type ReceiptItemPhase =
  | 'undone'
  | 'deleted'
  | 'done'
  | 'live'
  | 'paused'
  | 'past_unstarted'
  | 'upcoming'
  | 'info';

export type ReceiptBadgeTone = 'done' | 'live' | 'ended' | 'muted';

export interface ReceiptItemLike {
  id?: string;
  kind?: string;
  summary?: string;
  targetId?: string;
  targetTimeMs?: number;
  undone?: boolean;
  canUndo?: boolean;
}

export interface TodoLiveLike {
  _id?: string;
  status?: string;
  dueDate?: number;
  timerDuration?: number;
  timerDirection?: string;
  timerStartTime?: number;
  completedAt?: number;
  actualDurationMs?: number;
}

export interface ResolveReceiptItemInput {
  item: ReceiptItemLike;
  todo?: TodoLiveLike | null;
  fallbackStatus?: string;
  hasTodosLoaded: boolean;
  nowMs: number;
  isArabic: boolean;
  canActivate: boolean;
  canComplete: boolean;
}

export interface ResolvedReceiptItemState {
  phase: ReceiptItemPhase;
  displaySummary: string;
  badge: {
    label: string;
    icon: 'checkmark-circle' | 'radio-button-on' | 'time-outline' | 'trash-outline';
    tone: ReceiptBadgeTone;
  } | null;
  action: {
    kind: 'start' | 'complete';
    label: string;
    icon: 'play' | 'checkmark';
  } | null;
  showUndo: boolean;
}

const STALE_DURATION_TAG_RE = /\s*\((?:\d+h\s*)?(?:\d+m\s*)?(?:left|elapsed)\)\s*/gi;
const SUMMARY_TIME_RANGE_RE = /(\d{1,2}):(\d{2})\s*[→>-]+\s*(\d{1,2}):(\d{2})/;
const ENDED_GRACE_MS = 60_000;

export function stripStaleDurationTag(text: string): string {
  return String(text || '')
    .replace(STALE_DURATION_TAG_RE, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocalHHMM(ms: number): string {
  const dt = new Date(ms);
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function formatCompactMins(ms: number): string {
  const totalMins = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function getScheduledWindowEndMs(
  todo?: TodoLiveLike | null,
  item?: ReceiptItemLike
): number | undefined {
  if (
    todo &&
    typeof todo.dueDate === 'number' &&
    todo.dueDate > 0 &&
    typeof todo.timerDuration === 'number' &&
    todo.timerDuration > 0 &&
    todo.timerDirection !== 'up'
  ) {
    return todo.dueDate + todo.timerDuration;
  }

  const summary = String(item?.summary || '');
  const anchorMs =
    typeof item?.targetTimeMs === 'number' && item.targetTimeMs > 0
      ? item.targetTimeMs
      : typeof todo?.dueDate === 'number' && todo.dueDate > 0
      ? todo.dueDate
      : undefined;

  if (anchorMs === undefined) return undefined;

  const match = summary.match(SUMMARY_TIME_RANGE_RE);
  if (!match) return undefined;

  const startH = Number(match[1]);
  const startM = Number(match[2]);
  const endH = Number(match[3]);
  const endM = Number(match[4]);
  if (
    startH > 23 ||
    endH > 23 ||
    startM > 59 ||
    endM > 59
  ) {
    return undefined;
  }

  const startDt = new Date(anchorMs);
  startDt.setHours(startH, startM, 0, 0);
  const endDt = new Date(anchorMs);
  endDt.setHours(endH, endM, 0, 0);
  if (endDt.getTime() <= startDt.getTime()) {
    endDt.setDate(endDt.getDate() + 1);
  }
  return endDt.getTime();
}

export function resolveReceiptItemLiveState({
  item,
  todo,
  fallbackStatus,
  hasTodosLoaded,
  nowMs,
  isArabic,
  canActivate,
  canComplete,
}: ResolveReceiptItemInput): ResolvedReceiptItemState {
  const rawSummary = String(item.summary || '');
  const strippedSummary = stripStaleDurationTag(rawSummary);
  const kind = String(item.kind || '');
  const status = todo?.status ?? fallbackStatus;

  if (item.undone) {
    return {
      phase: 'undone',
      displaySummary: strippedSummary,
      badge: null,
      action: null,
      showUndo: false,
    };
  }

  if (kind !== 'todo_created' && kind !== 'todo_updated') {
    return {
      phase: 'info',
      displaySummary: rawSummary,
      badge: null,
      action: null,
      showUndo: Boolean(item.canUndo),
    };
  }

  const isLoggedCompleted = /^Logged completed\b/i.test(rawSummary);
  const isCreatedStarted = /^Created & started\b/i.test(rawSummary);

  if (status === 'done' || isLoggedCompleted) {
    return {
      phase: 'done',
      displaySummary: strippedSummary,
      badge: {
        label: isArabic ? 'مكتملة' : 'Done',
        icon: 'checkmark-circle',
        tone: 'done',
      },
      action: null,
      showUndo: Boolean(item.canUndo && (!hasTodosLoaded || Boolean(todo) || isLoggedCompleted)),
    };
  }

  if (hasTodosLoaded && item.targetId && !todo && !fallbackStatus) {
    return {
      phase: 'deleted',
      displaySummary: strippedSummary,
      badge: {
        label: isArabic ? 'محذوفة' : 'Removed',
        icon: 'trash-outline',
        tone: 'muted',
      },
      action: null,
      showUndo: false,
    };
  }

  if (status === 'in_progress') {
    return {
      phase: 'live',
      displaySummary: strippedSummary,
      badge: {
        label: isArabic ? 'نشط' : 'Live',
        icon: 'radio-button-on',
        tone: 'live',
      },
      action: null,
      showUndo: Boolean(item.canUndo),
    };
  }

  if (kind === 'todo_updated') {
    return {
      phase: 'info',
      displaySummary: rawSummary,
      badge: null,
      action: null,
      showUndo: Boolean(item.canUndo),
    };
  }

  if (!hasTodosLoaded && isCreatedStarted) {
    return {
      phase: 'live',
      displaySummary: strippedSummary,
      badge: {
        label: isArabic ? 'نشط' : 'Live',
        icon: 'radio-button-on',
        tone: 'live',
      },
      action: null,
      showUndo: Boolean(item.canUndo),
    };
  }

  if (status === 'paused') {
    return {
      phase: 'paused',
      displaySummary: strippedSummary,
      badge: null,
      action:
        canActivate && item.targetId
          ? {
              kind: 'start',
              label: isArabic ? 'متابعة' : 'Resume',
              icon: 'play',
            }
          : null,
      showUndo: Boolean(item.canUndo),
    };
  }

  const endMs = getScheduledWindowEndMs(todo, item);
  if (typeof endMs === 'number' && endMs < nowMs - ENDED_GRACE_MS) {
    const endLabel = formatLocalHHMM(endMs);
    return {
      phase: 'past_unstarted',
      displaySummary: strippedSummary,
      badge: {
        label: isArabic ? `انتهى وقتها ${endLabel}` : `Ended ${endLabel}`,
        icon: 'time-outline',
        tone: 'ended',
      },
      action:
        canComplete && hasTodosLoaded && Boolean(todo)
          ? {
              kind: 'complete',
              label: isArabic ? 'تمت' : 'Done',
              icon: 'checkmark',
            }
          : null,
      showUndo: Boolean(item.canUndo),
    };
  }

  let displaySummary = rawSummary;
  if (
    todo &&
    typeof todo.dueDate === 'number' &&
    todo.dueDate <= nowMs &&
    typeof endMs === 'number' &&
    endMs > nowMs
  ) {
    displaySummary = `${strippedSummary} (${formatCompactMins(endMs - nowMs)} left)`;
  }

  return {
    phase: 'upcoming',
    displaySummary,
    badge: null,
    action:
      canActivate && item.targetId && (!hasTodosLoaded || Boolean(todo) || Boolean(fallbackStatus))
        ? {
            kind: 'start',
            label: isArabic ? 'تشغيل' : 'Start',
            icon: 'play',
          }
        : null,
    showUndo: Boolean(item.canUndo),
  };
}
