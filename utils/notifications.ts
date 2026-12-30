import { AppState, Platform } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import type * as NotificationsType from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolveKindSound, TYPE_SOUND, type NotificationKind } from './soundPreferences';
import { translations } from './i18n';
import { isExplicitClockTime } from './timerActions';
import {
  clearAccountNotificationStorage,
  getCachedNotificationPrefs,
} from './notificationPreferences';
import {
  cancelAllNotifeeNotifications,
  deleteNotifeeChannel,
  dismissActiveTimerNotifee,
  dismissNotifeeById,
  displayActiveTimerNotifee,
  displayRichNotificationNotifee,
  ensureNotifeeChannel,
  isNotifeeAvailable,
  NOTIFEE_OVERDUE_DIGEST_ID,
} from './notifeeBridge';
import { stopIosLiveActivity, syncIosLiveActivity } from './liveActivityBridge';
import { showNotificationToast } from './notificationToast';
import {
  buildNotificationDedupeKey,
  buildReminderNotificationId,
  shouldSuppressDuplicateForeground,
} from './notificationDedupe';

export type RepeatPeriod = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'none';
export const REPEAT_PERIODS: Exclude<RepeatPeriod, 'none'>[] = [
  'hourly',
  'daily',
  'weekly',
  'monthly',
  'yearly',
];

/**
 * Rolling OS slot budget: iOS hard-caps local scheduled notifications at 64.
 * Keeping at most 32 leaves ample room for timers, deadlines, and smart nudges.
 */
export const MAX_LOCAL_SLOTS = 32;
export const MAX_REPEAT_COUNT = 20;
export const OVERDUE_GRACE_MS = 2 * 60 * 1000;

export const getTimerNotificationId = (taskId: string) => `timer_${taskId}`;
export const getActiveTimerNotificationId = () => `active_timer_live`;
export const getDeadlineNotificationId = (taskId: string) => `deadline_${taskId}`;
export const getOverdueNotificationId = (taskId: string) => `overdue_${taskId}`;
export const getAdaptiveNudgeId = (slot: string) => `adaptive_nudge_${slot}`;
export const getRunawayNotificationId = (taskId: string) => `runaway_${taskId}`;
export const getMorningNotificationId = () => `daily_morning_9am`;
export const getEveningNotificationId = () => `daily_evening_8pm`;

export const getReminderNotificationId = (taskId: string, occurrenceMs: number) =>
  buildReminderNotificationId(taskId, occurrenceMs);

const foregroundSeenNotifications = new Map<string, number>();

export interface TimerNotificationData {
  taskId: string;
  durationMinutes?: number;
  tier?: 'critical' | 'live_timer' | 'nudge' | 'info';
  kind?: string;
  route?: string;
  dueDate?: number;
  title?: string;
}

export const NOTIFICATION_CATEGORIES = {
  TIMER_ACTIVE: 'TIMER_ACTIVE',
  TIMER_COMPLETED: 'TIMER_COMPLETED',
  REMINDER_ACTIONABLE: 'REMINDER_ACTIONABLE',
  RUNAWAY_TIMER: 'RUNAWAY_TIMER',
} as const;

export const TIMER_ACTIONS = {
  PAUSE: 'pause_timer',
  RESUME: 'resume_timer',
  RESET: 'reset_timer',
  DONE: 'done_task',
  ADD_5M: 'add_5m',
} as const;

export const REMINDER_ACTIONS = {
  DONE: 'done_task',
  START_FOCUS: 'start_focus',
  SNOOZE_15M: 'snooze_15m',
} as const;

export const RUNAWAY_ACTIONS = {
  STILL_GOING: 'runaway_still_going',
  WRAP_UP: 'runaway_wrap_up',
} as const;

const LEGACY_CHANNELS = [
  'daily',
  'tasks',
  'subtasks',
  'reminders',
  'completion',
  'daily_morning',
  'daily_evening',
  'overdue',
  'tasks_v2',
  'subtasks_v2',
  'reminders_v2',
  'completion_v2',
  'daily_morning_v2',
  'daily_evening_v2',
  'overdue_v2',
];

const ACTIVE_TIMER_CHANNEL_ID = 'active_timer_v3';
const SOUND_KEY_CLEAN = (file: string) =>
  file.replace(/\.wav$/i, '').replace(/[^a-z0-9_]/gi, '_').toLowerCase();

const androidSound = (file: string) => file.replace(/\.wav$/i, '');
const iosSound = (file: string) => file;

export const CHANNEL_IDS = {
  tasks: 'tasks_v3',
  subtasks: 'subtasks_v3',
  reminders: 'reminders_v3',
  completion: 'completion_v3',
  morning: 'nudges_v3',
  evening: 'nudges_v3',
  overdue: 'overdue_v3',
  activeTimer: ACTIVE_TIMER_CHANNEL_ID,
} as const;

/**
 * Dynamic sound-versioned channel IDs: Android 8+ permanently caches channel
 * sound by ID, even after deletion. Embedding the sound key guarantees that
 * changing sound in Settings takes effect immediately.
 */
async function resolveChannelId(kind: NotificationKind): Promise<{
  channelId: string;
  soundFile: string;
}> {
  const soundFile = await resolveKindSound(kind).catch(() => TYPE_SOUND[kind]);
  const soundKey = SOUND_KEY_CLEAN(soundFile);
  const baseMap: Record<NotificationKind, string> = {
    task: 'tasks_v3',
    subtask: 'subtasks_v3',
    reminder: 'reminders_v3',
    completion: 'completion_v3',
    morning: 'nudges_v3',
    evening: 'nudges_v3',
    overdue: 'overdue_v3',
  };
  return {
    channelId: `${baseMap[kind]}_${soundKey}`,
    soundFile,
  };
}

const isExpoGo =
  isRunningInExpoGo() || Constants.executionEnvironment === 'storeClient';

function getNotificationsAPI(): typeof NotificationsType | null {
  if (isExpoGo && Platform.OS === 'android') {
    return null;
  }
  try {
    return require('expo-notifications');
  } catch {
    return null;
  }
}

export const Notifications = getNotificationsAPI();

