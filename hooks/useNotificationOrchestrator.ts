import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { useMutation, useQuery } from 'convex/react';
import { useRouter } from 'expo-router';
import { api } from '@/convex/_generated/api';
import { getIdMappings, getServerNow, patchTempTodo } from '@/utils/offlineStorage';
import {
  DAY_CUTOFF_HOUR,
  isDayPastCutoff,
  resolveSleepCutoffHour,
  startOfDay,
} from '@/utils/taskDateUtils';
import { getDynamicPrayerTimes } from '@/utils/prayerTimes';
import {
  cancelDeadlineReminder,
  cancelReminderSeries,
  cancelStaticDailyReminders,
  cancelTaskNotification,
  cleanupLegacyScheduledNotifications,
  clearAppBadge,
  ensureNotificationChannels,
  getOverdueNotificationId,
  hasExplicitDeadline,
  Notifications,
  OVERDUE_GRACE_MS,
  registerNotificationCategories,
  requestPermissionsAsync,
  scheduleAdaptiveLocalNudge,
  scheduleDeadlineReminder,
  scheduleReminderNotification,
  scheduleRepeatingReminder,
  scheduleTimerCompletion,
  showOverdueDigest,
  showRunawayTimerCheckIn,
  showTaskCompletedNotification,
  syncActiveTimerLiveSurface,
  type RepeatPeriod,
  type TimerNotificationData,
} from '@/utils/notifications';
import {
  executeNotificationAction,
  RUNAWAY_SNOOZE_PREFIX,
} from '@/utils/notificationActions';
import { BACKGROUND_NOTIFICATION_TASK } from '@/utils/backgroundTask';
import { getNotifee, getNotifeeTypes } from '@/utils/notifeeBridge';
import {
  getCachedNotificationPrefs,
  loadNotificationPrefs,
  subscribeNotificationPrefs,
  syncPrefsFromServer,
} from '@/utils/notificationPreferences';
import { shouldSkipOverdueBecauseHandled } from '@/utils/notificationDedupe';

const apiAny = api as any;
const isTempId = (id: any) => typeof id === 'string' && id.startsWith('temp_');
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;
const PUSH_TOKEN_KEY = 'NIZAM_EXPO_PUSH_TOKEN';
const MIGRATION_FLAG = 'NOTIF_SYSTEM_V3_MIGRATED';

const formatDayKey = (ts: number): string => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
};

const computeSubtaskExtension = (todo: any, subs: any[] | undefined): number => {
  if (!todo?.timerDuration || !Array.isArray(subs) || subs.length === 0) return 0;
  let latestEnd = 0;
  for (const sub of subs) {
    if (!sub || sub.parentId !== todo._id) continue;
    if (sub.status !== 'in_progress') continue;
    if (!sub.timerDuration || sub.timerDirection === 'up' || !sub.timerStartTime) continue;
    latestEnd = Math.max(latestEnd, sub.timerStartTime + sub.timerDuration);
  }
  if (latestEnd <= 0) return 0;
  const parentEnd = todo.timerStartTime + todo.timerDuration;
  return Math.max(0, latestEnd - parentEnd);
};

async function isCurrentlyInPrayerWindow(showPrayerTimes: boolean): Promise<boolean> {
  if (!showPrayerTimes) return false;
  try {
    const now = new Date();
    const nowMs = now.getTime();
    const prayers = await getDynamicPrayerTimes(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );
    if (!Array.isArray(prayers)) return false;
    return prayers.some((p) => {
      const start = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        p.hour,
        p.minute,
        0,
        0
      ).getTime();
      const end = start + Math.max(10, p.duration || 15) * 60000;
      return nowMs >= start - 2 * 60000 && nowMs <= end;
    });
  } catch {
    return false;
  }
}

export interface UseNotificationOrchestratorOptions {
  userId: string | null | undefined;
  language: string;
  notificationsEnabled: boolean;
  user: any | null;
}

/**
 * Single root notification orchestrator for the entire app.
 * Replaces scattered per-tab and per-card notification hooks to eliminate
 * duplicate alerts, account leaks, static daily loops, and OS budget exhaustion.
 */
