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
  | 'free'
  | 'planned';

export type WheelTokenVariant =
  | 'start_pill'
  | 'gap_pill'
  | 'free_pill'
  | 'planned_pill'
  | 'live_timer'
  | 'stack_badges'
  | 'parallel_pair'
  | 'emblem'
  | 'micro_note';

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

export function buildWheelChronSlots(input: BuildWheelSlotsInput): {
  slots: WheelChronSlot[];
  defaultIndex: number;
} {
  const {
    selectedDayKey,
    todayDayKey,
    nowMs,
    session,
    logs,
    dayTasks,
    runningTodo,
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

  const slots: WheelChronSlot[] = [];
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

    const hasAiStack = matchedReceipts.length > 0 || matchedSuggestions.length > 0;
    let tokenVariant: WheelTokenVariant = 'emblem';
    let stackBadges: WheelStackBadge[] | undefined;
    let noteLines: string[] | undefined;

    if (hasAiStack || log.source === 'voice') {
      tokenVariant = 'stack_badges';
      const primaryBadge = badgeColorsForBucket(log.bucket);
      stackBadges = [
        { ...primaryBadge, text: shortDur(log.durationMs || 0, isArabic) },
        ...(bots[0] === 'goals'
          ? [{ bg: '#FB7185', fg: '#2D050D', text: isArabic ? 'هدف' : 'GOAL' }]
          : bots[0] === 'spaces'
          ? [{ bg: '#DBD4FD', fg: '#23173D', text: isArabic ? 'مساحة' : 'SPC' }]
          : [{ bg: '#3B82F6', fg: '#FFFFFF', text: 'AI' }]),
      ];
    } else if (kind === 'drift' || kind === 'reactive') {
      tokenVariant = 'micro_note';
      noteLines = [
        formatDurationCompact(log.durationMs || 0, isArabic),
        kind === 'drift'
          ? isArabic
            ? 'تشتت بدون خصم'
            : 'zero penalty'
          : isArabic
          ? 'عمل طارئ'
          : 'reactive work',
      ];
    }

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
      tokenVariant,
      primaryTokenText: shortDur(log.durationMs || 0, isArabic),
      stackBadges,
      noteLines,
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

  // Scheduled unfinished tasks with explicit clock times
  for (const todo of dayTasks || []) {
    if (todo.status === 'done') continue;
    if (runningTodo && todo._id === runningTodo._id) continue;
    if (typeof todo.dueDate !== 'number') continue;
    let m = minutesOfDay(todo.dueDate);
    if (m < wakeMins - 180) m += 1440;
    const hr = Math.floor(m / 60);
    if (isToday && m < nowMins - 10) continue; // handled in catch-up attached to NOW
    occupiedHours.add(hr);
    const bots: CrewBotKey[] = [];
    if (todo.goalId) bots.push('goals');
    if (todo.projectId) bots.push('spaces');

    slots.push({
      id: `todo_${todo._id}`,
      sortMinutes: m,
      timeLabel: formatHourMin(m),
      rangeLabel: isArabic ? `مخطط ${formatHourMin(m)}` : `Planned ${formatHourMin(m)}`,
      kind: 'planned',
      actor: todo.goalId ? 'goals' : todo.projectId ? 'spaces' : 'user',
      bots,
      title: todo.text,
      subtitle: todo.timerDuration
        ? formatDurationCompact(todo.timerDuration, isArabic)
        : isArabic
        ? 'مهمة قادمة'
        : 'Scheduled task',
      tokenVariant: 'planned_pill',
      primaryTokenText: todo.timerDuration
        ? shortDur(todo.timerDuration, isArabic)
        : isArabic
        ? 'مخطط'
        : 'PLAN',
      accentKey: todo.goalId ? 'rose' : 'lavender',
      todo,
    });
  }

  // Living NOW slot (only for today)
  if (isToday) {
    const catchUpAll: SpongyCatchUpItem[] = catchUpSummary
      ? [
          ...catchUpSummary.runawayTimers,
          ...catchUpSummary.autoCompleted,
          ...catchUpSummary.overdueToday,
          ...catchUpSummary.yesterdayUnfinished,
        ]
      : [];
    const nowTime = formatHourMin(nowMins);
    const hasRunning = Boolean(runningTodo && runningTodo.timerStartTime);
    const hasOvertime = Boolean(autoCompletedTodo);
    occupiedHours.add(Math.floor(nowMins / 60));

    let title = isArabic ? 'الآن · جاهز للتدفق' : 'Now · Open Flow';
    let subtitle = isArabic
      ? 'اضغط سبونجي للتسجيل أو بدء جلسة تركيز'
      : 'Tap Spongy to log or start focus';
    let tokenText = isArabic ? 'الآن' : 'NOW';
    let accentKey: WheelChronSlot['accentKey'] = 'accent';

    if (hasRunning) {
      const elapsedMs = Math.max(0, nowMs - runningTodo.timerStartTime);
      const mins = Math.floor(elapsedMs / 60000);
      const secs = Math.floor((elapsedMs % 60000) / 1000);
      title = runningTodo.text;
      subtitle = isArabic ? 'مؤقت تركيز نشط الآن' : 'Live focus session running';
      tokenText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      accentKey = 'lime';
    } else if (hasOvertime) {
      title = autoCompletedTodo.text;
      subtitle = isArabic
        ? 'انتهى المؤقت — لازلت تعمل عليه؟'
        : 'Timer hit 00:00 — still working?';
      tokenText = isArabic ? '+ وقت' : '+ OVER';
      accentKey = 'cream';
    } else if (catchUpAll.length > 0) {
      title = catchUpAll[0].text;
      subtitle = isArabic
        ? `${catchUpAll.length} مهام جاهزة للاستدراك`
        : `${catchUpAll.length} catch-up item${catchUpAll.length > 1 ? 's' : ''} ready`;
      tokenText = `${catchUpAll.length} DUE`;
      accentKey = 'cream';
    }

    slots.push({
      id: 'now',
      sortMinutes: nowMins,
      timeLabel: nowTime,
      rangeLabel: hasRunning
        ? isArabic
          ? 'مباشر الآن'
          : 'LIVE SESSION'
        : isArabic
        ? `الوقت الحالي ${nowTime}`
        : `LIVE · ${nowTime}`,
      kind: 'live',
      actor: hasRunning ? 'streak' : 'spongy',
      bots: hasRunning ? ['streak'] : catchUpAll.length > 0 ? ['streak'] : [],
      title,
      subtitle,
      tokenVariant: 'live_timer',
      primaryTokenText: tokenText,
      accentKey,
      runningTodo,
      todo: autoCompletedTodo || undefined,
      catchUpItems: catchUpAll.length > 0 ? catchUpAll : undefined,
      isNow: true,
    });
  }

  // Fill sparse awake hours across the entire day with clean FREE stadium pills
  const wakeHour = Math.floor(wakeMins / 60);
  const maxFreeHour = Math.min(Math.ceil(sleepMins / 60), wakeHour + 15);

  let addedFree = 0;
  for (let hr = wakeHour; hr <= maxFreeHour && addedFree < 8; hr += 2) {
    if (occupiedHours.has(hr) || occupiedHours.has(hr + 1)) continue;
    const m = hr * 60;
    const lbl = formatHourMin(m);
    const endLbl = formatHourMin(m + 120);
    slots.push({
      id: `free_${hr}`,
      sortMinutes: m,
      endMinutes: m + 120,
      timeLabel: lbl,
      rangeLabel: `${lbl} - ${endLbl}`,
      kind: 'free',
      actor: 'free',
      bots: [],
      title: isArabic ? 'نافذة وقت مفتوحة' : 'Open Window',
      subtitle: isArabic
        ? 'ساعتان متاحتان. اضغط سبونجي لترتيبها.'
        : '2h open. Tap Spongy to plan by energy.',
      tokenVariant: 'free_pill',
      primaryTokenText: isArabic ? 'متاح' : 'FREE',
      accentKey: 'muted',
    });
    addedFree++;
  }

  // Guarantee at least 3 airy slots on completely empty archive days
  if (slots.length === 0) {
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

  slots.sort((a, b) => a.sortMinutes - b.sortMinutes);

  // Pick smart default focus index: pending gap -> pre_start -> NOW -> latest log -> 0
  let defaultIndex = slots.findIndex((s) => s.kind === 'morning_gap');
  if (defaultIndex < 0) defaultIndex = slots.findIndex((s) => s.kind === 'pre_start');
  if (defaultIndex < 0) defaultIndex = slots.findIndex((s) => s.isNow);
  if (defaultIndex < 0) {
    const lastLogIdx = slots.reduce((best, s, i) => (s.log ? i : best), -1);
    defaultIndex = lastLogIdx >= 0 ? lastLogIdx : 0;
  }

  return { slots, defaultIndex };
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