/**
 * A todo has an explicit deadline ONLY when dueDate carries a real clock time
 * (not a date-only midnight 00:00:00 placeholder).
 */
export function hasExplicitDeadline(todo: any): boolean {
  if (!todo || typeof todo.dueDate !== 'number' || !Number.isFinite(todo.dueDate)) {
    return false;
  }
  return isExplicitClockTime(todo.dueDate);
}

export function computeRepeatOccurrence(
  firstMs: number,
  period: RepeatPeriod,
  index: number
): number {
  if (period === 'none' || index <= 0) return firstMs;
  const d = new Date(firstMs);
  switch (period) {
    case 'hourly':
      return firstMs + index * 3600000;
    case 'daily':
      return firstMs + index * 86400000;
    case 'weekly':
      return firstMs + index * 7 * 86400000;
    case 'monthly': {
      const day = d.getDate();
      const target = new Date(
        d.getFullYear(),
        d.getMonth() + index,
        1,
        d.getHours(),
        d.getMinutes(),
        0,
        0
      );
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      target.setDate(Math.min(day, lastDay));
      return target.getTime();
    }
    case 'yearly': {
      const target = new Date(
        d.getFullYear() + index,
        d.getMonth(),
        1,
        d.getHours(),
        d.getMinutes(),
        0,
        0
      );
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      target.setDate(Math.min(d.getDate(), lastDay));
      return target.getTime();
    }
    default:
      return firstMs;
  }
}

export function computeRepeatEnd(firstMs: number, period: RepeatPeriod, count: number): number {
  if (period === 'none' || !count || count <= 1) return firstMs;
  return computeRepeatOccurrence(firstMs, period, count - 1);
}

const clampRepeatCount = (count: number) =>
  Math.max(1, Math.min(MAX_REPEAT_COUNT, Math.floor(count) || 1));

function getDict(language: string): any {
  return translations[language === 'ar' ? 'ar' : 'en'] || translations.en;
}

let initializedChannelSet = new Set<string>();
let legacyPurged = false;

/**
 * Create all v3 channels (respecting DND — NO bypassDnd abuse) with the
 * active sound key embedded in each channel ID.
 */
export async function ensureNotificationChannels(forceRefresh = false): Promise<void> {
  if (Platform.OS !== 'android' || !Notifications) return;

  if (!legacyPurged) {
    legacyPurged = true;
    for (const legacy of LEGACY_CHANNELS) {
      await Notifications.deleteNotificationChannelAsync(legacy).catch(() => {});
      await deleteNotifeeChannel(legacy).catch(() => {});
    }
  }

  // Silent ongoing channel for the active timer chronometer (Tier 2).
  if (forceRefresh || !initializedChannelSet.has(ACTIVE_TIMER_CHANNEL_ID)) {
    await Notifications.setNotificationChannelAsync(ACTIVE_TIMER_CHANNEL_ID, {
      name: 'Active Timer',
      importance: Notifications.AndroidImportance.LOW,
      sound: null,
      enableVibrate: false,
      enableLights: false,
      bypassDnd: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    } as any).catch(() => {});
    await ensureNotifeeChannel({
      id: ACTIVE_TIMER_CHANNEL_ID,
      name: 'Active Timer',
      importance: 'low',
      vibration: false,
      lights: false,
    });
    initializedChannelSet.add(ACTIVE_TIMER_CHANNEL_ID);
  }

  const defs: {
    kind: NotificationKind;
    name: string;
    importance: 'default' | 'high';
    vibrationPattern: number[];
    lightColor: string;
  }[] = [
    {
      kind: 'task',
      name: 'Task Timers',
      importance: 'high',
      vibrationPattern: [0, 350, 150, 350],
      lightColor: '#5E5CE6',
    },
    {
      kind: 'subtask',
      name: 'Subtask Timers',
      importance: 'default',
      vibrationPattern: [0, 250, 120, 250],
      lightColor: '#8B5CF6',
    },
    {
      kind: 'reminder',
      name: 'Reminders',
      importance: 'high',
      vibrationPattern: [0, 300, 150, 300],
      lightColor: '#F59E0B',
    },
    {
      kind: 'completion',
      name: 'Completions',
      importance: 'default',
      vibrationPattern: [0, 180, 100, 180],
      lightColor: '#22C55E',
    },
    {
      kind: 'morning',
      name: 'Smart Daily Nudges',
      importance: 'default',
      vibrationPattern: [0, 160],
      lightColor: '#5E5CE6',
    },
    {
      kind: 'overdue',
      name: 'Overdue Alerts',
      importance: 'high',
      vibrationPattern: [0, 320, 160, 320],
      lightColor: '#EF4444',
    },
  ];

  for (const def of defs) {
    const { channelId, soundFile } = await resolveChannelId(def.kind);
    if (!forceRefresh && initializedChannelSet.has(channelId)) continue;

    const expoImportance =
      def.importance === 'high'
        ? Notifications.AndroidImportance.HIGH
        : Notifications.AndroidImportance.DEFAULT;

    await Notifications.setNotificationChannelAsync(channelId, {
      name: def.name,
      importance: expoImportance,
      sound: androidSound(soundFile),
      enableVibrate: true,
      vibrationPattern: def.vibrationPattern,
      lightColor: def.lightColor,
      enableLights: true,
      bypassDnd: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    } as any).catch(() => {});

    await ensureNotifeeChannel({
      id: channelId,
      name: def.name,
      importance: def.importance,
      sound: androidSound(soundFile),
      vibration: true,
      vibrationPattern: def.vibrationPattern,
      lightColor: def.lightColor,
      lights: true,
    });

    initializedChannelSet.add(channelId);
  }
}

export async function updateNotificationSoundPreference(_soundFile: any): Promise<void> {
  if (Platform.OS !== 'android') return;
  initializedChannelSet = new Set<string>();
  await ensureNotificationChannels(true);
}

export async function cleanupLegacyScheduledNotifications(): Promise<void> {
  if (!Notifications) return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const item of scheduled) {
      const id = item?.identifier || '';
      const channelId = (item?.trigger as any)?.channelId;
      if (
        (channelId && LEGACY_CHANNELS.includes(channelId)) ||
        id === getMorningNotificationId() ||
        id === getEveningNotificationId() ||
        id === 'spongy-persistent-companion'
      ) {
        await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
      }
    }
    await Notifications.dismissNotificationAsync?.('spongy-persistent-companion').catch(() => {});
  } catch {}
}

