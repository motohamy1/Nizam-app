import { useAction, useMutation, useQuery } from 'convex/react';
import { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { api } from '@/convex/_generated/api';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQuery } from '@/hooks/useOfflineQuery';
import useTheme from '@/hooks/useTheme';
import { useVoiceRecorder } from '@/hooks/useVoiceRecorder';
import { useSpongyOfflineQueue } from '@/hooks/useSpongyOfflineQueue';
import { getConvexSiteUrl, getVoiceMimeType, postVoiceBinary } from '@/utils/voiceUpload';
import { setNotificationSound, type NotificationSound } from '@/utils/soundPreferences';
import {
  cancelReminderSeries,
  cancelTaskNotification,
  scheduleReminderNotification,
  scheduleRepeatingReminder,
  scheduleTimerCompletion,
  updateNotificationSoundPreference,
  type RepeatPeriod,
} from '@/utils/notifications';

const apiAny = api as any;

// ─── Stable Headless Contract Types (Plug-In Surface for Any External UI) ─────

/** The 4 honest time buckets recorded across the awake day. */
export type SpongyBucket = 'planned_focus' | 'reactive_work' | 'rest' | 'drift';

/** Actor responsible for writing an orchestration log entry. */
export type SpongyActor = 'spongy' | 'goals' | 'spaces' | 'streak' | 'user';

/** Awake-day operating mode. */
export type SpongyDayMode =
  | 'normal'
  | 'low_energy'
  | 'day_off_planned'
  | 'day_off_unplanned';

/** Origin of an `activityLogs` entry. */
export type SpongyLogSource = 'voice' | 'chat' | 'timer' | 'auto_app' | 'manual';

export interface SpongyBucketTotals {
  planned_focus: number;
  reactive_work: number;
  rest: number;
  drift: number;
  /** Sum of all logged durations (includes parallel effort credit). */
  effortTotalMs: number;
  /** Non-overlapping elapsed wall-clock duration + fuzzy durations. */
  wallClockMs: number;
}

export interface SpongyDaySession {
  _id: string;
  userId: string;
  dayKey: string;
  startedAt?: number;
  startSource?: 'explicit' | 'implicit';
  closedAt?: number;
  wakeBaselineMins?: number;
  sleepCutoffMins?: number;
  morningGapStatus: 'none' | 'pending' | 'resolved';
  morningGapFromMs?: number;
  morningGapToMs?: number;
  mode: SpongyDayMode;
  streakShieldUsed: boolean;
  avoidanceFlagged: boolean;
  healedYesterday?: boolean;
}

export interface SpongyActivityLog {
  _id: string;
  _creationTime?: number;
  userId: string;
  dayKey: string;
  title: string;
  bucket: SpongyBucket;
  actor?: SpongyActor;
  startTime?: number;
  endTime?: number;
  durationMs: number;
  isFuzzyDuration: boolean;
  parallelLaneGroupId?: string;
  parentEnvelopeId?: string;
  source: SpongyLogSource;
  linkedTodoId?: string;
  linkedProjectId?: string;
  linkedCategoryId?: string;
  linkedSubCategoryId?: string;
  linkedGoalId?: string;
  linkStatus: 'none' | 'suggested' | 'confirmed' | 'explicit';
  suggestedEntityName?: string;
  suggestedEntityKind?: 'project' | 'category' | 'subcategory' | 'goal';
  autoCompletedAt?: number;
  reconciledFromDriftMs?: number;
  undoBatchId?: string;
  isCompleted?: boolean;
  isDeleted?: boolean;
  localId?: string;
}

export interface SpongyWidget {
  _id: string;
  widgetType: string;
  title: string;
  scope: 'day' | 'pinned';
  dayKey?: string;
  pinToNormal: boolean;
  order: number;
  configJson: string;
  isHidden: boolean;
}

