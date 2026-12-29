import type {
  SpongyActivityLog,
  SpongyCatchUpItem,
  SpongyCatchUpSummary,
  SpongyDaySession,
  SpongyMessage,
  SpongyReceiptItem,
  SpongySuggestedLink,
} from '@/hooks/useSpongyOrchestrator';
import type { CrewBotKey } from './FreeCrewDock';
import { isExplicitClockTime } from '@/utils/timerActions';
import { computeTaskTimelineSlices, type TaskTimelineModel } from '@/utils/taskTimeline';
import { getPrayerEmoji, getPrayerKeyFromTitle, isPrayerTitle } from '@/utils/prayerHelpers';
import type { PrayerTimeItem } from '@/utils/prayerTimes';
import {
  format24hTime,
  formatDurationCompact,
  formatMinutes24h,
} from './spongyTheme';

export type WheelSlotKind =
  | 'pre_start'
  | 'morning_gap'
  | 'day_off'
  | 'focus'
  | 'reactive'
  | 'rest'
  | 'prayer'
  | 'drift'
  | 'envelope'
  | 'parallel'
  | 'live'
  | 'unlogged'
  | 'free'
  | 'planned';

export type WheelTokenVariant =
  | 'start_pill'
  | 'gap_pill'
  | 'free_pill'
  | 'quiet_hour'
  | 'unlogged_pill'
  | 'activity_chip'
  | 'prayer_event'
  | 'planned_pill'
  | 'live_timer'
  | 'stack_badges'
  | 'parallel_pair'
  | 'emblem'
  | 'micro_note';

export type WheelRailState =
  | 'focus_live'
  | 'focus_planned'
  | 'focus_paused'
  | 'focus'
  | 'reactive'
  | 'drift'
  | 'rest'
  | 'unlogged'
  | 'idle';

export interface WheelRailSegment {
  id: string;
  startHourPos: number;
  endHourPos: number;
  state: Exclude<WheelRailState, 'idle'>;
  bots: CrewBotKey[];
  lane: number;
  laneCount: number;
  taskId?: string;
  roundStart?: boolean;
  roundEnd?: boolean;
}

export type WheelActionMarkerKind =
  | 'goal'
  | 'space'
  | 'folder'
  | 'note'
  | 'reminder'
  | 'task'
  | 'timer'
  | 'memory'
  | 'widget'
  | 'ai';

export interface WheelActionMarker {
  id: string;
  kind: WheelActionMarkerKind;
  icon: string;
  accentKey: 'lavender' | 'lime' | 'cream' | 'mint' | 'rose' | 'accent' | 'muted';
  label: string;
  summary: string;
  timeMs: number;
  messageId?: string;
  receiptItem?: SpongyReceiptItem;
}

export interface WheelStackBadge {
  bg: string;
  fg: string;
  text: string;
}

export interface WheelChronSlot {
  id: string;
  sortMinutes: number;
  endMinutes?: number;
  /** True chronological position in hours relative to startHour. */
  hourPos: number;
  /** Slightly relaxed position in hours so nearby floating cards never collide. */
  displayHourPos: number;
  timeLabel: string;
  rangeLabel: string;
  expectedEndLabel?: string;
  pausedDurationLabel?: string;
  taskSymbol?: string;
  taskTimelineModel?: TaskTimelineModel;
  kind: WheelSlotKind;
  railState: WheelRailState;
  actionMarkers?: WheelActionMarker[];
  actor: 'spongy' | 'goals' | 'spaces' | 'streak' | 'user' | 'free';
  bots: CrewBotKey[];
  title: string;
  subtitle: string;
  tokenVariant: WheelTokenVariant;
  primaryTokenText: string;
  secondaryTokenText?: string;
  emoji?: string;
  stackBadges?: WheelStackBadge[];
  noteLines?: string[];
  accentKey: 'lavender' | 'lime' | 'cream' | 'mint' | 'rose' | 'accent' | 'muted';
  log?: SpongyActivityLog;
  carveOuts?: SpongyActivityLog[];
  parallelLogs?: SpongyActivityLog[];
  todo?: any;
  runningTodo?: any;
  taskStatus?: string;
  taskDurationMs?: number;
  activeTaskPosition?: { index: number; total: number };
  catchUpItems?: SpongyCatchUpItem[];
  receiptItems?: SpongyReceiptItem[];
  suggestedLinks?: SpongySuggestedLink[];
  sourceMessageId?: string;
  isNow?: boolean;
  isFresh?: boolean;
}

export interface BuildWheelSlotsInput {
  selectedDayKey: string;
  todayDayKey: string;
  nowMs: number;
  session: SpongyDaySession | null | undefined;
  logs: SpongyActivityLog[];
  messages: SpongyMessage[];
  dayTasks: any[];
  runningTodo: any | null;
  focusedActiveTodo?: any | null;
  activeTaskPosition?: { index: number; total: number } | null;
  autoCompletedTodo: any | null;
  catchUpSummary: SpongyCatchUpSummary | undefined;
  latestSpongyMessage: SpongyMessage | null;
  showPrayers?: boolean;
  prayerTimes?: PrayerTimeItem[];
  isArabic: boolean;
}

const MIN_CARD_HOUR_GAP = 0.46;
const MAX_WHEEL_HOURS = 28;

function minutesOfDay(ts: number): number {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}