export async function clearAppBadge(): Promise<void> {
  if (!Notifications?.setBadgeCountAsync) return;
  try {
    await Notifications.setBadgeCountAsync(0);
  } catch {}
}

export async function resetNotificationsForAccountSwitch(
  oldUserId?: string | null
): Promise<void> {
  stopIosLiveActivity();
  await cancelAllNotifeeNotifications();
  if (Notifications) {
    await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    await Notifications.dismissAllNotificationsAsync?.().catch(() => {});
    await clearAppBadge();
  }
  await clearAccountNotificationStorage(oldUserId);
}

/**
 * Enforce the rolling local notification budget (MAX_LOCAL_SLOTS).
 * Drops the farthest-out reminder slots first so timers and imminent
 * deadlines always keep their OS slots on iOS and OEM Android devices.
 */
export async function enforceLocalNotificationBudget(): Promise<void> {
  if (!Notifications) return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    if (!scheduled || scheduled.length <= MAX_LOCAL_SLOTS) return;

    const getTriggerMs = (item: any): number => {
      const tr = item?.trigger;
      if (!tr) return 0;
      if (typeof tr.value === 'number') return tr.value;
      if (typeof tr.date === 'number') return tr.date;
      if (tr.date instanceof Date) return tr.date.getTime();
      if (typeof tr.seconds === 'number') return Date.now() + tr.seconds * 1000;
      return Number.MAX_SAFE_INTEGER;
    };

    const prioritized = [...scheduled].sort((a, b) => {
      const aIsTimer = a.identifier?.startsWith('timer_') ? 0 : 1;
      const bIsTimer = b.identifier?.startsWith('timer_') ? 0 : 1;
      if (aIsTimer !== bIsTimer) return aIsTimer - bIsTimer;
      return getTriggerMs(a) - getTriggerMs(b);
    });

    const toDrop = prioritized.slice(MAX_LOCAL_SLOTS);
    for (const item of toDrop) {
      if (item?.identifier) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => {});
      }
    }
  } catch {}
}

export async function registerNotificationCategories(language: string = 'en'): Promise<void> {
  if (Platform.OS === 'web' || !Notifications?.setNotificationCategoryAsync) return;
  const t = getDict(language);
  const isAr = language === 'ar';

  try {
    await Notifications.setNotificationCategoryAsync(NOTIFICATION_CATEGORIES.TIMER_ACTIVE, [
      { identifier: TIMER_ACTIONS.PAUSE, buttonTitle: t.pause || (isAr ? 'إيقاف مؤقت' : 'Pause') },
      { identifier: TIMER_ACTIONS.DONE, buttonTitle: t.done || (isAr ? 'تم' : 'Done') },
      { identifier: TIMER_ACTIONS.ADD_5M, buttonTitle: isAr ? '+٥ د' : '+5m' },
    ]);

    await Notifications.setNotificationCategoryAsync(NOTIFICATION_CATEGORIES.TIMER_COMPLETED, [
      { identifier: TIMER_ACTIONS.DONE, buttonTitle: t.done || (isAr ? 'تم' : 'Done') },
      { identifier: TIMER_ACTIONS.ADD_5M, buttonTitle: isAr ? '+٥ د' : '+5m' },
      {
        identifier: TIMER_ACTIONS.RESET,
        buttonTitle: t.reset || (isAr ? 'إعادة ضبط' : 'Reset'),
        options: { isDestructive: true },
      },
    ]);

    await Notifications.setNotificationCategoryAsync(
      NOTIFICATION_CATEGORIES.REMINDER_ACTIONABLE,
      [
        { identifier: REMINDER_ACTIONS.DONE, buttonTitle: t.done || (isAr ? 'تم' : 'Done') },
        {
          identifier: REMINDER_ACTIONS.START_FOCUS,
          buttonTitle: isAr ? 'ابدأ التركيز' : 'Start Focus',
        },
        {
          identifier: REMINDER_ACTIONS.SNOOZE_15M,
          buttonTitle: isAr ? 'تأجيل ١٥ د' : 'Snooze 15m',
        },
      ]
    );

    await Notifications.setNotificationCategoryAsync(NOTIFICATION_CATEGORIES.RUNAWAY_TIMER, [
      {
        identifier: RUNAWAY_ACTIONS.STILL_GOING,
        buttonTitle: isAr ? 'لا زلت أعمل' : 'Still Going',
      },
      {
        identifier: RUNAWAY_ACTIONS.WRAP_UP,
        buttonTitle: isAr ? 'إنهاء' : 'Wrap Up',
      },
    ]);
  } catch {}
}

// Foreground-aware notification handler: avoids slamming OS banners over
// the user's screen while actively using Nizam.
if (Notifications) {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const prefs = getCachedNotificationPrefs();
        if (!prefs.enabled) {
          return {
            shouldShowAlert: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
            shouldShowBanner: false,
            shouldShowList: false,
          } as any;
        }

        const data = (notification?.request?.content?.data || {}) as unknown as TimerNotificationData;
        const tier = data.tier;
        const isForeground = AppState.currentState === 'active';

        if (tier === 'live_timer') {
          return {
            shouldShowAlert: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
            shouldShowBanner: false,
            shouldShowList: true,
          } as any;
        }

        if (isForeground) {
          const title = notification?.request?.content?.title;
          const body = notification?.request?.content?.body;
          const dedupeKey = buildNotificationDedupeKey(
            data.kind,
            data.taskId,
            data.dueDate,
            Date.now()
          );
          if (
            data.taskId &&
            shouldSuppressDuplicateForeground(foregroundSeenNotifications, dedupeKey, Date.now())
          ) {
            return {
              shouldShowAlert: false,
              shouldPlaySound: false,
              shouldSetBadge: false,
              shouldShowBanner: false,
              shouldShowList: false,
            } as any;
          }
          if (title) {
            showNotificationToast({
              title,
              body: body || undefined,
              tone:
                tier === 'critical'
                  ? 'timer'
                  : data.kind === 'overdue'
                  ? 'warning'
                  : 'info',
              taskId: data.taskId,
              route: data.route,
            });
          }
          // Let timer completion and scheduled start alerts play sound gently in foreground without blocking OS banner.
          return {
            shouldShowAlert: false,
            shouldPlaySound:
              data.kind === 'timer_done' ||
              data.kind === 'subtask_done' ||
              data.kind === 'deadline',
            shouldSetBadge: false,
            shouldShowBanner: false,
            shouldShowList: false,
          } as any;
        }

        return {
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
          shouldShowBanner: true,
          shouldShowList: true,
        } as any;
      },
    });
  } catch {}
}