export interface SpongyMemory {
  _id: string;
  kind:
    | 'wake_baseline'
    | 'sleep_cutoff'
    | 'rest_day'
    | 'priority'
    | 'rule'
    | 'preference'
    | 'fact';
  key: string;
  value: string;
  source: 'intro' | 'conversation' | 'inferred';
  isUserConfirmed: boolean;
  updatedAt: number;
}

export interface SpongyReceiptItem {
  id: string;
  kind: string;
  summary: string;
  targetId?: string;
  targetPanel?: string;
  panelLabel?: string;
  targetDayKey?: string;
  targetTimeMs?: number;
  undone: boolean;
  canUndo: boolean;
}

export interface SpongySuggestedLink {
  id: string;
  activityLogId?: string;
  entityKind: string;
  entityId?: string;
  entityName: string;
  matchCount?: number;
  resolved?: boolean;
}

export interface SpongyMessage {
  _id: string;
  dayKey: string;
  role: 'user' | 'spongy';
  text: string;
  audioStorageId?: string;
  transcript?: string;
  recordedAt: number;
  syncStatus: 'queued_offline' | 'processing' | 'applied' | 'failed';
  receiptItems?: SpongyReceiptItem[];
  suggestedLinks?: SpongySuggestedLink[];
  overlapChoice?: {
    newLogId: string;
    existingLogId: string;
    resolvedMode?: 'trim' | 'keep_both';
  };
}

export interface SpongyDaySnapshot {
  session: SpongyDaySession | null;
  logs: SpongyActivityLog[];
  widgets: SpongyWidget[];
  messages: SpongyMessage[];
  bucketTotals: SpongyBucketTotals;
  memories: SpongyMemory[];
}

export interface SpongyStreakRhythm {
  rhythm: Array<{
    dayKey: string;
    state:
      | 'completed'
      | 'rest_shield'
      | 'rescued'
      | 'low_energy'
      | 'unplanned_pause'
      | 'empty';
    avoidanceFlagged: boolean;
    streakShieldUsed: boolean;
  }>;
  activeStreak: number;
  unplannedPausesThisWeek: number;
  weeklyAllowance: number;
  unplannedPausesThisMonth: number;
  monthlyAllowance: number;
  avoidanceFlagged: boolean;
  currentMode: SpongyDayMode;
  plannedRestDay: string;
  companionEnabled: boolean;
}

export interface SpongyBotInsights {
  activeGoals: Array<{
    _id: string;
    text: string;
    year: number;
    month?: number;
    color?: string;
    isCompleted: boolean;
    logCount: number;
    durationMs: number;
  }>;
  goalSuggestions: Array<{
    logId: string;
    logTitle: string;
    goalId: string;
    goalText: string;
  }>;
  categories: any[];
  subCategories: any[];
  activeProjects: Array<{
    _id: string;
    name: string;
    color: string;
    icon: string;
    categoryId?: string;
    subCategoryId?: string;
    logCount: number;
    durationMs: number;
  }>;
  spaceClusters: Array<{
    keyword: string;
    label: string;
    logIds: string[];
    count: number;
    durationMs: number;
    existingProjectId: string | null;
  }>;
  unlinkedWorkCount: number;
}

export interface SpongyCatchUpItem {
  _id: string;
  text: string;
  status?: string;
  dueDate?: number;
  timerDuration?: number;
  timerStartTime?: number;
  autoCompletedAt?: number;
  priority?: string;
  projectId?: string;
  goalId?: string;
  kind: 'overdue_today' | 'yesterday_unfinished' | 'auto_completed' | 'runaway_timer';
}

export interface SpongyCatchUpSummary {
  overdueToday: SpongyCatchUpItem[];
  yesterdayUnfinished: SpongyCatchUpItem[];
  autoCompleted: SpongyCatchUpItem[];
  runawayTimers: SpongyCatchUpItem[];
  totalCount: number;
}

