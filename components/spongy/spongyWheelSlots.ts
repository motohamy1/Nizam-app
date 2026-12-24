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
  | 'planned_pill'
  | 'live_timer'
  | 'stack_badges'
  | 'parallel_pair'
  | 'emblem'
  | 'micro_note';

export type WheelRailState =
  | 'focus_live'
  | 'focus_live_preview'
  | 'focus'
  | 'reactive'
  | 'drift'
  | 'rest'
  | 'unlogged'
  | 'idle';

export interface WheelRailSegment {
  id: string;
  startSlotPos: number;
  endSlotPos: number;
  state: Exclude<WheelRailState, 'idle'>;
  bots: CrewBotKey[];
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
  timeLabel: string;
  rangeLabel: string;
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
  isArabic: boolean;
}

function minutesOfDay(ts: number): number {
  const d = new Date(ts);
  return d.getHours() * 60 + d.getMinutes();
}

function formatHourMin(totalMins: number): string {
  const wrapped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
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

function railStateForSlot(slot: Pick<WheelChronSlot, 'kind' | 'runningTodo'>): WheelRailState {
  switch (slot.kind) {
    case 'live':
      return slot.runningTodo ? 'focus_live' : 'idle';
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

const RAIL_STATE_PRIORITY: Record<Exclude<WheelRailState, 'idle'>, number> = {
  unlogged: 1,
  rest: 2,
  drift: 3,
  reactive: 4,
  focus: 5,
  focus_live_preview: 6,
  focus_live: 7,
};

function minuteToSlotPos(
  minute: number,
  slots: WheelChronSlot[],
  anchorIndex?: number
): number {
  const n = slots.length;
  if (n === 0) return 0;
  if (
    anchorIndex !== undefined &&
    anchorIndex >= 0 &&
    anchorIndex < n &&
    slots[anchorIndex].sortMinutes === minute
  ) {
    return anchorIndex;
  }
  if (n === 1) {
    return Math.max(-0.5, Math.min(1, (minute - slots[0].sortMinutes) / 60));
  }
  if (minute <= slots[0].sortMinutes) {
    return Math.max(-0.5, (minute - slots[0].sortMinutes) / 60);
  }
  if (minute >= slots[n - 1].sortMinutes) {
    return Math.min(n, n - 1 + (minute - slots[n - 1].sortMinutes) / 60);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = slots[i].sortMinutes;
    const b = slots[i + 1].sortMinutes;
    if (minute >= a && minute < b) {
      const span = b - a;
      if (span <= 0) return i;
      return i + (minute - a) / span;
    }
  }
  return n - 1;
}

function buildRailSegments(
  finalSlots: WheelChronSlot[],
  isToday: boolean,
  wakeMins: number,
  nowMins: number,
  runningTodo: any | null
): WheelRailSegment[] {
  const rawIntervals: {
    startSlotPos: number;
    endSlotPos: number;
    state: Exclude<WheelRailState, 'idle'>;
    priority: number;
    bots: CrewBotKey[];
  }[] = [];

  for (let idx = 0; idx < finalSlots.length; idx++) {
    const slot = finalSlots[idx];
    if (slot.railState === 'idle' || slot.kind === 'live') continue;
    const startMin = slot.sortMinutes;
    const rawEnd = slot.endMinutes ?? slot.sortMinutes + 60;
    const endMin = rawEnd < startMin ? rawEnd + 1440 : rawEnd;
    const startSlotPos = minuteToSlotPos(startMin, finalSlots, idx);
    let endSlotPos = minuteToSlotPos(endMin, finalSlots);
    if (slot.railState !== 'unlogged') {
      endSlotPos = Math.max(endSlotPos, startSlotPos + 0.08);
    }
    if (endSlotPos > startSlotPos + 0.001) {
      rawIntervals.push({
        startSlotPos,
        endSlotPos,
        state: slot.railState,
        priority: RAIL_STATE_PRIORITY[slot.railState],
        bots: slot.bots,
      });
    }
  }

  if (isToday && runningTodo && typeof runningTodo.timerStartTime === 'number') {
    let liveStartMin = minutesOfDay(runningTodo.timerStartTime);
    if (liveStartMin < wakeMins - 180) liveStartMin += 1440;
    if (liveStartMin > nowMins) liveStartMin = nowMins;

    const nowSlotIdx = finalSlots.findIndex((s) => s.isNow);
    const hasExplicitDur =
      typeof runningTodo.timerDuration === 'number' && runningTodo.timerDuration > 0;
    const plannedDurationMins = hasExplicitDur
      ? Math.max(5, Math.round(runningTodo.timerDuration / 60000))
      : 30;
    const livePreviewEndMin = Math.max(nowMins, liveStartMin + plannedDurationMins);
    const liveBots: CrewBotKey[] =
      nowSlotIdx >= 0 ? finalSlots[nowSlotIdx].bots : ['streak'];

    const anchorIdx = nowSlotIdx >= 0 ? nowSlotIdx : undefined;
    const startPos = minuteToSlotPos(liveStartMin, finalSlots, anchorIdx);
    const previewEndPos = Math.max(
      startPos + 0.25,
      minuteToSlotPos(livePreviewEndMin, finalSlots)
    );
    rawIntervals.push({
      startSlotPos: startPos,
      endSlotPos: previewEndPos,
      state: 'focus_live_preview',
      priority: RAIL_STATE_PRIORITY.focus_live_preview,
      bots: liveBots,
    });

    if (nowMins > liveStartMin) {
      const nowPos = minuteToSlotPos(nowMins, finalSlots, anchorIdx);
      if (nowPos > startPos + 0.001) {
        rawIntervals.push({
          startSlotPos: startPos,
          endSlotPos: nowPos,
          state: 'focus_live',
          priority: RAIL_STATE_PRIORITY.focus_live,
          bots: liveBots,
        });
      }
    }
  }

  if (rawIntervals.length === 0) return [];

  const coords: number[] = [];
  for (const r of rawIntervals) {
    coords.push(r.startSlotPos, r.endSlotPos);
  }
  coords.sort((a, b) => a - b);

  const uniqueCoords: number[] = [];
  for (const c of coords) {
    if (uniqueCoords.length === 0 || c - uniqueCoords[uniqueCoords.length - 1] > 1e-4) {
      uniqueCoords.push(c);
    }
  }

  const merged: WheelRailSegment[] = [];
  let lastBotsKey = '';

  for (let i = 0; i < uniqueCoords.length - 1; i++) {
    const a = uniqueCoords[i];
    const b = uniqueCoords[i + 1];
    if (b - a <= 1e-4) continue;
    const mid = (a + b) / 2;

    let best: (typeof rawIntervals)[number] | null = null;
    for (const r of rawIntervals) {
      if (r.startSlotPos <= mid && r.endSlotPos >= mid) {
        if (!best || r.priority > best.priority) {
          best = r;
        }
      }
    }
    if (!best) continue;

    const botsKey = best.bots.slice().sort().join(',');
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.state === best.state &&
      lastBotsKey === botsKey &&
      Math.abs(prev.endSlotPos - a) <= 1e-4
    ) {
      prev.endSlotPos = b;
    } else {
      merged.push({
        id: `rail_${merged.length}_${best.state}`,
        startSlotPos: a,
        endSlotPos: b,
        state: best.state,
        bots: best.bots,
      });
      lastBotsKey = botsKey;
    }
  }

  return merged;
}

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

export function buildWheelChronSlots(input: BuildWheelSlotsInput): {
  slots: WheelChronSlot[];
  railSegments: WheelRailSegment[];
  defaultIndex: number;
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
    focusedActiveTodo,
    activeTaskPosition,
    autoCompletedTodo,
    catchUpSummary,
    latestSpongyMessage,
    isArabic,
  } = input;

  const isToday = selectedDayKey === todayDayKey;
  const wakeMins = typeof session?.wakeBaselineMins === 'number' ? session.wakeBaselineMins : 8 * 60;
  const rawSleepMins =
    typeof session?.sleepCutoffMins === 'number' ? session.sleepCutoffMins : 23 * 60;
  const sleepMins = rawSleepMins <= wakeMins ? rawSleepMins + 1440 : rawSleepMins;
  const nowMinsRaw = minutesOfDay(nowMs);
  const nowMins = nowMinsRaw < wakeMins - 180 ? nowMinsRaw + 1440 : nowMinsRaw;
  const nowHour = Math.floor(nowMins / 60);

  let startedMins = wakeMins;
  if (typeof session?.startedAt === 'number') {
    let sm = minutesOfDay(session.startedAt);
    if (sm < wakeMins - 180) sm += 1440;
    startedMins = sm;
  }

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

  const rawSlots: Array<Omit<WheelChronSlot, 'railState'>> = [];
  const slots = {
    push: (s: Omit<WheelChronSlot, 'railState'>) => rawSlots.push(s),
  };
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

  if (session?.morningGapStatus === 'pending') {
    const fromMins = session.morningGapFromMs ? minutesOfDay(session.morningGapFromMs) : wakeMins;
    const toMins = session.morningGapToMs ? minutesOfDay(session.morningGapToMs) : nowMins;
    const gapHrs =
      session.morningGapFromMs && session.morningGapToMs
        ? Math.max(1, Math.round((session.morningGapToMs - session.morningGapFromMs) / 3600000))
        : 1;
    const gapMs =
      session.morningGapFromMs && session.morningGapToMs
        ? Math.max(60000, session.morningGapToMs - session.morningGapFromMs)
        : gapHrs * 3600000;
    const fromStr = session.morningGapFromMs
      ? format24hTime(session.morningGapFromMs)
      : formatMinutes24h(wakeMins);
    const toStr = session.morningGapToMs
      ? format24hTime(session.morningGapToMs)
      : format24hTime(nowMs);
    occupiedHours.add(Math.floor(fromMins / 60));

    slots.push({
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
    slots.push({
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

  if (isToday && !session?.startedAt && session?.morningGapStatus !== 'pending' && session?.mode !== 'day_off_planned' && session?.mode !== 'day_off_unplanned') {
    occupiedHours.add(Math.floor(wakeMins / 60));
    slots.push({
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

  for (const log of topLevelLogs) {
    if (log.parallelLaneGroupId) {
      if (usedParallel.has(log.parallelLaneGroupId)) continue;
      usedParallel.add(log.parallelLaneGroupId);
      const group = topLevelLogs.filter((l) => l.parallelLaneGroupId === log.parallelLaneGroupId);
      const anchor = group[0];
      const baseTs = anchor.startTime ?? anchor._creationTime ?? nowMs;
      let startM = minutesOfDay(baseTs);
      if (startM < wakeMins - 180) startM += 1440;
      const maxDur = group.reduce((m, item) => Math.max(m, item.durationMs || 0), 0);
      const endM = startM + Math.max(15, Math.round(maxDur / 60000));
      occupiedHours.add(Math.floor(startM / 60));
      const matchedBots = Array.from(
        new Set(group.flatMap((item) => inferBotsFromLog(item)))
      );
      const matchedReceipts = group.flatMap((item) => receiptByTargetId.get(item._id) || []);
      const matchedSuggestions = group.flatMap((item) => suggestedByLogId.get(item._id) || []);

      slots.push({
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
    let startM = minutesOfDay(baseTs);
    if (log.startTime && startM < wakeMins - 180) startM += 1440;
    const durMins = Math.max(15, Math.round((log.durationMs || 0) / 60000));
    const endM = log.endTime ? minutesOfDay(log.endTime) : startM + durMins;
    const adjustedEndM = endM < startM ? endM + 1440 : endM;
    occupiedHours.add(Math.floor(startM / 60));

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

    const timeLabel = log.isFuzzyDuration
      ? `~${shortDur(log.durationMs || 0, isArabic)}`
      : formatHourMin(startM);
    const rangeLabel = log.isFuzzyDuration
      ? isArabic
        ? `مدة مرنة · ${formatDurationCompact(log.durationMs || 0, true)}`
        : `Flexible · ${formatDurationCompact(log.durationMs || 0, false)}`
      : `${formatHourMin(startM)} - ${formatHourMin(adjustedEndM)}`;

    if (carveOuts.length > 0) {
      const badges: WheelStackBadge[] = [
        { bg: '#DBD4FD', fg: '#23173D', text: shortDur(log.durationMs || 0, isArabic) },
        ...carveOuts.slice(0, 2).map((c) => ({
          ...badgeColorsForBucket(c.bucket),
          text: shortDur(c.durationMs || 0, isArabic),
        })),
      ];
      slots.push({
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

    slots.push({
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
      accentKey: bucketAccent(log.bucket),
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

  // Scheduled unfinished tasks with explicit clock times (timeless/midnight tasks live in Today's tasks badge)
  const pinnedActiveId = focusedActiveTodo?._id ?? runningTodo?._id ?? null;
  for (const todo of dayTasks || []) {
    if (todo.status === 'done') continue;
    if (pinnedActiveId && todo._id === pinnedActiveId) continue;
    if (!isExplicitClockTime(todo.dueDate)) continue;
    let m = minutesOfDay(todo.dueDate);
    if (m < wakeMins - 180) m += 1440;
    occupiedHours.add(Math.floor(m / 60));
    const bots: CrewBotKey[] = [];
    if (todo.goalId) bots.push('goals');
    if (todo.projectId) bots.push('spaces');
    const taskStatus = todo.status || 'not_started';
    const isPaused = taskStatus === 'paused';
    const isRunning = taskStatus === 'in_progress';
    const readout = isPaused
      ? getLiveOrPausedReadout(todo, nowMs)
      : todo.timerDuration
      ? shortDur(todo.timerDuration, isArabic)
      : undefined;
    const matchedReceipts = receiptByTargetId.get(String(todo._id)) || [];

    slots.push({
      id: `todo_${todo._id}`,
      sortMinutes: m,
      timeLabel: formatHourMin(m),
      rangeLabel: isArabic
        ? `${isPaused ? 'متوقف' : 'مهمة'} · ${formatHourMin(m)}`
        : `${isPaused ? 'Paused' : 'Task'} · ${formatHourMin(m)}`,
      kind: 'planned',
      actor: todo.goalId ? 'goals' : todo.projectId ? 'spaces' : 'user',
      bots,
      title: todo.text,
      subtitle: isPaused
        ? isArabic
          ? `متوقف مؤقتاً${readout ? ` · ${readout}` : ''}`
          : `Paused${readout ? ` · ${readout}` : ''}`
        : todo.timerDuration
        ? formatDurationCompact(todo.timerDuration, isArabic)
        : isArabic
        ? 'مهمة مجدولة في هذه الساعة'
        : 'Scheduled for this hour',
      tokenVariant: 'planned_pill',
      primaryTokenText: todo.text,
      secondaryTokenText: readout,
      accentKey: isPaused ? 'cream' : isRunning ? 'lime' : todo.goalId ? 'rose' : 'lavender',
      taskStatus,
      taskDurationMs: todo.timerDuration,
      todo,
      receiptItems: matchedReceipts.length > 0 ? matchedReceipts : undefined,
      sourceMessageId: matchedReceipts.length > 0 ? latestSpongyMessage?._id : undefined,
      isFresh: matchedReceipts.length > 0,
    });
  }

  // Living NOW slot (only for today — always anchored to real current time)
  if (isToday) {
    const nowTime = formatHourMin(nowMins);
    const primaryActive = focusedActiveTodo || runningTodo || null;
    const isActiveRunning = Boolean(primaryActive && primaryActive.status === 'in_progress');
    const isActivePaused = Boolean(primaryActive && primaryActive.status === 'paused');
    const hasOvertime = Boolean(autoCompletedTodo);
    occupiedHours.add(nowHour);

    let title = isArabic ? 'الآن · لحظتك الحالية' : 'Now · Live Moment';
    let subtitle = isArabic
      ? 'سجّل ما تفعله الآن أو ابدأ جلسة تركيز'
      : 'Log what you are doing or start a focus block';
    let rangeLabel = isArabic ? `الوقت الحالي · ${nowTime}` : `NOW · ${nowTime}`;
    let tokenText = isArabic ? 'الآن' : 'NOW';
    let secondaryTokenText: string | undefined;
    let accentKey: WheelChronSlot['accentKey'] = 'accent';

    if (isActiveRunning && primaryActive) {
      const liveReadout = getLiveOrPausedReadout(primaryActive, nowMs);
      const elapsedMs =
        typeof primaryActive.timerStartTime === 'number'
          ? Math.max(0, nowMs - primaryActive.timerStartTime)
          : 0;
      title = primaryActive.text;
      subtitle =
        typeof primaryActive.timerStartTime === 'number'
          ? isArabic
            ? `مؤقت تركيز نشط · ${formatDurationCompact(elapsedMs, true)}`
            : `Live focus session · ${formatDurationCompact(elapsedMs, false)}`
          : isArabic
          ? 'مهمة قيد التنفيذ الآن'
          : 'Active task in progress';
      rangeLabel = isArabic ? `مباشر · ${nowTime}` : `LIVE · ${nowTime}`;
      tokenText = primaryActive.text;
      secondaryTokenText = liveReadout;
      accentKey = 'lime';
    } else if (isActivePaused && primaryActive) {
      const pausedReadout = getLiveOrPausedReadout(primaryActive, nowMs);
      title = primaryActive.text;
      subtitle = isArabic
        ? `متوقف مؤقتاً${pausedReadout ? ` · ${pausedReadout}` : ''}`
        : `Paused${pausedReadout ? ` · ${pausedReadout}` : ''}`;
      rangeLabel = isArabic ? `متوقف · ${nowTime}` : `PAUSED · ${nowTime}`;
      tokenText = primaryActive.text;
      secondaryTokenText = pausedReadout;
      accentKey = 'cream';
    } else if (hasOvertime) {
      title = autoCompletedTodo.text;
      subtitle = isArabic
        ? 'انتهى المؤقت — لازلت تعمل عليه؟'
        : 'Timer hit 00:00 — still working?';
      tokenText = isArabic ? '+ وقت' : '+ OVER';
      accentKey = 'cream';
    }

    slots.push({
      id: 'now',
      sortMinutes: nowMins,
      timeLabel: nowTime,
      rangeLabel,
      kind: 'live',
      actor: isActiveRunning ? 'streak' : isActivePaused ? 'user' : 'spongy',
      bots: isActiveRunning ? ['streak'] : [],
      title,
      subtitle,
      tokenVariant: 'live_timer',
      primaryTokenText: tokenText,
      secondaryTokenText,
      accentKey,
      taskStatus: isActiveRunning
        ? 'in_progress'
        : isActivePaused
        ? 'paused'
        : undefined,
      taskDurationMs: primaryActive?.timerDuration,
      activeTaskPosition:
        (isActiveRunning || isActivePaused) && activeTaskPosition
          ? activeTaskPosition
          : undefined,
      runningTodo: isActiveRunning ? primaryActive : undefined,
      todo: isActiveRunning || isActivePaused ? primaryActive : autoCompletedTodo || undefined,
      isNow: true,
    });
  }

  // Build real hour-by-hour awake-day scope (seamlessly crossing midnight & auto-extending to NOW)
  let startHour = Math.floor(wakeMins / 60);
  let endHour = Math.ceil(sleepMins / 60);
  if (isToday) {
    if (nowHour < startHour) startHour = Math.max(0, nowHour - 1);
    if (nowHour > endHour) endHour = nowHour + 1;
    const startedHr = Math.floor(startedMins / 60);
    if (startedHr < startHour) startHour = startedHr;
  }
  endHour = Math.min(startHour + 23, Math.max(startHour + 8, endHour));
  const accountabilityStartHour = Math.min(
    Math.floor(wakeMins / 60),
    Math.floor(startedMins / 60)
  );

  for (let hr = startHour; hr <= endHour; hr++) {
    if (occupiedHours.has(hr)) continue;
    const m = hr * 60;
    const lbl = formatHourMin(m);
    const endLbl = formatHourMin(m + 60);
    const isPastUnaccounted = isToday && hr < nowHour && hr >= accountabilityStartHour;

    if (isPastUnaccounted) {
      slots.push({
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
    } else {
      slots.push({
        id: `hour_${hr}`,
        sortMinutes: m,
        endMinutes: m + 60,
        timeLabel: lbl,
        rangeLabel: `${lbl} - ${endLbl}`,
        kind: 'free',
        actor: 'free',
        bots: [],
        title: isArabic ? `الساعة ${lbl}` : `Hour ${lbl}`,
        subtitle:
          isToday && hr > nowHour
            ? isArabic
              ? 'ساعة قادمة متاحة. اضغط للتخطيط أو التذكير.'
              : 'Upcoming open hour. Tap to plan or schedule.'
            : isArabic
            ? 'ساعة هادئة. اضغط لتسجيل نشاط فيها.'
            : 'Quiet hour. Tap to log an activity.',
        tokenVariant: 'quiet_hour',
        primaryTokenText: '',
        accentKey: 'muted',
      });
    }
  }

  // Guarantee at least 3 airy slots on completely empty archive days
  if (rawSlots.length === 0) {
    [wakeMins, wakeMins + 240, wakeMins + 480].forEach((m, idx) => {
      const lbl = formatHourMin(m);
      slots.push({
        id: `empty_${idx}`,
        sortMinutes: m,
        timeLabel: lbl,
        rangeLabel: isArabic ? 'لا توجد سجلات' : 'NO LOGS YET',
        kind: 'free',
        actor: 'free',
        bots: [],
        title: isArabic ? 'يوم هادئ' : 'Quiet Day',
        subtitle: isArabic ? 'لم تُسجّل أنشطة في هذا اليوم.' : 'No activities recorded on this day.',
        tokenVariant: 'free_pill',
        primaryTokenText: isArabic ? 'فارغ' : 'FREE',
        accentKey: 'muted',
      });
    });
  }

  const finalSlots: WheelChronSlot[] = rawSlots
    .sort((a, b) => a.sortMinutes - b.sortMinutes)
    .map((s) => ({
      ...s,
      railState: railStateForSlot(s),
    }));

  // Collect AI & app action markers for the day and attach each to its closest slot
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

  // Also reflect directly created tasks on this day if not already represented by an AI receipt
  for (const todo of dayTasks || []) {
    const tid = String(todo._id);
    if (seenTodoTargets.has(tid)) continue;
    const createdTs = typeof todo._creationTime === 'number' ? todo._creationTime : undefined;
    if (!createdTs) continue;
    const createdDayKey = `${new Date(createdTs).getFullYear()}-${String(new Date(createdTs).getMonth() + 1).padStart(2, '0')}-${String(new Date(createdTs).getDate()).padStart(2, '0')}`;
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
      let m = minutesOfDay(marker.timeMs);
      if (m < wakeMins - 180) m += 1440;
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

  const railSegments = buildRailSegments(
    finalSlots,
    isToday,
    wakeMins,
    nowMins,
    runningTodo
  );

  // Always focus NOW on Today so the wheel reflects the user's real current time immediately
  let defaultIndex = finalSlots.findIndex((s) => s.isNow);
  if (defaultIndex < 0) {
    const lastLogIdx = finalSlots.reduce((best, s, i) => (s.log ? i : best), -1);
    defaultIndex = lastLogIdx >= 0 ? lastLogIdx : 0;
  }

  return { slots: finalSlots, railSegments, defaultIndex };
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