export async function requestPermissionsAsync(): Promise<boolean> {
  if (!Notifications) return false;

  try {
    await ensureNotificationChannels();

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync({
        ios: {
          allowAlert: true,
          allowBadge: true,
          allowSound: true,
        },
      });
      finalStatus = status;
    }

    if (finalStatus === 'granted') {
      await ensureNotificationChannels();
    }

    return finalStatus === 'granted';
  } catch {
    return false;
  }
}

export async function scheduleTimerCompletion(
  taskId: string,
  text: string,
  durationMs: number,
  isSubtask = false,
  language: string = 'en'
): Promise<string> {
  const prefs = getCachedNotificationPrefs();
  if (!Notifications || !taskId || !prefs.enabled || !prefs.timers) return '';

  const t = getDict(language);
  const isAr = language === 'ar';

  try {
    const kind: NotificationKind = isSubtask ? 'subtask' : 'task';
    const { channelId, soundFile } = await resolveChannelId(kind);
    await ensureNotificationChannels();
    const identifier = getTimerNotificationId(taskId);
    const triggerDate = new Date(Date.now() + Math.max(1000, durationMs));

    const title = isSubtask
      ? t.notifSubtaskTitle || (isAr ? 'اكتملت المهمة الفرعية' : 'Subtask finished')
      : t.notifTaskTitle || (isAr ? 'انتهى المؤقت' : 'Timer complete');
    const body = isAr
      ? `${isSubtask ? 'تم إنهاء' : 'انتهى الوقت المخصص لـ'} "${text}"`
      : `${isSubtask ? 'Finished step:' : 'Time is up for'} ${text}`;

    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title,
        body,
        sound: iosSound(soundFile),
        priority: Notifications.AndroidNotificationPriority?.HIGH,
        categoryIdentifier: NOTIFICATION_CATEGORIES.TIMER_COMPLETED,
        data: {
          taskId,
          durationMinutes: Math.round(durationMs / 60000),
          tier: 'critical',
          kind: isSubtask ? 'subtask_done' : 'timer_done',
          route: '/(tabs)',
          title: text,
        } as TimerNotificationData,
      } as any,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
        channelId,
      } as any,
    });
    await enforceLocalNotificationBudget();
    return identifier;
  } catch {
    return '';
  }
}

export async function syncActiveTimerLiveSurface(
  todo: {
    _id: string;
    text: string;
    status: string;
    timerStartTime?: number;
    timerDuration?: number;
    timerDirection?: string;
    timeLeftAtPause?: number;
    projectName?: string;
  } | null,
  language: string = 'en'
): Promise<void> {
  const prefs = getCachedNotificationPrefs();
  const isAr = language === 'ar';

  if (!todo || !prefs.enabled || !prefs.timers) {
    stopIosLiveActivity();
    await dismissActiveTimerNotifee();
    if (Notifications) {
      await Notifications.dismissNotificationAsync?.(getActiveTimerNotificationId()).catch(
        () => {}
      );
    }
    return;
  }

  const isRunning = todo.status === 'in_progress' && typeof todo.timerStartTime === 'number';
  const isPaused = todo.status === 'paused';
  if (!isRunning && !isPaused) {
    stopIosLiveActivity();
    await dismissActiveTimerNotifee();
    return;
  }

  const isCountdown =
    todo.timerDirection !== 'up' &&
    typeof todo.timerDuration === 'number' &&
    todo.timerDuration > 0;
  const startMs = todo.timerStartTime || Date.now();
  const endMs = isCountdown && isRunning ? startMs + todo.timerDuration! : undefined;
  const elapsedMs = isRunning ? Math.max(0, Date.now() - startMs) : 0;
  const timestampMs = isCountdown && endMs ? endMs : startMs;

  const subtitle = isPaused
    ? isAr
      ? 'مؤقت متوقف'
      : 'Timer paused'
    : todo.projectName
    ? `${todo.projectName} · ${isCountdown ? (isAr ? 'تنازلي' : 'Countdown') : isAr ? 'تصاعدي' : 'Stopwatch'}`
    : isCountdown
    ? isAr
      ? 'جلسة تركيز جارية'
      : 'Focus session running'
    : isAr
    ? 'مؤقت تصاعدي جارٍ'
    : 'Stopwatch running';

  // iOS Live Activity / Dynamic Island
  if (Platform.OS === 'ios') {
    syncIosLiveActivity({
      taskId: todo._id,
      title: todo.text,
      subtitle,
      startedAtMs: startMs,
      endAtMs: endMs,
      direction: isCountdown ? 'down' : 'up',
      paused: isPaused,
    });
    return;
  }

  // Android Notifee Native Chronometer + Action Controls
  if (Platform.OS === 'android' && isNotifeeAvailable()) {
    await ensureNotificationChannels();
    await displayActiveTimerNotifee({
      taskId: todo._id,
      title: todo.text,
      subtitle,
      channelId: ACTIVE_TIMER_CHANNEL_ID,
      direction: isCountdown ? 'down' : 'up',
      timestampMs,
      paused: isPaused,
      ...(isCountdown && todo.timerDuration
        ? {
            progressMax: Math.round(todo.timerDuration / 1000),
            progressCurrent: isPaused
              ? Math.round(Math.max(0, todo.timerDuration - (todo.timeLeftAtPause || 0)) / 1000)
              : Math.round(elapsedMs / 1000),
          }
        : {}),
      actions: [
        isPaused
          ? { id: TIMER_ACTIONS.RESUME, title: isAr ? 'استئناف' : 'Resume' }
          : { id: TIMER_ACTIONS.PAUSE, title: isAr ? 'إيقاف مؤقت' : 'Pause' },
        { id: TIMER_ACTIONS.DONE, title: isAr ? 'تم' : 'Done' },
        ...(isCountdown ? [{ id: TIMER_ACTIONS.ADD_5M, title: isAr ? '+٥ د' : '+5m' }] : []),
      ],
      data: {
        taskId: todo._id,
        title: todo.text,
        route: '/(tabs)',
      },
    });
    return;
  }

  // Graceful fallback when Notifee isn't compiled into the dev client yet:
  // still gives real interactive TIMER_ACTIVE buttons on the silent channel.
  if (Notifications) {
    await ensureNotificationChannels();
    await Notifications.scheduleNotificationAsync({
      identifier: getActiveTimerNotificationId(),
      content: {
        title: todo.text,
        body: subtitle,
        sticky: Platform.OS === 'android',
        sound: false,
        categoryIdentifier: NOTIFICATION_CATEGORIES.TIMER_ACTIVE,
        priority: Notifications.AndroidNotificationPriority?.LOW,
        data: {
          taskId: todo._id,
          tier: 'live_timer',
          kind: 'active_timer',
          route: '/(tabs)',
          title: todo.text,
        } as TimerNotificationData,
      } as any,
      trigger:
        Platform.OS === 'android'
          ? ({ channelId: ACTIVE_TIMER_CHANNEL_ID } as any)
          : null,
    }).catch(() => {});
  }
}