export interface SpongyOrchestratorContract {
  /** Reactive snapshot for `selectedDayKey`; `undefined` while loading. */
  snapshot: SpongyDaySnapshot | undefined;
  /** 7-day honest rhythm, active streak, pause allowance & companion flag. */
  streakRhythm: SpongyStreakRhythm | undefined;
  /** Aggregated bot data & confirm-before-link suggestions for Goals/Spaces bots. */
  botInsights: SpongyBotInsights | undefined;
  /** Calm catch-up items (overdue today, yesterday unfinished, auto-completed, runaway). */
  catchUpItems: SpongyCatchUpSummary | undefined;
  /** True once `intro_completed` exists in `spongyMemories`. */
  introCompleted: boolean;
  /** Most recent Spongy reply/receipt message for `selectedDayKey`. */
  latestSpongyMessage: SpongyMessage | null;
  /** Audio recorder controller (`isRecording`, `duration`, `audioLevel`, etc.). */
  recorder: ReturnType<typeof useVoiceRecorder>;
  /** True while a live capture is uploading/executing through Gemini/Groq. */
  isProcessing: boolean;
  /** Short status notice (reply text or offline-queued confirmation). */
  lastCaptureNotice: string | null;
  setLastCaptureNotice: (notice: string | null) => void;
  /** Most recently soft-deleted log id (for one-tap Undo toast). */
  lastDeletedLogId: string | null;
  setLastDeletedLogId: (id: string | null) => void;
  /** Offline capture queue state & retry/flush helpers. */
  offlineQueue: ReturnType<typeof useSpongyOfflineQueue>;
  /** Client timezone offset in minutes (`new Date().getTimezoneOffset()`). */
  timeZoneOffsetMins: number;
  /** Sends a text capture through Gemini (or queues offline with original timestamp). */
  sendTextCapture: (
    text: string,
    opts?: { previewMode?: boolean; revisingMessageId?: string }
  ) => Promise<any>;
  /** Short-tap mic toggle: starts recording, or stops & dispatches 1-pass audio orchestration. */
  toggleVoiceCapture: () => Promise<any>;
  /** Explicitly starts voice capture without toggling. */
  startVoiceCapture: () => Promise<boolean>;
  /** Stops active recording and dispatches voice orchestration (defaults to previewMode=true). */
  stopAndSendVoiceCapture: (opts?: {
    previewMode?: boolean;
    revisingMessageId?: string;
  }) => Promise<any>;
  /** Confirms and executes a pending voice draft plan. */
  confirmPendingPlan: (
    messageId: string,
    actions: Array<{ id: string; tool: string; argsJson: string; title?: string }>
  ) => Promise<any>;
  /** Cancels a pending voice draft plan without writing to DB. */
  cancelPendingPlan: (messageId: string) => Promise<any>;
  /** Cancels active recording and discards audio. */
  cancelVoiceCapture: () => Promise<void>;
  /** Soft-deletes a log and exposes `lastDeletedLogId` for `undoLastDelete()`. */
  softDeleteWithUndo: (id: string) => Promise<void>;
  /** Restores the most recently soft-deleted activity log. */
  undoLastDelete: () => Promise<void>;
  /** Converts an activity log into a live running task (or resumes its linked task). */
  activateLog: (logId: string) => Promise<any>;
  /** Typed Convex mutation bindings for direct touch controls. */
  mutations: Record<string, any>;
  /** Convex AI action bindings (e.g. `generateSpaceBlueprint`). */
  actions: Record<string, any>;
}

/** Converts a millisecond timestamp to a local `YYYY-MM-DD` dayKey. */
export function formatDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Returns `count` ascending `YYYY-MM-DD` dayKeys ending at `anchorTs`. */
export function getRecentDayKeys(count: number, anchorTs: number = Date.now()): string[] {
  const keys: string[] = [];
  const base = new Date(anchorTs);
  base.setHours(12, 0, 0, 0);
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(base.getTime() - i * 86400000);
    keys.push(formatDayKey(dt.getTime()));
  }
  return keys;
}