export function useNotificationOrchestrator({
  userId,
  language,
  notificationsEnabled,
  user,
}: UseNotificationOrchestratorOptions) {
  const router = useRouter();
  const [todayDayKey, setTodayDayKey] = useState(() => formatDayKey(Date.now()));
  const [prefsVersion, setPrefsVersion] = useState(0);
  const [profileNowMs, setProfileNowMs] = useState(() => Date.now());
  const isLocalGuest = typeof userId === 'string' && userId.startsWith('guest_');
  const activeQueryUser = userId && !isLocalGuest ? userId : null;

  const todos = useQuery(
    apiAny.todos.get,
    activeQueryUser ? { userId: activeQueryUser } : 'skip'
  ) as any[] | undefined;

  const linkedChildren = useQuery(
    apiAny.todos.getLinkedChildren,
    activeQueryUser ? { userId: activeQueryUser } : 'skip'
  ) as any[] | undefined;

  const spongySnapshot = useQuery(
    apiAny.spongy.getDaySnapshot,
    activeQueryUser ? { userId: activeQueryUser, dayKey: todayDayKey } : 'skip'
  ) as any | undefined;

  const spongyMemories = useQuery(
    apiAny.spongy.getMemories,
    activeQueryUser ? { userId: activeQueryUser } : 'skip'
  ) as Array<{ key?: string; value?: string }> | undefined;

  const behavioralProfile = useQuery(
    apiAny.notifications?.getBehavioralProfile,
    activeQueryUser
      ? {
          userId: activeQueryUser,
          nowMs: profileNowMs,
          timezoneOffsetMins: new Date().getTimezoneOffset(),
        }
      : 'skip'
  ) as any | undefined;

  const updateStatus = useMutation(api.todos.updateStatus);
  const setTimer = useMutation(api.todos.setTimer);
  const registerPushTokenMut = useMutation(apiAny.notifications?.registerPushToken);
  const heartbeatMut = useMutation(apiAny.notifications?.syncAppActivityHeartbeat);

  const sleepCutoffHour = useMemo(() => {
    const entry = spongyMemories?.find((m) => m.key === 'sleep_cutoff');
    return resolveSleepCutoffHour(entry?.value);
  }, [spongyMemories]);

  const todosRef = useRef(todos);
  const childrenRef = useRef(linkedChildren);
  const languageRef = useRef(language);
  const userIdRef = useRef(userId);
  const sleepCutoffRef = useRef(sleepCutoffHour);
  const appStateRef = useRef(AppState.currentState);
  const reconcileChainRef = useRef(Promise.resolve());
  const scheduledDeadlinesRef = useRef(new Map<string, string>());
  const scheduledTimersRef = useRef(new Map<string, string>());
  const sweptTempIdsRef = useRef(new Set<string>());
  const lastLiveSurfaceSigRef = useRef<string>('');
  const lastNudgeSigRef = useRef<string>('');
  const nudgedSetRef = useRef<Set<string> | null>(null);
  const scheduledDeadlineKeysRef = useRef<Set<string> | null>(null);
  const nudgedUserRef = useRef<string | null>(null);
  const autoDispatchedRef = useRef(new Set<string>());
  const completedNotifiedRef = useRef(new Set<string>());
  const runawayCheckedRef = useRef(new Set<string>());

  todosRef.current = todos;
  childrenRef.current = linkedChildren;
  languageRef.current = language;
  userIdRef.current = userId;
  sleepCutoffRef.current = sleepCutoffHour;

  // Persist language for headless background notification actions.
  useEffect(() => {
    AsyncStorage.setItem('NIZAM_LAST_LANGUAGE', language === 'ar' ? 'ar' : 'en').catch(() => {});
  }, [language]);

  // Reset in-memory caches immediately when switching accounts.
  useEffect(() => {
    scheduledDeadlinesRef.current.clear();
    scheduledTimersRef.current.clear();
    sweptTempIdsRef.current.clear();
    lastLiveSurfaceSigRef.current = '';
    lastNudgeSigRef.current = '';
    nudgedSetRef.current = null;
    scheduledDeadlineKeysRef.current = null;
    nudgedUserRef.current = userId || null;
    autoDispatchedRef.current.clear();
    completedNotifiedRef.current.clear();
    runawayCheckedRef.current.clear();
    loadNotificationPrefs(userId).then(() => setPrefsVersion((v) => v + 1));
  }, [userId]);

  // Sync server notification preferences into the local engine cache.
  useEffect(() => {
    syncPrefsFromServer(notificationsEnabled, user?.notificationPreferences ?? null);
    setPrefsVersion((v) => v + 1);
  }, [notificationsEnabled, user?.notificationPreferences]);

  useEffect(() => {
    return subscribeNotificationPrefs(() => setPrefsVersion((v) => v + 1));
  }, []);

  // One-time bootstrap: channels, legacy cleanup, permissions, background task, push token.
  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      if (!Notifications) return;

      await ensureNotificationChannels().catch(() => {});

      const migrated = await AsyncStorage.getItem(MIGRATION_FLAG).catch(() => null);
      if (!migrated) {
        await cleanupLegacyScheduledNotifications();
        await cancelStaticDailyReminders();
        await AsyncStorage.setItem(MIGRATION_FLAG, '1').catch(() => {});
      }

      const granted = await requestPermissionsAsync();
      await clearAppBadge();

      if (Platform.OS !== 'web' && Notifications.registerTaskAsync) {
        await Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK).catch(() => {});
      }

      if (granted && activeQueryUser && mounted) {
        try {
          const projectId =
            Constants.expoConfig?.extra?.eas?.projectId ||
            Constants.easConfig?.projectId;
          if (projectId && Notifications.getExpoPushTokenAsync) {
            const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
            const token = tokenRes?.data;
            if (token && mounted) {
              await AsyncStorage.setItem(PUSH_TOKEN_KEY, token).catch(() => {});
              const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
              registerPushTokenMut?.({
                userId: activeQueryUser,
                token,
                platform: Platform.OS,
                deviceName: Constants.deviceName || Platform.OS,
                timezoneOffsetMins: new Date().getTimezoneOffset(),
                timezone,
              }).catch(() => {});
            }
          }
        } catch {
          // Simulators / missing FCM config gracefully skip remote push.
        }
      }
    }

    bootstrap();
    return () => {
      mounted = false;
    };
  }, [activeQueryUser]);

  // Keep notification categories localized whenever language changes.
  useEffect(() => {
    registerNotificationCategories(language).catch(() => {});
  }, [language]);

  // Lightweight activity heartbeat so Convex knows not to nudge an active user.
  useEffect(() => {
    if (!activeQueryUser) return;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const sendHeartbeat = () => {
      heartbeatMut?.({
        userId: activeQueryUser,
        timezoneOffsetMins: new Date().getTimezoneOffset(),
        timezone,
      }).catch(() => {});
      setTodayDayKey(formatDayKey(Date.now()));
      setProfileNowMs(Date.now());
    };
    sendHeartbeat();

    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (appStateRef.current?.match(/inactive|background/) && next === 'active') {
        clearAppBadge();
        sendHeartbeat();
      }
      appStateRef.current = next;
    });
    return () => sub.remove();
  }, [activeQueryUser]);

  // Roll todayDayKey across midnight even if the app stays open continuously.
  useEffect(() => {
    const timer = setInterval(() => {
      const key = formatDayKey(Date.now());
      setTodayDayKey((prev) => (prev !== key ? key : prev));
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  // Unified response listener (foreground + cold-start deep linking) + Notifee foreground events.
  useEffect(() => {
    const handleResponse = async (response: any) => {
      if (!response) return;
      const actionId = String(response.actionIdentifier || '');
      const content = response.notification?.request?.content;
      const data = (content?.data || {}) as Partial<TimerNotificationData>;
      const notifId = response.notification?.request?.identifier as string | undefined;

      const isDefaultTap =
        !actionId ||
        actionId === Notifications?.DEFAULT_ACTION_IDENTIFIER ||
        actionId === 'default' ||
        actionId === 'open_task';

      await executeNotificationAction({
        actionId: isDefaultTap ? 'default' : actionId,
        notificationId: notifId,
        data,
        language: languageRef.current,
        userId: userIdRef.current,
      });

      if (isDefaultTap && data?.route) {
        try {
          router.push(data.route as any);
        } catch {}
      }
    };

    const sub = Notifications?.addNotificationResponseReceivedListener?.((resp) => {
      handleResponse(resp);
    });

    Notifications?.getLastNotificationResponseAsync?.()
      .then((last) => {
        if (last) handleResponse(last);
      })
      .catch(() => {});

    let unsubNotifee: (() => void) | undefined;
    if (Platform.OS === 'android') {
      const notifee = getNotifee();
      const types = getNotifeeTypes();
      if (notifee?.onForegroundEvent && types?.EventType) {
        unsubNotifee = notifee.onForegroundEvent(async ({ type, detail }: any) => {
          const actionId = detail?.pressAction?.id;
          const notification = detail?.notification;
          const data = (notification?.data || {}) as Partial<TimerNotificationData>;
          const notificationId = notification?.id as string | undefined;

          if (type === types.EventType.ACTION_PRESS && actionId) {
            await executeNotificationAction({
              actionId: String(actionId),
              notificationId,
              data,
              language: languageRef.current,
              userId: userIdRef.current,
            });
          } else if (type === types.EventType.PRESS && data?.route) {
            await executeNotificationAction({
              actionId: 'default',
              notificationId,
              data,
              language: languageRef.current,
              userId: userIdRef.current,
            });
            try {
              router.push(data.route as any);
            } catch {}
          } else if (type === types.EventType.DISMISSED) {
            await executeNotificationAction({
              actionId: 'dismiss',
              notificationId,
              data,
              language: languageRef.current,
              userId: userIdRef.current,
            });
          }
        });
      }
    }

    return () => {
      sub?.remove?.();
      unsubNotifee?.();
    };
  }, [router]);

  // Deterministic Diff-Reconciler: timers, live surface, reminders, deadlines, overdue digest.
  useEffect(() => {
    if (!userId || !Array.isArray(todos)) return;
    const prefs = getCachedNotificationPrefs();

    const loadAccountNudged = async (): Promise<Set<string>> => {
      if (nudgedSetRef.current && nudgedUserRef.current === userId) {
        return nudgedSetRef.current;
      }
      const key = `OVERDUE_NUDGED_V2_${userId}`;
      try {
        const raw = await AsyncStorage.getItem(key);
        nudgedSetRef.current = new Set<string>(raw ? JSON.parse(raw) : []);
      } catch {
        nudgedSetRef.current = new Set<string>();
      }
      nudgedUserRef.current = userId;
      return nudgedSetRef.current;
    };

    const loadScheduledDeadlineKeys = async (): Promise<Set<string>> => {
      if (scheduledDeadlineKeysRef.current && nudgedUserRef.current === userId) {
        return scheduledDeadlineKeysRef.current;
      }
      const key = `DEADLINE_SCHEDULED_V1_${userId}`;
      try {
        const raw = await AsyncStorage.getItem(key);
        scheduledDeadlineKeysRef.current = new Set<string>(raw ? JSON.parse(raw) : []);
      } catch {
        scheduledDeadlineKeysRef.current = new Set<string>();
      }
      return scheduledDeadlineKeysRef.current;
    };

    const persistAccountNudged = async () => {
      if (!nudgedSetRef.current) return;
      await AsyncStorage.setItem(
        `OVERDUE_NUDGED_V2_${userId}`,
        JSON.stringify(Array.from(nudgedSetRef.current).slice(-200))
      ).catch(() => {});
    };

    const persistScheduledDeadlineKeys = async () => {
      if (!scheduledDeadlineKeysRef.current) return;
      await AsyncStorage.setItem(
        `DEADLINE_SCHEDULED_V1_${userId}`,
        JSON.stringify(Array.from(scheduledDeadlineKeysRef.current).slice(-200))
      ).catch(() => {});
    };

    const runReconcile = async () => {
      const now = getServerNow();
      const allSubs = Array.isArray(linkedChildren) ? linkedChildren : [];

      if (!prefs.enabled) {
        await syncActiveTimerLiveSurface(null, language);
        return;
      }

      // Sweep offline temp IDs that have synced to real Convex IDs.
      let idMap: Record<string, string> = {};
      try {
        idMap = await getIdMappings();
        for (const tempKey of Object.keys(idMap)) {
          if (sweptTempIdsRef.current.has(tempKey)) continue;
          sweptTempIdsRef.current.add(tempKey);
          await cancelReminderSeries(tempKey);
          await cancelTaskNotification(tempKey);
        }
      } catch {}

      // 1. Live Timer Surface (Android Notifee Chronometer / iOS Live Activity)
      const runningTodo = todos.find(
        (t) =>
          t.status === 'in_progress' &&
          typeof t.timerStartTime === 'number' &&
          !isTempId(t._id)
      );
      const liveTodo = runningTodo || null;
      const liveSig = liveTodo
        ? `${liveTodo._id}|${liveTodo.status}|${liveTodo.timerStartTime}|${liveTodo.timerDuration || 0}|${liveTodo.timerDirection || ''}|${liveTodo.text}|${language}|${prefs.timers}`
        : `none|${prefs.timers}`;
      if (liveSig !== lastLiveSurfaceSigRef.current) {
        lastLiveSurfaceSigRef.current = liveSig;
        await syncActiveTimerLiveSurface(
          liveTodo
            ? {
                _id: String(liveTodo._id),
                text: liveTodo.text || 'Focus',
                status: liveTodo.status,
                timerStartTime: liveTodo.timerStartTime,
                timerDuration: liveTodo.timerDuration,
                timerDirection: liveTodo.timerDirection,
                timeLeftAtPause: liveTodo.timeLeftAtPause,
              }
            : null,
          language
        );
      }

      // 2. Timer completion schedules (top-level tasks + subtasks, unified clock)
      const activeTimerIds = new Set<string>();
      const reconcileSingleTimer = async (item: any, isSubtask: boolean) => {
        const id = String(item?._id || item?.id || '');
        if (!id) return;
        if (
          prefs.timers &&
          item.status === 'in_progress' &&
          typeof item.timerStartTime === 'number' &&
          typeof item.timerDuration === 'number' &&
          item.timerDuration > 0 &&
          item.timerDirection !== 'up'
        ) {
          const remaining = item.timerDuration - (now - item.timerStartTime);
          if (remaining > 1000) {
            activeTimerIds.add(id);
            const sig = `${item.timerStartTime}|${item.timerDuration}|${item.text}|${language}`;
            if (scheduledTimersRef.current.get(id) !== sig) {
              await scheduleTimerCompletion(id, item.text || 'Timer', remaining, isSubtask, language);
              scheduledTimersRef.current.set(id, sig);
            }
          }
        }
      };

      for (const t of todos) {
        await reconcileSingleTimer(t, false);
      }
      for (const s of allSubs) {
        const subId = String(s?._id || s?.id || '');
        if (subId && !isTempId(subId)) {
          await reconcileSingleTimer({ ...s, _id: subId }, true);
        }
      }
      for (const [id] of Array.from(scheduledTimersRef.current.entries())) {
        if (!activeTimerIds.has(id)) {
          await cancelTaskNotification(id);
          scheduledTimersRef.current.delete(id);
        }
      }

      // 3. Reminders, Meetings, Explicit Deadlines & Smart Overdue Digest
      const seenDeadlines = new Set<string>();
      const nudgedSet = await loadAccountNudged();
      const scheduledDeadlineKeys = await loadScheduledDeadlineKeys();
      const newOverdueTasks: Array<{ id: string; title: string; key: string }> = [];
      let nudgedDirty = false;
      let scheduledDeadlinesDirty = false;

      for (const todo of todos) {
        const id = String(todo?._id || '');
        if (!id) continue;
        if (isTempId(id) && idMap[id]) continue;

        const isDone = todo.status === 'done' || todo.isCompleted;
        const isNotDone = todo.status === 'not_done';
        const isInProgress = todo.status === 'in_progress';
        const isReminderCard =
          todo.type === 'reminder' ||
          todo.type === 'meeting' ||
          todo.type === 'appointment';
        const repeatPeriod: RepeatPeriod = (todo.repeatPeriod as RepeatPeriod) || 'none';
        const isRepeating = repeatPeriod !== 'none';

        // Clear stale delivered alerts for completed/rescheduled tasks.
        if (isDone) {
          await Notifications?.dismissNotificationAsync?.(getOverdueNotificationId(id)).catch(
            () => {}
          );
          if (scheduledDeadlinesRef.current.has(id)) {
            await cancelDeadlineReminder(id);
            scheduledDeadlinesRef.current.delete(id);
          }
          if (typeof todo.dueDate === 'number') {
            await cancelReminderSeries(id);
          }
          continue;
        }

        if (isNotDone) {
          if (scheduledDeadlinesRef.current.has(id)) {
            await cancelDeadlineReminder(id);
            scheduledDeadlinesRef.current.delete(id);
          }
          continue;
        }

        const sig = `${todo.dueDate}|${todo.timerDuration || 0}|${repeatPeriod}|${todo.repeatCount || 1}|${todo.text}|${language}`;

        if (isReminderCard && typeof todo.dueDate === 'number') {
          seenDeadlines.add(id);
          if (scheduledDeadlinesRef.current.get(id) !== sig) {
            if (scheduledDeadlinesRef.current.has(id)) {
              await cancelReminderSeries(id);
            }
            if (isRepeating) {
              const count = await scheduleRepeatingReminder(
                id,
                todo.text || 'Reminder',
                todo.dueDate,
                repeatPeriod,
                todo.repeatCount || 1,
                language
              );
              if (count > 0) scheduledDeadlinesRef.current.set(id, sig);
            } else if (todo.dueDate >= now - 10_000) {
              const nid = await scheduleReminderNotification(
                todo.text || 'Reminder',
                todo.dueDate,
                language,
                id,
                true
              );
              if (nid) scheduledDeadlinesRef.current.set(id, sig);
            } else {
              scheduledDeadlinesRef.current.set(id, sig);
            }
          }
          continue;
        }

        // Plain tasks: ONLY schedule/nudge when the user chose an explicit clock time!
        // Never treat midnight date-only placeholders or actively running tasks as overdue.
        if (isTempId(id) || isRepeating || !hasExplicitDeadline(todo)) continue;
        if (isInProgress) {
          if (scheduledDeadlinesRef.current.has(id)) {
            await cancelDeadlineReminder(id);
            scheduledDeadlinesRef.current.delete(id);
          }
          continue;
        }

        seenDeadlines.add(id);
        const deadlineKey = `${id}::${todo.dueDate}`;
        if (todo.dueDate > now + 3000) {
          if (scheduledDeadlinesRef.current.get(id) !== sig) {
            const nid = await scheduleDeadlineReminder(
              id,
              todo.text || 'Task',
              todo.dueDate,
              language,
              typeof todo.timerDuration === 'number' && todo.timerDuration > 0
                ? todo.timerDuration
                : undefined
            );
            if (nid) {
              scheduledDeadlinesRef.current.set(id, sig);
              if (!scheduledDeadlineKeys.has(deadlineKey)) {
                scheduledDeadlineKeys.add(deadlineKey);
                scheduledDeadlinesDirty = true;
              }
            }
          }
        } else if (
          todo.dueDate + OVERDUE_GRACE_MS <= now &&
          !isDayPastCutoff(startOfDay(todo.dueDate), now, sleepCutoffHour)
        ) {
          // Never fire a second overdue alert on app open if the local deadline alarm
          // was already scheduled for this exact task+dueDate (it already fired in background).
          if (
            !shouldSkipOverdueBecauseHandled(
              deadlineKey,
              nudgedSet,
              scheduledDeadlineKeys
            )
          ) {
            nudgedSet.add(deadlineKey);
            nudgedDirty = true;
            newOverdueTasks.push({ id, title: todo.text || 'Task', key: deadlineKey });
          }
        }
      }

      for (const [id] of Array.from(scheduledDeadlinesRef.current.entries())) {
        if (!seenDeadlines.has(id)) {
          await cancelDeadlineReminder(id);
          scheduledDeadlinesRef.current.delete(id);
        }
      }

      if (nudgedDirty) {
        await persistAccountNudged();
      }
      if (scheduledDeadlinesDirty) {
        await persistScheduledDeadlineKeys();
      }
      if (newOverdueTasks.length > 0) {
        await showOverdueDigest(newOverdueTasks, language);
      }
    };

    reconcileChainRef.current = reconcileChainRef.current
      .then(() => runReconcile())
      .catch(() => {});
  }, [todos, linkedChildren, userId, language, sleepCutoffHour, prefsVersion]);

  // Adaptive local fallback nudge (replaces static 9 AM / 8 PM daily triggers).
  // Respects learned peak hour, calm-mode backoff, day-off mode, and prayer quiet shield.
  useEffect(() => {
    const prefs = getCachedNotificationPrefs();
    if (!userId || !behavioralProfile) return;

    const isDayOff =
      spongySnapshot?.session?.mode === 'day_off_planned' ||
      spongySnapshot?.session?.mode === 'day_off_unplanned';

    const syncAdaptiveLocal = async () => {
      await cancelStaticDailyReminders();

      if (!prefs.enabled || !prefs.dailyNudges || isDayOff) return;
      if (behavioralProfile.currentSuppressionReason === 'calm_mode_backoff') return;
      if (behavioralProfile.pendingTodayCount === 0 && behavioralProfile.streakDays === 0) return;

      const inPrayer = await isCurrentlyInPrayerWindow(
        Boolean(prefs.prayerQuietMode && user?.showPrayerTimes)
      );
      if (inPrayer) return;

      const now = new Date();
      const candidateHour =
        now.getHours() < behavioralProfile.peakMorningHour
          ? behavioralProfile.peakMorningHour
          : now.getHours() < behavioralProfile.peakEveningHour
          ? behavioralProfile.peakEveningHour
          : null;

      if (candidateHour === null) return;

      const target = new Date(now);
      target.setHours(candidateHour, 0, 0, 0);
      if (target.getTime() <= Date.now() + 60_000) return;

      const isMorning = candidateHour === behavioralProfile.peakMorningHour;
      const title = isMorning
        ? behavioralProfile.recommendedCopy.morningTitle
        : behavioralProfile.recommendedCopy.eveningTitle;
      const body = isMorning
        ? behavioralProfile.recommendedCopy.morningBody
        : behavioralProfile.recommendedCopy.eveningBody;

      const sig = `${todayDayKey}|${candidateHour}|${title}|${body}`;
      if (sig === lastNudgeSigRef.current) return;
      lastNudgeSigRef.current = sig;

      await scheduleAdaptiveLocalNudge({
        slot: isMorning ? 'peak' : 'evening',
        triggerAtMs: target.getTime(),
        title,
        body,
        kind: isMorning ? 'adaptive_nudge' : 'streak_rescue',
      });
    };

    syncAdaptiveLocal().catch(() => {});
  }, [userId, behavioralProfile, spongySnapshot?.session?.mode, todayDayKey, user?.showPrayerTimes, prefsVersion]);

  // Root 1-second timer expiry & runaway-timer guard (works on ANY tab).
  useEffect(() => {
    const checkTimers = () => {
      const currentTodos = todosRef.current;
      if (!Array.isArray(currentTodos)) return;

      const now = Date.now();
      const serverTime = getServerNow();
      const autoDispatched = autoDispatchedRef.current;
      const completedNotified = completedNotifiedRef.current;
      const cutoffHour = sleepCutoffRef.current ?? DAY_CUTOFF_HOUR;

      const dispatchAutoStatus = (
        id: string,
        status: string,
        extra?: { autoCompletedAt?: number; actualDurationMs?: number }
      ) => {
        const key = `${id}:${status}`;
        if (autoDispatched.has(key)) return;
        autoDispatched.add(key);
        Promise.resolve(updateStatus({ id: id as any, status, ...(extra || {}) })).catch(() => {
          autoDispatched.delete(key);
        });
      };

      for (const todo of currentTodos) {
        if (!todo?._id) continue;
        const id = String(todo._id);

        if (todo.status === 'done' && autoDispatched.has(`${id}:done`)) {
          autoDispatched.delete(`${id}:done`);
        }
        if ((todo.status === 'not_done' || todo.status === 'done') && autoDispatched.has(`${id}:not_done`)) {
          autoDispatched.delete(`${id}:not_done`);
        }

        // 1. Countdown expiry -> auto-complete
        if (
          todo.status === 'in_progress' &&
          typeof todo.timerStartTime === 'number' &&
          typeof todo.timerDuration === 'number' &&
          todo.timerDuration > 0 &&
          todo.timerDirection !== 'up'
        ) {
          const elapsed = serverTime - todo.timerStartTime;
          if (elapsed >= todo.timerDuration) {
            const extension = computeSubtaskExtension(todo, childrenRef.current);
            if (extension > 0) {
              const newDuration = todo.timerDuration + extension;
              if (isTempId(id)) {
                patchTempTodo(id, { timerDuration: newDuration });
              } else {
                Promise.resolve(setTimer({ id: id as any, duration: newDuration })).catch(() => {});
              }
              continue;
            }

            if (isTempId(id)) {
              patchTempTodo(id, {
                status: 'done',
                completedAt: now,
                autoCompletedAt: now,
                actualDurationMs: todo.timerDuration,
                timerStartTime: undefined,
              });
            } else {
              dispatchAutoStatus(id, 'done', {
                autoCompletedAt: now,
                actualDurationMs: todo.timerDuration,
              });
            }

            const completionKey = `${id}:${todo.timerStartTime}`;
            const expiredLongAgo = elapsed - todo.timerDuration > 2500;
            if (!expiredLongAgo && !completedNotified.has(completionKey)) {
              completedNotified.add(completionKey);
              showTaskCompletedNotification(todo.text || 'Task', languageRef.current, id);
            }
            continue;
          }
        }

        // 2. Runaway count-up timer check-in (> 4 hours)
        if (
          todo.status === 'in_progress' &&
          typeof todo.timerStartTime === 'number' &&
          todo.timerDirection === 'up' &&
          !isTempId(id)
        ) {
          const elapsed = serverTime - todo.timerStartTime;
          if (elapsed > FOUR_HOURS_MS && !runawayCheckedRef.current.has(id)) {
            runawayCheckedRef.current.add(id);
            AsyncStorage.getItem(`${RUNAWAY_SNOOZE_PREFIX}${id}`)
              .then((raw) => {
                const snoozedUntil = raw ? Number(raw) : 0;
                if (!snoozedUntil || Date.now() > snoozedUntil) {
                  showRunawayTimerCheckIn(
                    id,
                    todo.text || 'Task',
                    elapsed / 3600000,
                    languageRef.current
                  );
                }
              })
              .catch(() => {});
          }
        }

        // 3. Past-cutoff unfinished tasks -> not_done (respects extended day cutoff)
        const isReminderCard =
          todo.type === 'reminder' ||
          todo.type === 'meeting' ||
          todo.type === 'appointment';
        if (
          !isReminderCard &&
          (todo.status === 'not_started' ||
            todo.status === 'in_progress' ||
            todo.status === 'paused') &&
          typeof todo.dueDate === 'number' &&
          isDayPastCutoff(startOfDay(todo.dueDate), now, cutoffHour)
        ) {
          if (isTempId(id)) {
            patchTempTodo(id, { status: 'not_done', timerStartTime: undefined });
          } else {
            dispatchAutoStatus(id, 'not_done');
          }
        }
      }
    };

    const interval = setInterval(checkTimers, 1000);
    return () => clearInterval(interval);
  }, [updateStatus, setTimer]);

  return { behavioralProfile };
}