export async function updateTimerNotificationText(
  taskId: string,
  newText: string,
  isSubtask = false,
  language: string = 'en'
): Promise<void> {
  if (!Notifications || !taskId) return;
  const identifier = getTimerNotificationId(taskId);
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
    const existing = scheduled.find((n) => n.identifier === identifier);
    if (existing) {
      const isAr = language === 'ar';
      await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => {});
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          ...existing.content,
          body: isAr
            ? `${isSubtask ? 'تم إنهاء' : 'انتهى الوقت المخصص لـ'} "${newText}"`
            : `${isSubtask ? 'Finished step:' : 'Time is up for'} ${newText}`,
        } as any,
        trigger: existing.trigger as any,
      });
    }
  } catch {}
}

export async function cancelTaskNotification(taskId: string): Promise<void> {
  if (!taskId) return;
  try {
    const identifier = getTimerNotificationId(taskId);
    if (Notifications) {
      await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => {});
      await Notifications.dismissNotificationAsync?.(identifier).catch(() => {});
    }
    await dismissNotifeeById(identifier);
  } catch {}
}

export async function cancelScheduledReminderSeries(taskId: string): Promise<void> {
  if (!Notifications || !taskId) return;
  try {
    const prefix = `reminder_${taskId}_`;
    const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
    for (const item of scheduled) {
      const identifier = item?.identifier;
      if (typeof identifier !== 'string') continue;
      if (identifier.startsWith(prefix) || identifier === `reminder_${taskId}`) {
        await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => {});
      }
    }
  } catch {}
}

export async function scheduleReminderNotification(
  title: string,
  dueDateMs: number,
  language: string = 'en',
  taskId?: string,
  replaceSeries: boolean = false
): Promise<string> {
  const prefs = getCachedNotificationPrefs();
  if (!Notifications || !prefs.enabled || !prefs.reminders) return '';

  const t = getDict(language);
  const isAr = language === 'ar';

  try {
    const { channelId, soundFile } = await resolveChannelId('reminder');
    await ensureNotificationChannels();
    const now = Date.now();
    if (dueDateMs < now - 10_000) return '';
    if (taskId && replaceSeries) {
      await cancelScheduledReminderSeries(taskId);
    }
    const triggerDate = dueDateMs <= now ? new Date(now + 1500) : new Date(dueDateMs);
    const identifier = taskId ? getReminderNotificationId(taskId, dueDateMs) : undefined;

    const id = await Notifications.scheduleNotificationAsync({
      ...(identifier ? { identifier } : {}),
      content: {
        title: t.reminderNotifTitle || (isAr ? 'تذكير' : 'Reminder'),
        body: title,
        sound: iosSound(soundFile),
        priority: Notifications.AndroidNotificationPriority?.HIGH,
        categoryIdentifier: NOTIFICATION_CATEGORIES.REMINDER_ACTIONABLE,
        autoDismiss: true,
        data: {
          taskId: taskId || '',
          dueDate: dueDateMs,
          tier: 'critical',
          kind: 'reminder',
          route: '/(tabs)/notes',
          title,
        } as TimerNotificationData,
      } as any,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
        channelId,
      } as any,
    });
    await enforceLocalNotificationBudget();
    return id;
  } catch {
    return '';
  }
}

export async function scheduleRepeatingReminder(
  taskId: string,
  title: string,
  firstOccurrenceMs: number,
  repeatPeriod: RepeatPeriod = 'none',
  repeatCount: number = 1,
  language: string = 'en'
): Promise<number> {
  const prefs = getCachedNotificationPrefs();
  if (!Notifications || !prefs.enabled || !prefs.reminders || repeatPeriod === 'none') return 0;

  const t = getDict(language);
  const isAr = language === 'ar';
  // Keep repeating occurrences bounded so we never exhaust iOS's 64-slot limit.
  const maxOccurrences = Math.min(clampRepeatCount(repeatCount) + 1, 12);
  const now = Date.now();

  try {
    const { channelId, soundFile } = await resolveChannelId('reminder');
    await ensureNotificationChannels();
    // Always clear any stale scheduled occurrences (including pre-migration ms-keyed IDs)
    // before writing the updated repeating series so an hourly reminder never fires twice.
    await cancelScheduledReminderSeries(taskId);

    let scheduled = 0;
    let idx = 0;
    while (scheduled < maxOccurrences && idx < 400) {
      const occurrence = computeRepeatOccurrence(firstOccurrenceMs, repeatPeriod, idx);
      idx++;
      let triggerDate = new Date(occurrence);
      if (occurrence <= now) {
        if (scheduled === 0 && idx === 1 && occurrence >= now - 10_000) {
          triggerDate = new Date(now + 1500);
        } else {
          continue;
        }
      }

      await Notifications.scheduleNotificationAsync({
        identifier: getReminderNotificationId(taskId, occurrence),
        content: {
          title: t.reminderNotifTitle || (isAr ? 'تذكير' : 'Reminder'),
          body: title,
          sound: iosSound(soundFile),
          priority: Notifications.AndroidNotificationPriority?.HIGH,
          categoryIdentifier: NOTIFICATION_CATEGORIES.REMINDER_ACTIONABLE,
          autoDismiss: true,
          data: {
            taskId,
            dueDate: occurrence,
            tier: 'critical',
            kind: 'reminder',
            route: '/(tabs)/notes',
            title,
          } as TimerNotificationData,
        } as any,
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
          channelId,
        } as any,
      });
      scheduled++;
    }
    await enforceLocalNotificationBudget();
    return scheduled;
  } catch {
    return 0;
  }
}