/**
 * Headless day-orchestration controller hook. Any custom Spongy UI can plug
 * straight into this contract without touching Convex wiring or offline replay.
 */
export function useSpongyOrchestrator(
  userId: string | null | undefined,
  selectedDayKey: string,
  language: string,
  options?: { onOpenTaskDetails?: (todoId: string) => void }
): SpongyOrchestratorContract {
  const router = useRouter();
  const { setDarkMode } = useTheme();
  const { setLanguage, signOut } = useAuth();
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastCaptureNotice, setLastCaptureNotice] = useState<string | null>(null);
  const [lastDeletedLogId, setLastDeletedLogId] = useState<string | null>(null);

  const sevenDayKeys = useMemo(() => getRecentDayKeys(7), []);
  const timeZoneOffsetMins = useMemo(() => new Date().getTimezoneOffset(), []);

  const snapshot = useOfflineQuery<SpongyDaySnapshot>(
    'spongy.getDaySnapshot',
    apiAny.spongy.getDaySnapshot,
    userId ? { userId, dayKey: selectedDayKey } : 'skip'
  );

  const streakRhythm = useOfflineQuery<SpongyStreakRhythm>(
    'spongy.getStreakRhythm',
    apiAny.spongy.getStreakRhythm,
    userId ? { userId, dayKeys: sevenDayKeys } : 'skip'
  );

  const botInsights = useOfflineQuery<SpongyBotInsights>(
    'spongy.getBotInsights',
    apiAny.spongy.getBotInsights,
    userId ? { userId } : 'skip'
  );

  const yesterdayDayKey = useMemo(() => {
    const [y, m, d] = selectedDayKey.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
    dt.setDate(dt.getDate() - 1);
    return formatDayKey(dt.getTime());
  }, [selectedDayKey]);

  const nowBucketMs = useMemo(() => Math.floor(Date.now() / 60000) * 60000, [selectedDayKey]);

  const catchUpItems = useQuery(
    apiAny.spongy.getCatchUpItems,
    userId ? { userId, dayKey: selectedDayKey, nowMs: nowBucketMs, yesterdayDayKey } : 'skip'
  ) as SpongyCatchUpSummary | undefined;

  const recorder = useVoiceRecorder();
  const offlineQueue = useSpongyOfflineQueue(userId);

  const startDayMut = useMutation(apiAny.spongy.startDay);
  const closeDayMut = useMutation(apiAny.spongy.closeDay);
  const resolveMorningGapMut = useMutation(apiAny.spongy.resolveMorningGap);
  const setDayModeMut = useMutation(apiAny.spongy.setDayMode);
  const logActivityMut = useMutation(apiAny.spongy.logActivity);
  const updateActivityLogMut = useMutation(apiAny.spongy.updateActivityLog);
  const softDeleteLogMut = useMutation(apiAny.spongy.softDeleteActivityLog);
  const restoreLogMut = useMutation(apiAny.spongy.restoreActivityLog);
  const reconcileOvertimeMut = useMutation(apiAny.spongy.reconcileOvertimeBridge);
  const confirmAutoCompletedMut = useMutation(apiAny.spongy.confirmAutoCompleted);
  const rescueYesterdayMut = useMutation(apiAny.spongy.rescueYesterday);
  const resolveOverlapMut = useMutation(apiAny.spongy.resolveOverlapChoice);
  const confirmLinkMut = useMutation(apiAny.spongy.confirmSuggestedLink);
  const undoReceiptMut = useMutation(apiAny.spongy.undoReceiptItem);
  const upsertMemoryMut = useMutation(apiAny.spongy.upsertMemory);
  const deleteMemoryMut = useMutation(apiAny.spongy.deleteMemory);
  const completeIntroMut = useMutation(apiAny.spongy.completeIntro);
  const upsertWidgetMut = useMutation(apiAny.spongy.upsertWidget);
  const updateWidgetMut = useMutation(apiAny.spongy.updateWidget);
  const deleteWidgetMut = useMutation(apiAny.spongy.deleteWidget);
  const updateTranscriptMut = useMutation(apiAny.spongy.updateMessageTranscript);
  const createSpaceBlueprintMut = useMutation(apiAny.spongy.createSpaceBlueprintCommit);
  const shiftTasksToTomorrowMut = useMutation(apiAny.spongy.shiftFlexibleTasksToTomorrow);
  const updateTodoMut = useMutation(apiAny.todos.updateTodo);
  const updateTodoStatusMut = useMutation(apiAny.todos.updateStatus);
  const startTimerMut = useMutation(apiAny.todos.startTimer);
  const activateActivityLogMut = useMutation(apiAny.spongy.activateActivityLog);
  const confirmPendingPlanMut = useMutation(apiAny.spongyTools.executor.confirmPendingPlan);
  const cancelPendingPlanMut = useMutation(apiAny.spongyTools.executor.cancelPendingPlan);

  const orchestrateCaptureAct = useAction(apiAny.spongyAI.orchestrateCapture);
  const generateSpaceBlueprintAct = useAction(apiAny.spongyAI.generateSpaceBlueprint);

  const applyClientEffects = useCallback(
    async (effects: any[] | undefined, receiptItems?: any[]) => {
      if (Array.isArray(receiptItems) && receiptItems.length > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      if (!Array.isArray(effects) || effects.length === 0) return;

      for (const eff of effects) {
        try {
          if (eff.type === 'schedule_reminder' && eff.taskId && eff.title && eff.dueDate) {
            if (eff.repeatPeriod && eff.repeatPeriod !== 'none') {
              await scheduleRepeatingReminder(
                eff.taskId,
                eff.title,
                eff.dueDate,
                eff.repeatPeriod as RepeatPeriod,
                eff.repeatCount ?? 1,
                language
              );
            } else {
              await scheduleReminderNotification(
                eff.title,
                eff.dueDate,
                language,
                eff.taskId
              );
            }
          } else if (eff.type === 'cancel_reminder' && eff.taskId) {
            await cancelReminderSeries(eff.taskId);
            await cancelTaskNotification(eff.taskId);
          } else if (eff.type === 'schedule_timer' && eff.taskId && eff.title && eff.durationMs) {
            await scheduleTimerCompletion(
              eff.taskId,
              eff.title,
              eff.durationMs,
              false,
              language
            );
          } else if (eff.type === 'cancel_timer' && eff.taskId) {
            await cancelTaskNotification(eff.taskId);
          } else if (eff.type === 'set_theme' && typeof eff.darkMode === 'boolean') {
            await setDarkMode(Boolean(eff.darkMode));
          } else if (eff.type === 'set_language' && (eff.language === 'ar' || eff.language === 'en')) {
            await setLanguage(eff.language);
          } else if (eff.type === 'set_notification_sound' && eff.sound) {
            await setNotificationSound(eff.sound as NotificationSound);
            await updateNotificationSoundPreference(eff.sound as NotificationSound);
          } else if (eff.type === 'sign_out') {
            await signOut();
          } else if (eff.type === 'open_task_detail' && eff.taskId) {
            options?.onOpenTaskDetails?.(eff.taskId);
          } else if (eff.type === 'navigate' && eff.homeMode) {
            const homeMode = eff.homeMode === 'normal' ? 'normal' : 'spongy';
            router.push(`/(tabs)?homeMode=${homeMode}` as any);
          } else if (eff.type === 'navigate' && eff.route) {
            const r = String(eff.route).toLowerCase();
            if (r === 'note_detail' && eff.noteId) {
              router.push({ pathname: '/note-detail', params: { id: eff.noteId } } as any);
            } else if (r === 'year_detail') {
              router.push({
                pathname: '/year-detail',
                params: { year: String(eff.year ?? new Date().getFullYear()) },
              } as any);
            } else if (r === 'goals') {
              const params: Record<string, string> = {};
              if (eff.year !== undefined) params.year = String(eff.year);
              if (eff.month !== undefined) params.month = String(eff.month);
              if (eff.day !== undefined) params.day = String(eff.day);
              router.push(
                Object.keys(params).length > 0
                  ? ({ pathname: '/goals-detail', params } as any)
                  : ('/goals-detail' as any)
              );
            } else if (r === 'planner') {
              const params: Record<string, string> = {};
              if (eff.year !== undefined) params.year = String(eff.year);
              if (eff.month !== undefined) params.month = String(eff.month);
              if (eff.day !== undefined) params.day = String(eff.day);
              if (eff.highlightId) params.highlightId = String(eff.highlightId);
              router.push(
                Object.keys(params).length > 0
                  ? ({ pathname: '/(tabs)/planner', params } as any)
                  : ('/(tabs)/planner' as any)
              );
            } else {
              const routeMap: Record<string, string> = {
                home: '/(tabs)',
                notes: '/(tabs)/notes',
                spaces: '/(tabs)/spaces',
                insights: '/(tabs)/insights',
                settings: '/(tabs)/settings',
              };
              const target = routeMap[r];
              if (target) {
                router.push(target as any);
              }
            }
          }
        } catch (err) {
          console.warn('Spongy client effect skipped:', eff?.type, err);
        }
      }
    },
    [language, options, router, setDarkMode, setLanguage, signOut]
  );

  const sendTextCapture = useCallback(
    async (
      text: string,
      opts?: { previewMode?: boolean; revisingMessageId?: string }
    ) => {
      const trimmed = text.trim();
      if (!trimmed || !userId) return null;
      const recordedAt = Date.now();
      const localId = `spongy_${recordedAt}_${Math.random().toString(36).slice(2, 7)}`;

      if (!offlineQueue.isOnline) {
        await offlineQueue.enqueueCapture({
          localId,
          userId,
          dayKey: selectedDayKey,
          recordedAt,
          text: trimmed,
          languageHint: language,
          timeZoneOffsetMins,
        });
        setLastCaptureNotice(
          language === 'ar'
            ? 'تم الحفظ أوفلاين، سينظمه سبونجي فور الاتصال.'
            : 'Saved offline, Spongy will organize this once connected.'
        );
        return { offline: true };
      }

      setIsProcessing(true);
      try {
        const res = await orchestrateCaptureAct({
          userId,
          dayKey: selectedDayKey,
          recordedAt,
          text: trimmed,
          languageHint: language,
          localId,
          timeZoneOffsetMins,
          ...(opts?.previewMode ? { previewMode: true } : {}),
          ...(opts?.revisingMessageId ? { revisingMessageId: opts.revisingMessageId } : {}),
        });
        await applyClientEffects(res?.clientEffects, res?.receiptItems);
        setLastCaptureNotice(res?.reply || null);
        return res;
      } catch {
        await offlineQueue.enqueueCapture({
          localId,
          userId,
          dayKey: selectedDayKey,
          recordedAt,
          text: trimmed,
          languageHint: language,
          timeZoneOffsetMins,
        });
        setLastCaptureNotice(
          language === 'ar'
            ? 'لم يتمكن سبونجي من تنفيذ الطلب الآن. حفظته وسأعيد المحاولة عند توفر الخدمة.'
            : "Spongy couldn't apply that yet. It's saved and will retry when the service is available."
        );
        return { offline: true };
      } finally {
        setIsProcessing(false);
      }
    },
    [applyClientEffects, language, offlineQueue, orchestrateCaptureAct, selectedDayKey, timeZoneOffsetMins, userId]
  );

  const startVoiceCapture = useCallback(async () => {
    if (!userId) return false;
    return await recorder.startRecording();
  }, [recorder, userId]);

  const cancelVoiceCapture = useCallback(async () => {
    await recorder.cancelRecording();
  }, [recorder]);

  const stopAndSendVoiceCapture = useCallback(
    async (opts?: { previewMode?: boolean; revisingMessageId?: string }) => {
      if (!userId) return null;
      const recorded = await recorder.stopRecording();
      if (!recorded?.uri) return null;

      const recordedAt = Date.now();
      const localId = `spongy_v_${recordedAt}_${Math.random().toString(36).slice(2, 7)}`;
      const mimeType = getVoiceMimeType(recorded.uri);
      const previewMode = opts?.previewMode !== false;

      if (!offlineQueue.isOnline) {
        await offlineQueue.enqueueCapture({
          localId,
          userId,
          dayKey: selectedDayKey,
          recordedAt,
          audioUri: recorded.uri,
          audioMimeType: mimeType,
          languageHint: language,
          timeZoneOffsetMins,
        });
        setLastCaptureNotice(
          language === 'ar'
            ? 'تم حفظ التسجيل أوفلاين، سينظمه سبونجي عند عودة الاتصال.'
            : 'Saved offline, Spongy will organize this once connected.'
        );
        return { offline: true };
      }

      setIsProcessing(true);
      try {
        let res: any;
        if (getConvexSiteUrl()) {
          res = await postVoiceBinary(
            '/api/voice/orchestrate',
            recorded.uri,
            {
              userId,
              dayKey: selectedDayKey,
              recordedAt,
              languageHint: language,
              localId,
              timeZoneOffsetMins,
              mimeType,
              previewMode: previewMode ? 'true' : 'false',
              ...(opts?.revisingMessageId ? { revisingMessageId: opts.revisingMessageId } : {}),
            },
            mimeType
          );
        } else {
          const storageId = await offlineQueue.uploadAudioFile(recorded.uri, mimeType);
          res = await orchestrateCaptureAct({
            userId,
            dayKey: selectedDayKey,
            recordedAt,
            audioStorageId: storageId,
            audioMimeType: mimeType,
            languageHint: language,
            localId,
            timeZoneOffsetMins,
            previewMode,
            ...(opts?.revisingMessageId ? { revisingMessageId: opts.revisingMessageId } : {}),
          });
        }
        if (res && res.success === false) {
          setLastCaptureNotice(
            res.reply ||
              (language === 'ar'
                ? 'لم أسمع الصوت بوضوح — جرّب مرة أخرى أو اكتب في المحادثة.'
                : "I couldn't hear that clearly — hold Spongy to retry or tap to type in chat.")
          );
          return res;
        }
        await applyClientEffects(res?.clientEffects, res?.receiptItems);
        setLastCaptureNotice(res?.reply || null);
        return res;
      } catch {
        await offlineQueue.enqueueCapture({
          localId,
          userId,
          dayKey: selectedDayKey,
          recordedAt,
          audioUri: recorded.uri,
          audioMimeType: mimeType,
          languageHint: language,
          timeZoneOffsetMins,
        });
        setLastCaptureNotice(
          language === 'ar'
            ? 'لم يتمكن سبونجي من معالجة التسجيل الآن. حفظته وسأعيد المحاولة عند توفر الخدمة.'
            : "Spongy couldn't process the recording yet. It's saved and will retry when the service is available."
        );
        return { offline: true };
      } finally {
        setIsProcessing(false);
      }
    },
    [applyClientEffects, language, offlineQueue, orchestrateCaptureAct, recorder, selectedDayKey, timeZoneOffsetMins, userId]
  );

  const confirmPendingPlan = useCallback(
    async (
      messageId: string,
      actions: Array<{ id: string; tool: string; argsJson: string; title?: string }>
    ) => {
      if (!userId || !messageId) return null;
      const res = await confirmPendingPlanMut({
        messageId,
        userId,
        dayKey: selectedDayKey,
        timeZoneOffsetMins,
        actions,
      });
      await applyClientEffects(res?.clientEffects, res?.receiptItems);
      return res;
    },
    [applyClientEffects, confirmPendingPlanMut, selectedDayKey, timeZoneOffsetMins, userId]
  );

  const cancelPendingPlan = useCallback(
    async (messageId: string) => {
      if (!messageId) return null;
      return await cancelPendingPlanMut({ messageId });
    },
    [cancelPendingPlanMut]
  );

  const toggleVoiceCapture = useCallback(async () => {
    if (!userId) return null;
    if (!recorder.isRecording) {
      await recorder.startRecording();
      return null;
    }
    return await stopAndSendVoiceCapture();
  }, [recorder, stopAndSendVoiceCapture, userId]);

  const softDeleteWithUndo = useCallback(
    async (id: string) => {
      await softDeleteLogMut({ id });
      setLastDeletedLogId(id);
    },
    [softDeleteLogMut]
  );

  const undoLastDelete = useCallback(async () => {
    if (!lastDeletedLogId) return;
    await restoreLogMut({ id: lastDeletedLogId });
    setLastDeletedLogId(null);
  }, [lastDeletedLogId, restoreLogMut]);

  const activateLog = useCallback(
    async (logId: string) => {
      if (!userId || !logId) return null;
      const res = await activateActivityLogMut({
        userId,
        logId,
        dayKey: selectedDayKey,
        nowMs: Date.now(),
      });
      return res;
    },
    [activateActivityLogMut, selectedDayKey, userId]
  );

  const introCompleted = useMemo(() => {
    const mems = snapshot?.memories || [];
    return mems.some((m: any) => m.key === 'intro_completed');
  }, [snapshot?.memories]);

  const latestSpongyMessage = useMemo(() => {
    const msgs = snapshot?.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'spongy') return msgs[i];
    }
    return null;
  }, [snapshot?.messages]);

  return {
    snapshot,
    streakRhythm,
    botInsights,
    catchUpItems,
    introCompleted,
    latestSpongyMessage,
    recorder,
    isProcessing,
    lastCaptureNotice,
    setLastCaptureNotice,
    lastDeletedLogId,
    setLastDeletedLogId,
    offlineQueue,
    timeZoneOffsetMins,
    sendTextCapture,
    toggleVoiceCapture,
    startVoiceCapture,
    stopAndSendVoiceCapture,
    cancelVoiceCapture,
    confirmPendingPlan,
    cancelPendingPlan,
    softDeleteWithUndo,
    undoLastDelete,
    activateLog,
    mutations: {
      startDay: startDayMut,
      closeDay: closeDayMut,
      resolveMorningGap: resolveMorningGapMut,
      setDayMode: setDayModeMut,
      logActivity: logActivityMut,
      updateActivityLog: updateActivityLogMut,
      restoreLog: restoreLogMut,
      reconcileOvertime: reconcileOvertimeMut,
      confirmAutoCompleted: confirmAutoCompletedMut,
      rescueYesterday: rescueYesterdayMut,
      resolveOverlap: resolveOverlapMut,
      confirmLink: confirmLinkMut,
      undoReceipt: undoReceiptMut,
      upsertMemory: upsertMemoryMut,
      deleteMemory: deleteMemoryMut,
      completeIntro: completeIntroMut,
      upsertWidget: upsertWidgetMut,
      updateWidget: updateWidgetMut,
      deleteWidget: deleteWidgetMut,
      updateTranscript: updateTranscriptMut,
      createSpaceBlueprint: createSpaceBlueprintMut,
      shiftTasksToTomorrow: shiftTasksToTomorrowMut,
      updateTodo: updateTodoMut,
      updateTodoStatus: updateTodoStatusMut,
      startTimer: startTimerMut,
      activateActivityLog: activateActivityLogMut,
    },
    actions: {
      generateSpaceBlueprint: generateSpaceBlueprintAct,
    },
  };
}