function formatHourMin(totalMins: number): string {
  const wrapped = ((Math.floor(totalMins) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function shortDur(ms: number, isArabic: boolean): string {
  const mins = Math.max(0, Math.round(ms / 60000));
  if (mins < 60) return isArabic ? `${mins}د` : `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (m === 0) return isArabic ? `${h}س` : `${h}h`;
  return `${h}h${String(m).padStart(2, '0')}`;
}

function inferBotsFromLog(log: SpongyActivityLog, carveOuts?: SpongyActivityLog[]): CrewBotKey[] {
  const set = new Set<CrewBotKey>();
  const checkOne = (item: SpongyActivityLog) => {
    if (item.actor === 'goals' || item.linkedGoalId || item.suggestedEntityKind === 'goal') {
      set.add('goals');
    }
    if (
      item.actor === 'spaces' ||
      item.linkedProjectId ||
      item.linkedCategoryId ||
      item.linkedSubCategoryId ||
      item.suggestedEntityKind === 'project' ||
      item.suggestedEntityKind === 'category' ||
      item.suggestedEntityKind === 'subcategory'
    ) {
      set.add('spaces');
    }
    if (item.actor === 'streak' || item.bucket === 'rest' || item.bucket === 'drift') {
      set.add('streak');
    }
  };
  checkOne(log);
  if (carveOuts) carveOuts.forEach(checkOne);
  return Array.from(set);
}

function inferBotsFromTodo(todo: any): CrewBotKey[] {
  const bots: CrewBotKey[] = [];
  if (todo?.goalId) bots.push('goals');
  if (todo?.projectId || todo?.categoryId || todo?.subCategoryId) bots.push('spaces');
  if (todo?.status === 'in_progress') bots.push('streak');
  return Array.from(new Set(bots));
}

function resolveTaskSymbol(todo: any): string {
  if (todo?.type === 'meeting' || todo?.meetingLink) return 'videocam';
  if (todo?.type === 'appointment' || todo?.location) return 'calendar';
  if (todo?.type === 'reminder') return 'notifications';
  if (todo?.goalId) return 'flag';
  if (todo?.projectId || todo?.categoryId || todo?.subCategoryId) return 'layers';
  return 'flash';
}

function bucketAccent(bucket: string): WheelChronSlot['accentKey'] {
  switch (bucket) {
    case 'planned_focus':
      return 'lime';
    case 'reactive_work':
      return 'cream';
    case 'rest':
      return 'mint';
    case 'drift':
      return 'rose';
    default:
      return 'lavender';
  }
}

function badgeColorsForBucket(bucket: string): { bg: string; fg: string } {
  switch (bucket) {
    case 'planned_focus':
      return { bg: '#E5F19D', fg: '#16270E' };
    case 'reactive_work':
      return { bg: '#F6E5C9', fg: '#2D1E0C' };
    case 'rest':
      return { bg: '#DEFEF9', fg: '#0A2B3A' };
    case 'drift':
      return { bg: '#FB7185', fg: '#2D050D' };
    default:
      return { bg: '#DBD4FD', fg: '#23173D' };
  }
}

function actorOfLog(log: SpongyActivityLog): WheelChronSlot['actor'] {
  if (
    log.actor === 'goals' ||
    log.actor === 'spaces' ||
    log.actor === 'streak' ||
    log.actor === 'user' ||
    log.actor === 'spongy'
  ) {
    return log.actor;
  }
  return 'spongy';
}

function railStateForSlot(
  slot: Pick<WheelChronSlot, 'kind' | 'runningTodo' | 'log'>
): WheelRailState {
  if (slot.log?.isFuzzyDuration) return 'idle';
  switch (slot.kind) {
    case 'live':
      return 'idle';
    case 'focus':
    case 'envelope':
    case 'parallel':
      return 'focus';
    case 'reactive':
      return 'reactive';
    case 'drift':
    case 'morning_gap':
      return 'drift';
    case 'rest':
    case 'day_off':
      return 'rest';
    case 'prayer':
      return 'idle';
    case 'unlogged':
      return 'unlogged';
    case 'free':
    case 'pre_start':
    case 'planned':
    default:
      return 'idle';
  }
}

function mapReceiptToActionMarker(
  item: SpongyReceiptItem,
  msg: SpongyMessage,
  isArabic: boolean
): WheelActionMarker | null {
  if (item.undone) return null;
  const timeMs = typeof item.targetTimeMs === 'number' ? item.targetTimeMs : msg.recordedAt;
  const k = item.kind;

  if (k === 'goal_created' || k === 'goal_completed' || k === 'goal_milestone') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'goal',
      icon: k === 'goal_completed' ? 'trophy' : 'flag',
      accentKey: 'rose',
      label: isArabic ? 'هدف' : 'Goal',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (k === 'project_created') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'space',
      icon: 'layers',
      accentKey: 'lavender',
      label: isArabic ? 'مساحة' : 'Space',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (k === 'category_created' || k === 'subcategory_created') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'folder',
      icon: 'folder-open',
      accentKey: 'lavender',
      label: isArabic ? 'مجلد' : 'Folder',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (k === 'note_created') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'note',
      icon: 'document-text',
      accentKey: 'cream',
      label: isArabic ? 'ملاحظة' : 'Note',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (k === 'reminder_created') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'reminder',
      icon: 'notifications',
      accentKey: 'accent',
      label: isArabic ? 'تذكير' : 'Reminder',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (
    k === 'todo_created' ||
    k === 'todo_updated' ||
    k === 'todo' ||
    k === 'subtask_created' ||
    k === 'checklist_created'
  ) {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'task',
      icon: k === 'checklist_created' ? 'list' : 'checkmark-circle',
      accentKey: 'lime',
      label: isArabic ? 'مهمة' : 'Task',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (k === 'timer_started' || k === 'overtime_bridge') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'timer',
      icon: 'timer',
      accentKey: 'lime',
      label: isArabic ? 'مؤقت' : 'Timer',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (k === 'memory') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'memory',
      icon: 'hardware-chip',
      accentKey: 'mint',
      label: isArabic ? 'ذاكرة' : 'Memory',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (k === 'widget') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'widget',
      icon: 'grid',
      accentKey: 'accent',
      label: isArabic ? 'ودجت' : 'Widget',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  if (k === 'activity_log_update') {
    return {
      id: `act_${msg._id}_${item.id}`,
      kind: 'ai',
      icon: 'sparkles',
      accentKey: 'mint',
      label: isArabic ? 'تعديل' : 'Updated',
      summary: item.summary,
      timeMs,
      messageId: msg._id,
      receiptItem: item,
    };
  }
  return null;
}

const BACKGROUND_PRIORITY: Record<Exclude<WheelRailState, 'idle'>, number> = {
  unlogged: 1,
  rest: 2,
  drift: 3,
  reactive: 4,
  focus: 5,
  focus_paused: 6,
  focus_planned: 7,
  focus_live: 8,
};

function formatSlotClock(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getLiveOrPausedReadout(todo: any, nowMs: number): string | undefined {
  const dur = typeof todo?.timerDuration === 'number' ? todo.timerDuration : 0;
  const isCountDown = dur > 0 && todo?.timerDirection !== 'up';
  if (todo?.status === 'in_progress' && typeof todo?.timerStartTime === 'number') {
    const elapsed = Math.max(0, nowMs - todo.timerStartTime);
    return formatSlotClock(isCountDown ? Math.max(0, dur - elapsed) : elapsed);
  }
  if (todo?.status === 'paused') {
    if (typeof todo?.timeLeftAtPause === 'number') {
      return formatSlotClock(todo.timeLeftAtPause);
    }
    return isCountDown ? formatSlotClock(dur) : '00:00';
  }
  return dur > 0 ? formatDurationCompact(dur, false) : undefined;
}

function isCardVariant(variant: WheelTokenVariant): boolean {
  return (
    variant === 'planned_pill' ||
    variant === 'live_timer' ||
    variant === 'activity_chip' ||
    variant === 'prayer_event' ||
    variant === 'gap_pill' ||
    variant === 'start_pill' ||
    variant === 'stack_badges' ||
    variant === 'parallel_pair'
  );
}

export function buildWheelChronSlots(input: BuildWheelSlotsInput): {
  slots: WheelChronSlot[];
  railSegments: WheelRailSegment[];
  defaultIndex: number;
  startHour: number;
  endHour: number;
  nowHourPos: number | null;
  defaultHourPos: number;
} {
  const {
    selectedDayKey,
    todayDayKey,
    nowMs,
    session,
    logs,
    messages,
    dayTasks,
    runningTodo,
    autoCompletedTodo,
    latestSpongyMessage,
    showPrayers = false,
    prayerTimes = [],
    isArabic,
  } = input;

  const isToday = selectedDayKey === todayDayKey;
  const [selY, selM, selD] = selectedDayKey.split('-').map(Number);
  const dayStartMs = new Date(selY, (selM || 1) - 1, selD || 1, 0, 0, 0, 0).getTime();

  const wakeMins = typeof session?.wakeBaselineMins === 'number' ? session.wakeBaselineMins : 8 * 60;
  const rawSleepMins =
    typeof session?.sleepCutoffMins === 'number' ? session.sleepCutoffMins : 23 * 60;
  const tsToDayMinutes = (ts: number): number => (ts - dayStartMs) / 60000;

  const rawNowMins = isToday ? tsToDayMinutes(nowMs) : wakeMins;
  const nowMins = Math.max(0, rawNowMins);
  const nowHour = Math.floor(nowMins / 60);

  const rawStartedMins =
    typeof session?.startedAt === 'number' ? tsToDayMinutes(session.startedAt) : wakeMins;
  const hasSameDayStart =
    typeof session?.startedAt === 'number' && rawStartedMins >= 0 && rawStartedMins < 1440;
  const startedMins = hasSameDayStart ? rawStartedMins : wakeMins;
  const effectiveWakeMins = Math.min(wakeMins, startedMins);
  const sleepMins =
    rawSleepMins <= effectiveWakeMins ? rawSleepMins + 1440 : rawSleepMins;

  // Gather unfinished timed/active tasks for this day (preserving multi-task visibility)
  const taskCandidates: any[] = [];
  const seenTaskIds = new Set<string>();
  for (const todo of dayTasks || []) {
    if (!todo || todo.status === 'done' || todo.parentId) continue;
    if (todo.type && todo.type !== 'task') continue;
    const isActive = todo.status === 'in_progress' || todo.status === 'paused';
    const hasCountdown =
      todo.timerDirection !== 'up' &&
      typeof todo.timerDuration === 'number' &&
      todo.timerDuration > 0;
    if (!isActive && !hasCountdown && !isExplicitClockTime(todo.dueDate)) continue;
    const tid = String(todo._id);
    if (seenTaskIds.has(tid)) continue;
    seenTaskIds.add(tid);
    taskCandidates.push(todo);
  }
  if (isToday && runningTodo && !seenTaskIds.has(String(runningTodo._id))) {
    seenTaskIds.add(String(runningTodo._id));
    taskCandidates.unshift(runningTodo);
  }

  // Compute task timeline models so hour bounds cover all worked slices & shifted expected ends
  const taskModels = taskCandidates.map((todo) => ({
    todo,
    model: computeTaskTimelineSlices(
      todo,
      nowMs,
      isExplicitClockTime(todo.dueDate)
        ? todo.dueDate
        : todo._creationTime ?? nowMs
    ),
  }));

  // Determine continuous hour range (startHour .. endHour)
  let startHour = Math.floor(effectiveWakeMins / 60);
  let endHour = Math.ceil(sleepMins / 60);
  if (isToday) {
    startHour = Math.min(startHour, Math.max(0, nowHour - 1), Math.floor(startedMins / 60));
    endHour = Math.max(endHour, nowHour + 2);
  }
  if (session?.morningGapStatus === 'pending' && session.morningGapFromMs) {
    startHour = Math.min(startHour, Math.floor(tsToDayMinutes(session.morningGapFromMs) / 60));
  }
  for (const log of logs || []) {
    if (log.isDeleted || log.isFuzzyDuration) continue;
    if (typeof log.startTime === 'number') {
      const sm = tsToDayMinutes(log.startTime);
      if (sm >= -60 && sm < 1440 + 720) {
        startHour = Math.min(startHour, Math.floor(sm / 60));
      }
    }
    if (typeof log.endTime === 'number') {
      const em = tsToDayMinutes(log.endTime);
      if (em > 0 && em < 1440 + 720) {
        endHour = Math.max(endHour, Math.ceil(em / 60));
      }
    }
  }
  for (const { model } of taskModels) {
    for (const g of model.groups) {
      const sm = tsToDayMinutes(g.startMs);
      const em = tsToDayMinutes(g.endMs);
      if (sm >= -60 && sm < 1440 + 720) {
        startHour = Math.min(startHour, Math.floor(sm / 60));
      }
      if (em > 0 && em < 1440 + 720) {
        endHour = Math.max(endHour, Math.ceil(em / 60));
      }
    }
  }
  startHour = Math.max(0, Math.min(23, startHour));
  endHour = Math.min(startHour + MAX_WHEEL_HOURS, Math.max(startHour + 8, endHour));

  const minToHourPos = (dayMin: number) => (dayMin - startHour * 60) / 60;
  const tsToHourPos = (ts: number) => minToHourPos(tsToDayMinutes(ts));
  const maxHourPos = endHour - startHour;
  const nowHourPos = isToday
    ? Math.max(0, Math.min(maxHourPos, minToHourPos(nowMins)))
    : null;

  const latestReceipts = latestSpongyMessage?.receiptItems || [];
  const latestSuggested = (latestSpongyMessage?.suggestedLinks || []).filter((s) => !s.resolved);
  const receiptByTargetId = new Map<string, SpongyReceiptItem[]>();
  for (const r of latestReceipts) {
    if (r.targetId && !r.undone) {
      const list = receiptByTargetId.get(r.targetId) || [];
      list.push(r);
      receiptByTargetId.set(r.targetId, list);
    }
  }
  const suggestedByLogId = new Map<string, SpongySuggestedLink[]>();
  for (const s of latestSuggested) {
    if (s.activityLogId) {
      const list = suggestedByLogId.get(s.activityLogId) || [];
      list.push(s);
      suggestedByLogId.set(s.activityLogId, list);
    }
  }

  const rawSlots: Array<Omit<WheelChronSlot, 'railState' | 'hourPos' | 'displayHourPos'>> = [];
  const pushSlot = (s: Omit<WheelChronSlot, 'railState' | 'hourPos' | 'displayHourPos'>) =>
    rawSlots.push(s);

  const childrenByEnvelope = new Map<string, SpongyActivityLog[]>();
  const topLevelLogs: SpongyActivityLog[] = [];
  for (const log of logs || []) {
    if (log.isDeleted) continue;
    if (log.parentEnvelopeId) {
      const list = childrenByEnvelope.get(log.parentEnvelopeId) || [];
      list.push(log);
      childrenByEnvelope.set(log.parentEnvelopeId, list);
    } else {
      topLevelLogs.push(log);
    }
  }

  const occupiedHours = new Set<number>();
  const usedParallel = new Set<string>();
  const backgroundIntervals: Array<{
    startHourPos: number;
    endHourPos: number;
    state: Exclude<WheelRailState, 'idle'>;
    priority: number;
    bots: CrewBotKey[];
  }> = [];

  if (session?.morningGapStatus === 'pending') {
    const fromMins = session.morningGapFromMs ? tsToDayMinutes(session.morningGapFromMs) : wakeMins;
    const toMins = session.morningGapToMs ? tsToDayMinutes(session.morningGapToMs) : nowMins;
    const gapMs =
      session.morningGapFromMs && session.morningGapToMs
        ? Math.max(60000, session.morningGapToMs - session.morningGapFromMs)
        : Math.max(60000, (toMins - fromMins) * 60000);
    const fromStr = session.morningGapFromMs
      ? format24hTime(session.morningGapFromMs)
      : formatMinutes24h(wakeMins);
    const toStr = session.morningGapToMs
      ? format24hTime(session.morningGapToMs)
      : format24hTime(nowMs);
    occupiedHours.add(Math.floor(fromMins / 60));

    const startHp = Math.max(0, minToHourPos(fromMins));
    const endHp = Math.min(maxHourPos, Math.max(startHp + 0.08, minToHourPos(toMins)));
    backgroundIntervals.push({
      startHourPos: startHp,
      endHourPos: endHp,
      state: 'drift',
      priority: BACKGROUND_PRIORITY.drift,
      bots: ['streak'],
    });

    pushSlot({
      id: 'morning_gap',
      sortMinutes: fromMins,
      endMinutes: toMins,
      timeLabel: fromStr,
      rangeLabel: `${fromStr} - ${toStr}`,
      kind: 'morning_gap',
      actor: 'spongy',
      bots: ['streak'],
      title: isArabic
        ? `فجوة الصباح (${formatDurationCompact(gapMs, true)})`
        : `Morning Gap (${formatDurationCompact(gapMs, false)})`,
      subtitle: isArabic
        ? `أين ذهب الوقت من ${fromStr} إلى ${toStr}؟`
        : `Where did ${fromStr} to ${toStr} go?`,
      tokenVariant: 'gap_pill',
      primaryTokenText: `? ${shortDur(gapMs, isArabic)}`,
      accentKey: 'rose',
    });
  }

  if (session?.mode === 'day_off_planned' || session?.mode === 'day_off_unplanned') {
    pushSlot({
      id: 'day_off',
      sortMinutes: Math.max(wakeMins, Math.min(nowMins, wakeMins + 60)),
      timeLabel: formatMinutes24h(wakeMins),
      rangeLabel: isArabic ? 'يوم راحة محمي' : 'DAY OFF · SHIELDED',
      kind: 'day_off',
      actor: 'streak',
      bots: ['streak'],
      title: isArabic ? 'يوم راحة محمي' : 'Shielded Day Off',
      subtitle: isArabic
        ? 'استمراريتك محمية اليوم. خذ وقتك بهدوء.'
        : 'Your streak is protected today. Rest guilt-free.',
      tokenVariant: 'free_pill',
      primaryTokenText: isArabic ? 'راحة' : 'REST',
      accentKey: 'mint',
    });
  }

  if (
    isToday &&
    !session?.startedAt &&
    session?.morningGapStatus !== 'pending' &&
    session?.mode !== 'day_off_planned' &&
    session?.mode !== 'day_off_unplanned'
  ) {
    occupiedHours.add(Math.floor(wakeMins / 60));
    pushSlot({
      id: 'pre_start',
      sortMinutes: wakeMins,
      timeLabel: formatMinutes24h(wakeMins),
      rangeLabel: isArabic ? 'بداية هادئة' : 'READY · NO RUSH',
      kind: 'pre_start',
      actor: 'spongy',
      bots: ['streak'],
      title: isArabic ? 'في انتظارك لبدء اليوم' : 'Waiting for you',
      subtitle: isArabic
        ? 'ابدأ يومك، سجّل بصوتك، أو خذ يوم راحة.'
        : 'Start your day, speak to Spongy, or take a shielded Day Off.',
      tokenVariant: 'start_pill',
      primaryTokenText: isArabic ? 'ابدأ' : 'START',
      accentKey: 'lavender',
    });
  }

  // Activity logs: timed logs paint background rail; prayers render as standalone emoji action events (gated by showPrayers)
  const loggedPrayerKeys = new Set<string>();
  const loggedPrayerTimesMs: number[] = [];
  for (const log of topLevelLogs) {
    const isFuzzy = Boolean(log.isFuzzyDuration || !log.startTime || !log.endTime || log.endTime <= log.startTime);

    if (isPrayerTitle(log.title)) {
      if (!showPrayers) continue;
      const pKey = getPrayerKeyFromTitle(log.title);
      if (pKey && pKey !== 'general') loggedPrayerKeys.add(pKey);
      const baseTs = log.startTime ?? log._creationTime ?? nowMs;
      loggedPrayerTimesMs.push(baseTs);
      const startM = tsToDayMinutes(baseTs);
      const durMins = Math.max(1, (log.durationMs || 0) / 60000);
      const endM = log.endTime ? tsToDayMinutes(log.endTime) : startM + durMins;
      const adjustedEndM = endM < startM ? endM + 1440 : endM;
      if (!isFuzzy) {
        occupiedHours.add(Math.floor(startM / 60));
      }
      const matchedReceipts = receiptByTargetId.get(log._id) || [];
      const compactTitle =
        log.title.length > 14 ? `${log.title.slice(0, 13).trim()}…` : log.title;
      pushSlot({
        id: `prayer_log_${log._id}`,
        sortMinutes: startM,
        endMinutes: isFuzzy ? undefined : adjustedEndM,
        timeLabel: isFuzzy ? `~${shortDur(log.durationMs || 0, isArabic)}` : formatHourMin(startM),
        rangeLabel: isFuzzy
          ? isArabic ? 'صلاة' : 'Prayer'
          : `${formatHourMin(startM)} - ${formatHourMin(adjustedEndM)}`,
        kind: 'prayer',
        actor: 'user',
        bots: [],
        title: log.title,
        subtitle: isArabic ? 'حدث صلاة' : 'Prayer action event',
        tokenVariant: 'prayer_event',
        emoji: getPrayerEmoji(log.title),
        primaryTokenText: compactTitle,
        secondaryTokenText: isFuzzy ? undefined : formatHourMin(startM),
        accentKey: 'lavender',
        log,
        receiptItems: matchedReceipts.length > 0 ? matchedReceipts : undefined,
        sourceMessageId: matchedReceipts.length > 0 ? latestSpongyMessage?._id : undefined,
        isFresh: matchedReceipts.length > 0,
      });
      continue;
    }

    if (log.parallelLaneGroupId && !isFuzzy) {
      if (usedParallel.has(log.parallelLaneGroupId)) continue;
      usedParallel.add(log.parallelLaneGroupId);
      const group = topLevelLogs.filter((l) => l.parallelLaneGroupId === log.parallelLaneGroupId);
      const anchor = group[0];
      const baseTs = anchor.startTime ?? anchor._creationTime ?? nowMs;
      const startM = tsToDayMinutes(baseTs);
      const maxDur = group.reduce((m, item) => Math.max(m, item.durationMs || 0), 0);
      const endM = startM + Math.max(5, maxDur / 60000);
      for (let hr = Math.floor(startM / 60); hr <= Math.floor(Math.max(startM, endM - 1) / 60); hr++) {
        occupiedHours.add(hr);
      }
      const matchedBots = Array.from(new Set(group.flatMap((item) => inferBotsFromLog(item))));
      const matchedReceipts = group.flatMap((item) => receiptByTargetId.get(item._id) || []);
      const matchedSuggestions = group.flatMap((item) => suggestedByLogId.get(item._id) || []);

      const startHp = Math.max(0, minToHourPos(startM));
      const endHp = Math.min(maxHourPos, Math.max(startHp + 0.04, minToHourPos(endM)));
      backgroundIntervals.push({
        startHourPos: startHp,
        endHourPos: endHp,
        state: 'focus',
        priority: BACKGROUND_PRIORITY.focus,
        bots: matchedBots,
      });

      pushSlot({
        id: `par_${log.parallelLaneGroupId}`,
        sortMinutes: startM,
        endMinutes: endM,
        timeLabel: formatHourMin(startM),
        rangeLabel: `${formatHourMin(startM)} - ${formatHourMin(endM)}`,
        kind: 'parallel',
        actor: actorOfLog(anchor),
        bots: matchedBots,
        title: group.map((g) => g.title).slice(0, 2).join(' + '),
        subtitle: isArabic
          ? `${group.length} مسارات متوازية · +${formatDurationCompact(maxDur, true)}`
          : `${group.length} parallel lanes · +${formatDurationCompact(maxDur, false)} effort`,
        tokenVariant: 'parallel_pair',
        primaryTokenText: `+${shortDur(maxDur, isArabic)}`,
        secondaryTokenText: isArabic ? `${group.length} مسار` : `${group.length} LANES`,
        accentKey: 'lavender',
        log: anchor,
        parallelLogs: group,
        receiptItems: matchedReceipts.length > 0 ? matchedReceipts : undefined,
        suggestedLinks: matchedSuggestions.length > 0 ? matchedSuggestions : undefined,
        sourceMessageId:
          matchedReceipts.length > 0 || matchedSuggestions.length > 0
            ? latestSpongyMessage?._id
            : undefined,
        isFresh: matchedReceipts.length > 0,
      });
      continue;
    }

    const baseTs = log.startTime ?? log._creationTime ?? nowMs;
    const startM = tsToDayMinutes(baseTs);
    const durMins = Math.max(1, (log.durationMs || 0) / 60000);
    const endM = log.endTime ? tsToDayMinutes(log.endTime) : startM + durMins;
    const adjustedEndM = endM < startM ? endM + 1440 : endM;
    if (!isFuzzy) {
      for (let hr = Math.floor(startM / 60); hr <= Math.floor(Math.max(startM, adjustedEndM - 1) / 60); hr++) {
        occupiedHours.add(hr);
      }
    }

    const carveOuts = childrenByEnvelope.get(log._id) || [];
    const matchedReceipts = receiptByTargetId.get(log._id) || [];
    const matchedSuggestions = suggestedByLogId.get(log._id) || [];
    const bots = inferBotsFromLog(log, carveOuts);
    if (matchedSuggestions.some((s) => s.entityKind === 'goal') && !bots.includes('goals')) {
      bots.push('goals');
    }
    if (
      matchedSuggestions.some((s) =>
        ['project', 'category', 'subcategory'].includes(s.entityKind)
      ) &&
      !bots.includes('spaces')
    ) {
      bots.push('spaces');
    }

    const timeLabel = isFuzzy
      ? `~${shortDur(log.durationMs || 0, isArabic)}`
      : formatHourMin(startM);
    const rangeLabel = isFuzzy
      ? isArabic
        ? `مدة مرنة · ${formatDurationCompact(log.durationMs || 0, true)}`
        : `Flexible · ${formatDurationCompact(log.durationMs || 0, false)}`
      : `${formatHourMin(startM)} - ${formatHourMin(adjustedEndM)}`;

    const logRailState: Exclude<WheelRailState, 'idle'> =
      log.bucket === 'planned_focus'
        ? 'focus'
        : log.bucket === 'reactive_work'
        ? 'reactive'
        : log.bucket === 'rest'
        ? 'rest'
        : 'drift';

    // Only timed (non-fuzzy) logs paint the outer chronometer rail
    if (!isFuzzy) {
      const startHp = Math.max(0, minToHourPos(startM));
      const endHp = Math.min(maxHourPos, Math.max(startHp + 0.04, minToHourPos(adjustedEndM)));
      backgroundIntervals.push({
        startHourPos: startHp,
        endHourPos: endHp,
        state: logRailState,
        priority: BACKGROUND_PRIORITY[logRailState],
        bots,
      });
    }

    if (carveOuts.length > 0 && !isFuzzy) {
      const badges: WheelStackBadge[] = [
        { bg: '#DBD4FD', fg: '#23173D', text: shortDur(log.durationMs || 0, isArabic) },
        ...carveOuts.slice(0, 2).map((c) => ({
          ...badgeColorsForBucket(c.bucket),
          text: shortDur(c.durationMs || 0, isArabic),
        })),
      ];
      pushSlot({
        id: `env_${log._id}`,
        sortMinutes: startM,
        endMinutes: adjustedEndM,
        timeLabel,
        rangeLabel,
        kind: 'envelope',
        actor: actorOfLog(log),
        bots,
        title: log.title,
        subtitle: isArabic
          ? `${formatDurationCompact(log.durationMs || 0, true)} صافي · ${carveOuts.length} مقتطع`
          : `${formatDurationCompact(log.durationMs || 0, false)} net · ${carveOuts.length} carved`,
        tokenVariant: 'stack_badges',
        primaryTokenText: shortDur(log.durationMs || 0, isArabic),
        stackBadges: badges,
        accentKey: 'lavender',
        log,
        carveOuts,
        receiptItems: matchedReceipts.length > 0 ? matchedReceipts : undefined,
        suggestedLinks: matchedSuggestions.length > 0 ? matchedSuggestions : undefined,
        sourceMessageId:
          matchedReceipts.length > 0 || matchedSuggestions.length > 0
            ? latestSpongyMessage?._id
            : undefined,
        isFresh: matchedReceipts.length > 0,
      });
      continue;
    }

    const kind: WheelSlotKind =
      log.bucket === 'planned_focus'
        ? 'focus'
        : log.bucket === 'reactive_work'
        ? 'reactive'
        : log.bucket === 'rest'
        ? 'rest'
        : 'drift';

    const compactTitle =
      log.title.length > 14 ? `${log.title.slice(0, 13).trim()}…` : log.title;
    const durShort = shortDur(log.durationMs || 0, isArabic);

    const subParts = [formatDurationCompact(log.durationMs || 0, isArabic)];
    if (log.linkStatus === 'suggested' && log.suggestedEntityName) {
      subParts.push(isArabic ? `ربط مقترح: ${log.suggestedEntityName}` : `Link: ${log.suggestedEntityName}`);
    } else if (log.source === 'voice') {
      subParts.push(isArabic ? 'بالصوت' : 'Voice');
    } else if (log.source === 'timer') {
      subParts.push(isArabic ? 'مؤقت' : 'Timer');
    } else if (kind === 'drift') {
      subParts.push(isArabic ? 'لا خصم على الاستمرارية' : 'Streak safe');
    }

    pushSlot({
      id: `log_${log._id}`,
      sortMinutes: startM,
      endMinutes: adjustedEndM,
      timeLabel,
      rangeLabel,
      kind,
      actor: actorOfLog(log),
      bots,
      title: log.title,
      subtitle: subParts.join(' · '),
      tokenVariant: 'activity_chip',
      primaryTokenText: compactTitle,
      secondaryTokenText: durShort,
      accentKey: isFuzzy ? 'muted' : bucketAccent(log.bucket),
      log,
      receiptItems: matchedReceipts.length > 0 ? matchedReceipts : undefined,
      suggestedLinks: matchedSuggestions.length > 0 ? matchedSuggestions : undefined,
      sourceMessageId:
        matchedReceipts.length > 0 || matchedSuggestions.length > 0
          ? latestSpongyMessage?._id
          : undefined,
      isFresh: matchedReceipts.length > 0,
    });
  }

  // Scheduled prayer times as lightweight emoji action events (only when Prayer Times is enabled in Home Timeline)
  if (showPrayers && Array.isArray(prayerTimes) && prayerTimes.length > 0) {
    for (const prayer of prayerTimes) {
      if (loggedPrayerKeys.has(prayer.key)) continue;
      const pMs = new Date(selY, (selM || 1) - 1, selD || 1, prayer.hour, prayer.minute, 0, 0).getTime();
      if (loggedPrayerTimesMs.some((t) => Math.abs(t - pMs) <= 45 * 60000)) continue;
      const pMins = tsToDayMinutes(pMs);
      const timeStr = formatHourMin(pMins);
      const label = isArabic ? prayer.ar : prayer.en;
      pushSlot({
        id: `prayer_${prayer.key}`,
        sortMinutes: pMins,
        timeLabel: timeStr,
        rangeLabel: `${timeStr} · ${isArabic ? 'وقت صلاة' : 'Prayer time'}`,
        kind: 'prayer',
        actor: 'user',
        bots: [],
        title: label,
        subtitle: isArabic ? 'حدث صلاة اختياري' : 'Optional prayer event',
        tokenVariant: 'prayer_event',
        emoji: getPrayerEmoji(prayer.key),
        primaryTokenText: label,
        secondaryTokenText: timeStr,
        accentKey: 'lavender',
      });
    }
  }

  // Allocate up to 2 concentric rail lanes across all active/paused/planned task groups
  interface TaskLaneSpan {
    taskId: string;
    startHourPos: number;
    endHourPos: number;
    lane: number;
    laneCount: number;
  }
  const taskSpans: TaskLaneSpan[] = [];
  const laneByTaskKey = new Map<string, { lane: number; laneCount: number }>();

  for (const { todo, model } of taskModels) {
    for (const group of model.groups) {
      const startHp = Math.max(0, tsToHourPos(group.startMs));
      const endHp = Math.min(maxHourPos, Math.max(startHp + 0.03, tsToHourPos(group.endMs)));
      if (endHp <= startHp + 0.002) continue;
      taskSpans.push({
        taskId: String(todo._id),
        startHourPos: startHp,
        endHourPos: endHp,
        lane: 0,
        laneCount: 1,
      });
    }
  }

  // Greedy 2-lane interval allocator for overlapping task spans
  taskSpans.sort((a, b) => a.startHourPos - b.startHourPos || b.endHourPos - a.endHourPos);
  const clusters: TaskLaneSpan[][] = [];
  let currentCluster: TaskLaneSpan[] = [];
  let clusterEnd = -1;
  for (const span of taskSpans) {
    if (currentCluster.length > 0 && span.startHourPos >= clusterEnd - 1e-4) {
      clusters.push(currentCluster);
      currentCluster = [];
      clusterEnd = -1;
    }
    currentCluster.push(span);
    clusterEnd = currentCluster.length === 1 ? span.endHourPos : Math.max(clusterEnd, span.endHourPos);
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  for (const cluster of clusters) {
    const laneEnds: number[] = [];
    for (const span of cluster) {
      let lane = laneEnds.findIndex((e) => span.startHourPos >= e - 1e-4);
      if (lane === -1) {
        if (laneEnds.length < 2) {
          lane = laneEnds.length;
          laneEnds.push(span.endHourPos);
        } else {
          // Cap concentric wheel rails cleanly at 2 parallel lanes
          lane = laneEnds[0] <= laneEnds[1] ? 0 : 1;
          laneEnds[lane] = Math.max(laneEnds[lane], span.endHourPos);
        }
      } else {
        laneEnds[lane] = span.endHourPos;
      }
      span.lane = lane;
    }
    const laneCount = Math.min(2, Math.max(1, laneEnds.length));
    for (const span of cluster) {
      span.laneCount = laneCount;
      const existing = laneByTaskKey.get(span.taskId);
      if (!existing || laneCount > existing.laneCount) {
        laneByTaskKey.set(span.taskId, { lane: span.lane, laneCount });
      }
    }
  }

  // Emit crisp task rail segments (solid green work, gray pause gap, hollow green planned remaining)
  const taskRailSegments: WheelRailSegment[] = [];
  let activeCount = 0;
  for (const { todo } of taskModels) {
    if (todo.status === 'in_progress' || todo.status === 'paused') activeCount++;
  }

  for (const { todo, model } of taskModels) {
    const tid = String(todo._id);
    const taskStatus = model.status;
    const isRunning = taskStatus === 'in_progress';
    const isPaused = taskStatus === 'paused';
    const bots = inferBotsFromTodo(todo);
    const laneInfo = laneByTaskKey.get(tid) ?? { lane: 0, laneCount: 1 };

    let segIdx = 0;
    for (const group of model.groups) {
      const validSlices = group.slices
        .map((slice) => ({
          slice,
          startHp: Math.max(0, tsToHourPos(slice.startMs)),
          endHp: Math.min(maxHourPos, tsToHourPos(slice.endMs)),
        }))
        .filter((x) => x.endHp > x.startHp + 0.002);

      validSlices.forEach(({ slice, startHp, endHp }, vIdx) => {
        let state: Exclude<WheelRailState, 'idle'>;
        if (slice.kind === 'work') {
          state = isRunning || isPaused ? 'focus_live' : 'focus';
        } else if (slice.kind === 'pause') {
          state = 'focus_paused';
        } else {
          state = 'focus_planned';
        }
        taskRailSegments.push({
          id: `task_${tid}_${group.partIndex}_${segIdx++}_${state}`,
          startHourPos: startHp,
          endHourPos: endHp,
          state,
          bots,
          lane: laneInfo.lane,
          laneCount: laneInfo.laneCount,
          taskId: tid,
          roundStart: vIdx === 0,
          roundEnd: vIdx === validSlices.length - 1,
        });
      });
    }

    // Build visible slot card for each active, paused, or scheduled countdown task
    const slotMinutes = isRunning || isPaused
      ? nowMins
      : tsToDayMinutes(model.anchorStartMs);
    const expectedEndLabel =
      model.isCountdown && model.expectedEndMs > 0
        ? format24hTime(model.expectedEndMs)
        : undefined;
    const pausedDurationLabel =
      isPaused && typeof todo.timerPausedAt === 'number'
        ? formatDurationCompact(Math.max(0, nowMs - todo.timerPausedAt), isArabic)
        : undefined;

    const readout = isRunning || isPaused
      ? getLiveOrPausedReadout(todo, nowMs)
      : todo.timerDuration
      ? shortDur(todo.timerDuration, isArabic)
      : undefined;

    const matchedReceipts = receiptByTargetId.get(tid) || [];
    const timeLabel = formatHourMin(slotMinutes);
    const rangeLabel = isRunning
      ? isArabic
        ? `مباشر · ${timeLabel}${expectedEndLabel ? ` → ${expectedEndLabel}` : ''}`
        : `LIVE · ${timeLabel}${expectedEndLabel ? ` → ${expectedEndLabel}` : ''}`
      : isPaused
      ? isArabic
        ? `متوقف · ${timeLabel}${expectedEndLabel ? ` → ${expectedEndLabel}` : ''}`
        : `PAUSED · ${timeLabel}${expectedEndLabel ? ` → ${expectedEndLabel}` : ''}`
      : isArabic
      ? `مخطط · ${timeLabel}${expectedEndLabel ? ` → ${expectedEndLabel}` : ''}`
      : `PLANNED · ${timeLabel}${expectedEndLabel ? ` → ${expectedEndLabel}` : ''}`;

    const subtitle = isRunning
      ? model.isCountdown && expectedEndLabel
        ? isArabic
          ? `ينتهي ${expectedEndLabel}`
          : `Ends ${expectedEndLabel}`
        : isArabic
        ? 'جلسة تركيز نشطة الآن'
        : 'Live focus session'
      : isPaused
      ? isArabic
        ? `متوقف مؤقتاً${expectedEndLabel ? ` · النهاية المتوقعة ${expectedEndLabel}` : ''}`
        : `Paused${expectedEndLabel ? ` · Est. ${expectedEndLabel}` : ''}`
      : todo.timerDuration
      ? `${formatDurationCompact(todo.timerDuration, isArabic)}${expectedEndLabel ? ` · ${expectedEndLabel}` : ''}`
      : isArabic
      ? 'مهمة مجدولة'
      : 'Scheduled task';

    if (isRunning || isPaused) {
      occupiedHours.add(nowHour);
    } else {
      occupiedHours.add(Math.floor(slotMinutes / 60));
    }

    pushSlot({
      id: `todo_${tid}`,
      sortMinutes: slotMinutes,
      endMinutes: model.isCountdown ? tsToDayMinutes(model.expectedEndMs) : undefined,
      timeLabel,
      rangeLabel,
      expectedEndLabel,
      pausedDurationLabel,
      taskSymbol: resolveTaskSymbol(todo),
      taskTimelineModel: model,
      kind: isRunning || isPaused ? 'live' : 'planned',
      actor: todo.goalId ? 'goals' : todo.projectId ? 'spaces' : isRunning ? 'streak' : 'user',
      bots,
      title: todo.text,
      subtitle,
      tokenVariant: isRunning || isPaused ? 'live_timer' : 'planned_pill',
      primaryTokenText: todo.text,
      secondaryTokenText: readout,
      accentKey: isPaused ? 'muted' : isRunning ? 'lime' : 'lime',
      taskStatus,
      taskDurationMs: todo.timerDuration,
      runningTodo: isRunning ? todo : undefined,
      todo,
      receiptItems: matchedReceipts.length > 0 ? matchedReceipts : undefined,
      sourceMessageId: matchedReceipts.length > 0 ? latestSpongyMessage?._id : undefined,
      isNow: isRunning || isPaused,
      isFresh: matchedReceipts.length > 0,
    });
  }

  // If today has NO active/paused task cards, keep a crisp NOW anchor slot
  if (isToday && activeCount === 0) {
    const nowTime = formatHourMin(nowMins);
    const hasOvertime = Boolean(autoCompletedTodo);
    occupiedHours.add(nowHour);
    pushSlot({
      id: 'now',
      sortMinutes: nowMins,
      timeLabel: nowTime,
      rangeLabel: isArabic ? `الوقت الحالي · ${nowTime}` : `NOW · ${nowTime}`,
      kind: 'live',
      actor: 'spongy',
      bots: [],
      title: hasOvertime
        ? autoCompletedTodo.text
        : isArabic
        ? 'الآن · لحظتك الحالية'
        : 'Now · Live Moment',
      subtitle: hasOvertime
        ? isArabic
          ? 'انتهى المؤقت — لازلت تعمل عليه؟'
          : 'Timer hit 00:00 — still working?'
        : isArabic
        ? 'سجّل ما تفعله الآن أو ابدأ جلسة تركيز'
        : 'Log what you are doing or start a focus block',
      tokenVariant: 'live_timer',
      primaryTokenText: hasOvertime ? (isArabic ? '+ وقت' : '+ OVER') : isArabic ? 'الآن' : 'NOW',
      accentKey: hasOvertime ? 'cream' : 'accent',
      todo: autoCompletedTodo || undefined,
      isNow: true,
    });
  }

  // Past unlogged time: paint a continuous minute-accurate subtle amber rail
  // from accountability start right up to NOW (clipped around every logged block
  // and task work/pause slice), while keeping hourly `?` tap markers on empty hours.
  const accountabilityStartHour = Math.max(0, Math.floor(effectiveWakeMins / 60));
  if (isToday && nowHourPos !== null) {
    const accStartHp = Math.max(0, accountabilityStartHour - startHour);
    if (nowHourPos > accStartHp + 0.02) {
      // Subtract task work/pause ranges so unlogged amber never bleeds behind task pills
      const taskCovered: Array<[number, number]> = taskRailSegments
        .filter((s) => s.state === 'focus_live' || s.state === 'focus' || s.state === 'focus_paused')
        .map((s) => [s.startHourPos, s.endHourPos] as [number, number])
        .sort((a, b) => a[0] - b[0]);

      let cursor = accStartHp;
      for (const [ts, te] of taskCovered) {
        if (te <= cursor) continue;
        if (ts >= nowHourPos) break;
        const segEnd = Math.min(ts, nowHourPos);
        if (segEnd - cursor > 0.02) {
          backgroundIntervals.push({
            startHourPos: cursor,
            endHourPos: segEnd,
            state: 'unlogged',
            priority: BACKGROUND_PRIORITY.unlogged,
            bots: [],
          });
        }
        cursor = Math.max(cursor, Math.min(te, nowHourPos));
      }
      if (nowHourPos - cursor > 0.02) {
        backgroundIntervals.push({
          startHourPos: cursor,
          endHourPos: nowHourPos,
          state: 'unlogged',
          priority: BACKGROUND_PRIORITY.unlogged,
          bots: [],
        });
      }
    }
  }
  for (const seg of taskRailSegments) {
    if (
      seg.state === 'focus_live' ||
      seg.state === 'focus' ||
      seg.state === 'focus_paused'
    ) {
      const segStartHr = Math.floor(startHour + seg.startHourPos);
      const segEndHr = Math.floor(startHour + Math.max(seg.startHourPos, seg.endHourPos - 0.01));
      for (let hr = segStartHr; hr <= segEndHr; hr++) {
        occupiedHours.add(hr);
      }
    }
  }
  for (let hr = startHour; hr <= endHour; hr++) {
    if (occupiedHours.has(hr)) continue;
    const isPastUnaccounted = isToday && hr < nowHour && hr >= accountabilityStartHour;
    if (isPastUnaccounted) {
      const m = hr * 60;
      const lbl = formatHourMin(m);
      const endLbl = formatHourMin(m + 60);
      pushSlot({
        id: `unlogged_${hr}`,
        sortMinutes: m,
        endMinutes: m + 60,
        timeLabel: lbl,
        rangeLabel: `${lbl} - ${endLbl}`,
        kind: 'unlogged',
        actor: 'spongy',
        bots: [],
        title: isArabic ? `ساعة غير مسجلة (${lbl})` : `Unlogged Hour (${lbl})`,
        subtitle: isArabic
          ? `ماذا فعلت من ${lbl} إلى ${endLbl}؟ سجّلها ليسمع في البار.`
          : `What happened from ${lbl} to ${endLbl}? Tap to log & update your rail.`,
        tokenVariant: 'unlogged_pill',
        primaryTokenText: '?',
        accentKey: 'muted',
      });
    }
  }

  // Sort slots chronologically and assign true hourPos + collision-relaxed displayHourPos
  const finalSlots: WheelChronSlot[] = rawSlots
    .sort((a, b) => {
      if (a.sortMinutes !== b.sortMinutes) return a.sortMinutes - b.sortMinutes;
      const rank = (s: typeof a) =>
        s.taskStatus === 'in_progress' ? 0 : s.taskStatus === 'paused' ? 1 : 2;
      return rank(a) - rank(b);
    })
    .map((s) => {
      const hp = Math.max(0, Math.min(maxHourPos, minToHourPos(s.sortMinutes)));
      return {
        ...s,
        hourPos: hp,
        displayHourPos: hp,
        railState: railStateForSlot(s),
      };
    });

  // Gentle vertical relaxation for floating cards only — ticks & rail stay 100% true-time
  let prevCardDisplayPos = -Infinity;
  for (const slot of finalSlots) {
    if (!isCardVariant(slot.tokenVariant)) continue;
    if (slot.displayHourPos - prevCardDisplayPos < MIN_CARD_HOUR_GAP) {
      slot.displayHourPos = Math.min(maxHourPos + 0.5, prevCardDisplayPos + MIN_CARD_HOUR_GAP);
    }
    prevCardDisplayPos = slot.displayHourPos;
  }

  // Merge non-overlapping background rail segments cleanly (single lane)
  const mergedBg: WheelRailSegment[] = [];
  if (backgroundIntervals.length > 0) {
    const coords: number[] = [];
    for (const r of backgroundIntervals) {
      coords.push(r.startHourPos, r.endHourPos);
    }
    coords.sort((a, b) => a - b);
    const unique: number[] = [];
    for (const c of coords) {
      if (unique.length === 0 || c - unique[unique.length - 1] > 1e-4) unique.push(c);
    }
    let lastBotsKey = '';
    for (let i = 0; i < unique.length - 1; i++) {
      const a = unique[i];
      const b = unique[i + 1];
      if (b - a <= 1e-4) continue;
      const mid = (a + b) / 2;
      let best: (typeof backgroundIntervals)[number] | null = null;
      for (const r of backgroundIntervals) {
        if (r.startHourPos <= mid && r.endHourPos >= mid) {
          if (!best || r.priority > best.priority) best = r;
        }
      }
      if (!best) continue;
      const botsKey = best.bots.slice().sort().join(',');
      const prev = mergedBg[mergedBg.length - 1];
      if (
        prev &&
        prev.state === best.state &&
        lastBotsKey === botsKey &&
        Math.abs(prev.endHourPos - a) <= 1e-4
      ) {
        prev.endHourPos = b;
      } else {
        mergedBg.push({
          id: `bg_${mergedBg.length}_${best.state}`,
          startHourPos: a,
          endHourPos: b,
          state: best.state,
          bots: best.bots,
          lane: 0,
          laneCount: 1,
          roundStart: true,
          roundEnd: true,
        });
        lastBotsKey = botsKey;
      }
    }
  }

  const railSegments: WheelRailSegment[] = [...mergedBg, ...taskRailSegments];

  // Collect AI & app action markers for the day and attach to closest slot
  const dayMarkers: WheelActionMarker[] = [];
  const seenMarkerIds = new Set<string>();
  const seenTodoTargets = new Set<string>();

  for (const msg of messages || []) {
    if (!msg.receiptItems || msg.receiptItems.length === 0) continue;
    for (const item of msg.receiptItems) {
      const marker = mapReceiptToActionMarker(item, msg, isArabic);
      if (!marker || seenMarkerIds.has(marker.id)) continue;
      seenMarkerIds.add(marker.id);
      if (item.targetId) seenTodoTargets.add(item.targetId);
      dayMarkers.push(marker);
    }
  }

  for (const todo of dayTasks || []) {
    const tid = String(todo._id);
    if (seenTodoTargets.has(tid)) continue;
    const createdTs = typeof todo._creationTime === 'number' ? todo._creationTime : undefined;
    if (!createdTs) continue;
    const cd = new Date(createdTs);
    const createdDayKey = `${cd.getFullYear()}-${String(cd.getMonth() + 1).padStart(2, '0')}-${String(cd.getDate()).padStart(2, '0')}`;
    if (createdDayKey !== selectedDayKey) continue;
    const markerId = `todo_act_${tid}`;
    if (seenMarkerIds.has(markerId)) continue;
    seenMarkerIds.add(markerId);
    dayMarkers.push({
      id: markerId,
      kind: todo.goalId ? 'goal' : todo.projectId ? 'space' : 'task',
      icon: todo.status === 'done' ? 'checkmark-done' : 'checkmark-circle',
      accentKey: todo.goalId ? 'rose' : todo.projectId ? 'lavender' : 'lime',
      label: isArabic ? 'مهمة' : 'Task',
      summary: todo.text,
      timeMs: createdTs,
    });
  }

  if (finalSlots.length > 0 && dayMarkers.length > 0) {
    for (const marker of dayMarkers) {
      const m = tsToDayMinutes(marker.timeMs);
      let bestIdx = 0;
      let bestDiff = Infinity;
      for (let i = 0; i < finalSlots.length; i++) {
        const diff = Math.abs(finalSlots[i].sortMinutes - m);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      const targetSlot = finalSlots[bestIdx];
      if (!targetSlot.actionMarkers) {
        targetSlot.actionMarkers = [];
      }
      targetSlot.actionMarkers.push(marker);
    }
  }

  let defaultIndex = finalSlots.findIndex((s) => s.isNow);
  if (defaultIndex < 0) {
    const lastLogIdx = finalSlots.reduce((best, s, i) => (s.log ? i : best), -1);
    defaultIndex = lastLogIdx >= 0 ? lastLogIdx : 0;
  }
  const defaultHourPos =
    nowHourPos !== null
      ? nowHourPos
      : finalSlots[defaultIndex]?.hourPos ?? 0;

  return {
    slots: finalSlots,
    railSegments,
    defaultIndex,
    startHour,
    endHour,
    nowHourPos,
    defaultHourPos,
  };
}

export function findSlotIndexForReceipt(
  slots: WheelChronSlot[],
  message: SpongyMessage | null
): number {
  if (!message) return -1;
  const freshIdx = slots.findIndex((s) => s.isFresh);
  if (freshIdx >= 0) return freshIdx;
  const items = message.receiptItems || [];
  for (const item of items) {
    if (item.targetId) {
      const byId = slots.findIndex(
        (s) => s.log?._id === item.targetId || s.todo?._id === item.targetId
      );
      if (byId >= 0) return byId;
    }
    if (typeof item.targetTimeMs === 'number') {
      const targetMins = minutesOfDay(item.targetTimeMs);
      let bestIdx = -1;
      let bestDiff = Infinity;
      slots.forEach((s, idx) => {
        const diff = Math.abs(s.sortMinutes - targetMins);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = idx;
        }
      });
      if (bestIdx >= 0) return bestIdx;
    }
  }
  return -1;
}