export async function cancelReminderSeries(taskId: string): Promise<void> {
  if (!Notifications || !taskId) return;
  try {
    const prefix = `reminder_${taskId}_`;
    const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
    for (const item of scheduled) {
      const identifier = item?.identifier;
      if (typeof identifier !== 'string') continue;
      if (identifier.startsWith(prefix) || identifier === `reminder_${taskId}`) {
        await Notifications.cancelScheduledNotificationAsync(identifier).catch(() => {});
      }
    }
    if (Notifications.dismissNotificationAsync) {
      await Notifications.dismissNotificationAsync(`reminder_${taskId}`).catch(() => {});
      const presented = await Notifications.getPresentedNotificationsAsync().catch(() => []);
      for (const item of presented) {
        const id = item?.request?.identifier;
        if (typeof id === 'string' && (id.startsWith(prefix) || id === `reminder_${taskId}`)) {
          await Notifications.dismissNotificationAsync(id).catch(() => {});
        }
      }
    }
  } catch {}
}

export async function dismissAllNotificationsForTask(taskId: string): Promise<void> {
  if (!taskId) return;
  try {
    if (Notifications) {
      await Notifications.dismissNotificationAsync?.(getTimerNotificationId(taskId)).catch(() => {});
      await Notifications.dismissNotificationAsync?.(getDeadlineNotificationId(taskId)).catch(
        () => {}
      );
      await Notifications.dismissNotificationAsync?.(getOverdueNotificationId(taskId)).catch(
        () => {}
      );
      await Notifications.dismissNotificationAsync?.(`completion_${taskId}`).catch(() => {});
      await Notifications.dismissNotificationAsync?.(getRunawayNotificationId(taskId)).catch(
        () => {}
      );
    }
    await dismissNotifeeById(getOverdueNotificationId(taskId));
    await dismissNotifeeById(getRunawayNotificationId(taskId));
    await cancelReminderSeries(taskId);
  } catch {}
}

export async function showTaskCompletedNotification(
  title: string,
  language: string = 'en',
  taskId?: string
): Promise<void> {
  const prefs = getCachedNotificationPrefs();
  if (!prefs.enabled || !prefs.timers) return;
  const isAr = language === 'ar';
  const t = getDict(language);

  // Foreground manual checks stay Tier 4 (subtle in-app toast only).
  if (AppState.currentState === 'active') {
    showNotificationToast({
      title: t.taskCompletedNotifTitle || (isAr ? 'اكتملت المهمة' : 'Task completed'),
      body: title,
      tone: 'success',
      taskId,
      route: '/(tabs)',
    });
    return;
  }

  if (!Notifications) return;
  try {
    const { channelId, soundFile } = await resolveChannelId('completion');
    if (taskId) {
      await Notifications.dismissNotificationAsync?.(getTimerNotificationId(taskId)).catch(() => {});
    }
    await Notifications.scheduleNotificationAsync({
      identifier: taskId ? `completion_${taskId}` : `completion_${Date.now()}`,
      content: {
        title: t.taskCompletedNotifTitle || (isAr ? 'اكتملت المهمة' : 'Task completed'),
        body: title,
        sound: iosSound(soundFile),
        priority: Notifications.AndroidNotificationPriority?.DEFAULT,
        data: {
          taskId: taskId || '',
          tier: 'info',
          kind: 'completion',
          route: '/(tabs)',
          title,
        } as TimerNotificationData,
      } as any,
      trigger: Platform.OS === 'android' ? ({ channelId } as any) : null,
    });
  } catch {}
}

export async function scheduleDeadlineReminder(
  taskId: string,
  title: string,
  dueDateMs: number,
  language: string = 'en',
  durationMs?: number
): Promise<string> {
  const prefs = getCachedNotificationPrefs();
  if (!Notifications || !prefs.enabled || !prefs.reminders) return '';
  if (!isExplicitClockTime(dueDateMs)) return '';

  const t = getDict(language);
  const isAr = language === 'ar';
  const hasDuration = typeof durationMs === 'number' && durationMs > 0;
  let durLabel = '';
  if (hasDuration) {
    const mins = Math.round(durationMs / 60000);
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    durLabel = isAr
      ? h > 0
        ? m > 0
          ? `${h}س ${m}د`
          : `${h}س`
        : `${m}د`
      : h > 0
      ? m > 0
        ? `${h}h ${m}m`
        : `${h}h`
      : `${m}m`;
  }

  try {
    const now = Date.now();
    if (dueDateMs <= now) return '';
    const { channelId, soundFile } = await resolveChannelId('overdue');
    await ensureNotificationChannels();

    const notifTitle = hasDuration
      ? isAr
        ? 'حان وقت البدء'
        : 'Time to start'
      : t.deadlineNotifTitle || (isAr ? 'حان الموعد النهائي' : 'Due now');
    const notifBody = durLabel ? `${title} · ${durLabel}` : title;

    const id = await Notifications.scheduleNotificationAsync({
      identifier: getDeadlineNotificationId(taskId),
      content: {
        title: notifTitle,
        body: notifBody,
        sound: iosSound(soundFile),
        priority: Notifications.AndroidNotificationPriority?.HIGH,
        categoryIdentifier: NOTIFICATION_CATEGORIES.REMINDER_ACTIONABLE,
        data: {
          taskId,
          dueDate: dueDateMs,
          tier: 'critical',
          kind: 'deadline',
          route: '/(tabs)',
          title,
        } as TimerNotificationData,
      } as any,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(dueDateMs),
        channelId,
      } as any,
    });
    await enforceLocalNotificationBudget();
    return id;
  } catch {
    return '';
  }
}

export async function cancelDeadlineReminder(taskId: string): Promise<void> {
  if (!Notifications || !taskId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(getDeadlineNotificationId(taskId)).catch(
      () => {}
    );
  } catch {}
}

export async function showOverdueNudge(
  title: string,
  language: string = 'en',
  taskId?: string
): Promise<void> {
  const prefs = getCachedNotificationPrefs();
  if (!prefs.enabled || !prefs.reminders) return;
  const t = getDict(language);
  const isAr = language === 'ar';

  if (AppState.currentState === 'active') {
    showNotificationToast({
      title: t.overdueNotifTitle || (isAr ? 'مهمة متأخرة' : 'Past due'),
      body: title,
      tone: 'warning',
      taskId,
      route: '/(tabs)',
    });
    return;
  }

  const { channelId, soundFile } = await resolveChannelId('overdue');
  await ensureNotificationChannels();

  if (Platform.OS === 'android' && isNotifeeAvailable()) {
    const ok = await displayRichNotificationNotifee({
      id: taskId ? getOverdueNotificationId(taskId) : `overdue_${Date.now()}`,
      title: t.overdueNotifTitle || (isAr ? 'مهمة متأخرة' : 'Past due'),
      body: title,
      bigText: isAr
        ? `تجاوزت المهمة "${title}" موعدها المحدد. يمكنك إنجازها الآن أو البدء بها أو تأجيلها.`
        : `"${title}" passed its scheduled time. Mark it done, start focusing, or snooze 15m.`,
      subtitle: isAr ? 'الموعد النهائي' : 'Deadline',
      channelId,
      sound: androidSound(soundFile),
      actions: [
        { id: REMINDER_ACTIONS.DONE, title: isAr ? 'تم' : 'Done' },
        { id: REMINDER_ACTIONS.START_FOCUS, title: isAr ? 'ابدأ' : 'Start Focus' },
        { id: REMINDER_ACTIONS.SNOOZE_15M, title: isAr ? 'تأجيل ١٥ د' : 'Snooze 15m' },
      ],
      data: {
        taskId: taskId || '',
        tier: 'critical',
        kind: 'overdue',
        route: '/(tabs)',
        title,
      },
    });
    if (ok) return;
  }

  if (!Notifications) return;
  try {
    await Notifications.scheduleNotificationAsync({
      identifier: taskId ? getOverdueNotificationId(taskId) : undefined,
      content: {
        title: t.overdueNotifTitle || (isAr ? 'مهمة متأخرة' : 'Past due'),
        body: title,
        sound: iosSound(soundFile),
        priority: Notifications.AndroidNotificationPriority?.HIGH,
        categoryIdentifier: NOTIFICATION_CATEGORIES.REMINDER_ACTIONABLE,
        data: {
          taskId: taskId || '',
          tier: 'critical',
          kind: 'overdue',
          route: '/(tabs)',
          title,
        } as TimerNotificationData,
      } as any,
      trigger: Platform.OS === 'android' ? ({ channelId } as any) : null,
    });
  } catch {}
}

/**
 * Bundle multiple overdue tasks into a single calm InboxStyle digest instead
 * of spamming N separate banners.
 */
export async function showOverdueDigest(
  tasks: { id: string; title: string }[],
  language: string = 'en'
): Promise<void> {
  if (tasks.length === 0) return;
  if (tasks.length === 1) {
    await showOverdueNudge(tasks[0].title, language, tasks[0].id);
    return;
  }

  const prefs = getCachedNotificationPrefs();
  if (!prefs.enabled || !prefs.reminders) return;
  const isAr = language === 'ar';
  const title = isAr
    ? `${tasks.length} مهام تجاوزت موعدها`
    : `${tasks.length} tasks past due`;
  const body = tasks
    .slice(0, 3)
    .map((x) => x.title)
    .join(' · ');

  if (AppState.currentState === 'active') {
    showNotificationToast({ title, body, tone: 'warning', route: '/(tabs)' });
    return;
  }

  const { channelId, soundFile } = await resolveChannelId('overdue');
  await ensureNotificationChannels();

  if (Platform.OS === 'android' && isNotifeeAvailable()) {
    const ok = await displayRichNotificationNotifee({
      id: NOTIFEE_OVERDUE_DIGEST_ID,
      title,
      body,
      subtitle: isAr ? 'ملخص المواعيد' : 'Due digest',
      inboxLines: tasks.slice(0, 6).map((x) => `• ${x.title}`),
      summaryText: isAr ? 'افتح لتحديد الأولويات' : 'Open to prioritize',
      channelId,
      sound: androidSound(soundFile),
      data: { tier: 'nudge', kind: 'overdue_digest', route: '/(tabs)' },
    });
    if (ok) return;
  }

  if (!Notifications) return;
  await Notifications.scheduleNotificationAsync({
    identifier: NOTIFEE_OVERDUE_DIGEST_ID,
    content: {
      title,
      body,
      sound: iosSound(soundFile),
      priority: Notifications.AndroidNotificationPriority?.DEFAULT,
      data: { tier: 'nudge', kind: 'overdue_digest', route: '/(tabs)' },
    } as any,
    trigger: Platform.OS === 'android' ? ({ channelId } as any) : null,
  }).catch(() => {});
}

export async function showRunawayTimerCheckIn(
  taskId: string,
  title: string,
  elapsedHours: number,
  language: string = 'en'
): Promise<void> {
  const prefs = getCachedNotificationPrefs();
  if (!prefs.enabled || !prefs.timers) return;
  const isAr = language === 'ar';
  const roundedHrs = Math.max(1, Math.round(elapsedHours * 10) / 10);
  const notifTitle = isAr ? 'هل لا زلت تعمل؟' : 'Still working on this?';
  const body = isAr
    ? `مؤقت "${title}" يعمل منذ ${roundedHrs} ساعة.`
    : `"${title}" has been running for ${roundedHrs}h.`;

  if (AppState.currentState === 'active') {
    showNotificationToast({
      title: notifTitle,
      body,
      tone: 'timer',
      taskId,
      route: '/(tabs)',
    });
    return;
  }

  const { channelId, soundFile } = await resolveChannelId('task');
  await ensureNotificationChannels();

  if (Platform.OS === 'android' && isNotifeeAvailable()) {
    const ok = await displayRichNotificationNotifee({
      id: getRunawayNotificationId(taskId),
      title: notifTitle,
      body,
      bigText: body,
      subtitle: isAr ? 'مراقبة المؤقت' : 'Timer check-in',
      channelId,
      sound: androidSound(soundFile),
      actions: [
        { id: RUNAWAY_ACTIONS.STILL_GOING, title: isAr ? 'لا زلت أعمل' : 'Still Going' },
        { id: RUNAWAY_ACTIONS.WRAP_UP, title: isAr ? 'إنهاء' : 'Wrap Up' },
      ],
      data: {
        taskId,
        tier: 'nudge',
        kind: 'runaway_timer',
        route: '/(tabs)',
        title,
      },
    });
    if (ok) return;
  }

  if (!Notifications) return;
  await Notifications.scheduleNotificationAsync({
    identifier: getRunawayNotificationId(taskId),
    content: {
      title: notifTitle,
      body,
      sound: iosSound(soundFile),
      categoryIdentifier: NOTIFICATION_CATEGORIES.RUNAWAY_TIMER,
      data: {
        taskId,
        tier: 'nudge',
        kind: 'runaway_timer',
        route: '/(tabs)',
        title,
      } as TimerNotificationData,
    } as any,
    trigger: Platform.OS === 'android' ? ({ channelId } as any) : null,
  }).catch(() => {});
}

/**
 * Local adaptive nudge (replaces static 9 AM / 8 PM DAILY loops).
 * Scheduled as a single DATE trigger at the user's learned peak hour.
 */
export async function scheduleAdaptiveLocalNudge(opts: {
  slot: string;
  triggerAtMs: number;
  title: string;
  body: string;
  kind?: string;
}): Promise<void> {
  const prefs = getCachedNotificationPrefs();
  if (!Notifications || !prefs.enabled || !prefs.dailyNudges) return;
  if (opts.triggerAtMs <= Date.now() + 30000) return;

  try {
    const { channelId, soundFile } = await resolveChannelId('morning');
    await ensureNotificationChannels();

    await Notifications.scheduleNotificationAsync({
      identifier: getAdaptiveNudgeId(opts.slot),
      content: {
        title: opts.title,
        body: opts.body,
        sound: iosSound(soundFile),
        priority: Notifications.AndroidNotificationPriority?.DEFAULT,
        data: {
          tier: 'nudge',
          kind: opts.kind || 'adaptive_nudge',
          route: '/(tabs)',
        } as TimerNotificationData,
      } as any,
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(opts.triggerAtMs),
        channelId,
      } as any,
    });
    await enforceLocalNotificationBudget();
  } catch {}
}

export async function cancelStaticDailyReminders(): Promise<void> {
  if (!Notifications) return;
  await Notifications.cancelScheduledNotificationAsync(getMorningNotificationId()).catch(() => {});
  await Notifications.cancelScheduledNotificationAsync(getEveningNotificationId()).catch(() => {});
  await Notifications.cancelScheduledNotificationAsync(getAdaptiveNudgeId('peak')).catch(() => {});
  await Notifications.cancelScheduledNotificationAsync(getAdaptiveNudgeId('evening')).catch(
    () => {}
  );
}

/** Kept as safe no-ops for backward compatibility while callers migrate. */
export async function scheduleMorningReminder(_todos: any[], _language: string = 'en') {
  if (Notifications) {
    await Notifications.cancelScheduledNotificationAsync(getMorningNotificationId()).catch(
      () => {}
    );
  }
}

export async function scheduleEveningReminder(_todos: any[], _language: string = 'en') {
  if (Notifications) {
    await Notifications.cancelScheduledNotificationAsync(getEveningNotificationId()).catch(
      () => {}
    );
  }
}

/** Diagnostics snapshot for the Developer Notification Inspector. */
export async function getNotificationDiagnostics() {
  const scheduled = Notifications
    ? await Notifications.getAllScheduledNotificationsAsync().catch(() => [])
    : [];
  const presented = Notifications?.getPresentedNotificationsAsync
    ? await Notifications.getPresentedNotificationsAsync().catch(() => [])
    : [];
  const perms = Notifications
    ? await Notifications.getPermissionsAsync().catch(() => null)
    : null;
  const channels =
    Notifications && Platform.OS === 'android'
      ? await Notifications.getNotificationChannelsAsync().catch(() => [])
      : [];
  const pushToken = await AsyncStorage.getItem('NIZAM_EXPO_PUSH_TOKEN').catch(() => null);

  return {
    permissionStatus: perms?.status ?? 'unavailable',
    scheduledCount: scheduled.length,
    slotBudget: MAX_LOCAL_SLOTS,
    presentedCount: presented.length,
    channels: (channels || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      importance: c.importance,
      sound: c.sound,
      bypassDnd: c.bypassDnd,
    })),
    scheduled: (scheduled || []).map((s: any) => {
      const tr = s?.trigger;
      let fireAt: number | null = null;
      if (tr && typeof tr.value === 'number') fireAt = tr.value;
      else if (tr && typeof tr.date === 'number') fireAt = tr.date;
      else if (tr && tr.date instanceof Date) fireAt = tr.date.getTime();
      return {
        id: s.identifier,
        title: s.content?.title || '',
        body: s.content?.body || '',
        channelId: tr?.channelId || null,
        fireAt,
      };
    }),
    notifeeAvailable: isNotifeeAvailable(),
    pushToken,
  };
}
