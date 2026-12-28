import { ConvexHttpClient } from 'convex/browser';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { api } from '../convex/_generated/api';
import { Id } from '../convex/_generated/dataModel';
import {
  cancelTaskNotification,
  dismissAllNotificationsForTask,
  Notifications,
  REMINDER_ACTIONS,
  RUNAWAY_ACTIONS,
  scheduleReminderNotification,
  scheduleTimerCompletion,
  syncActiveTimerLiveSurface,
  TIMER_ACTIONS,
  type TimerNotificationData,
} from './notifications';
import { computeActualDurationMs } from './timerActions';
import { clearPendingOverlay } from './offlineStorage';
import { dismissActiveTimerNotifee, dismissNotifeeById } from './notifeeBridge';

const apiAny = api as any;
const convexUrl = process.env.EXPO_PUBLIC_CONVEX_URL || 'https://dummy-fallback.convex.cloud';
const bgConvex = new ConvexHttpClient(convexUrl);

export const RUNAWAY_SNOOZE_PREFIX = 'RUNAWAY_SNOOZED_';

async function getPersistedUserId(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return typeof localStorage !== 'undefined' ? localStorage.getItem('userId') : null;
    }
    return await SecureStore.getItemAsync('userId');
  } catch {
    return null;
  }
}

async function getPersistedLanguage(): Promise<string> {
  try {
    const lang = await AsyncStorage.getItem('NIZAM_LAST_LANGUAGE');
    return lang === 'ar' ? 'ar' : 'en';
  } catch {
    return 'en';
  }
}

export interface ExecuteActionInput {
  actionId: string;
  notificationId?: string;
  data?: Partial<TimerNotificationData> & Record<string, any>;
  language?: string;
  userId?: string | null;
}

export async function executeNotificationAction(input: ExecuteActionInput): Promise<void> {
  const { actionId, notificationId, data } = input;
  const taskIdRaw = data?.taskId ? String(data.taskId) : '';
  const language = input.language || (await getPersistedLanguage());
  const userId = input.userId ?? (await getPersistedUserId());

  // Record feedback telemetry asynchronously for the Duolingo-style learning engine.
  if (userId && !userId.startsWith('guest_')) {
    const eventAction =
      actionId === 'dismiss'
        ? 'dismissed'
        : actionId === 'default' || actionId === 'open_task'
        ? 'opened'
        : 'action_tapped';
    const now = new Date();
    const dayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    bgConvex
      .mutation(apiAny.notifications?.recordNotificationEvent, {
        userId,
        kind: String(data?.kind || 'unknown'),
        action: eventAction,
        actionId,
        ...(taskIdRaw && !taskIdRaw.startsWith('temp_') ? { taskId: taskIdRaw } : {}),
        localHour: now.getHours(),
        dayKey,
      })
      .catch(() => {});
  }

  // Opening the notification body is handled by the router deep-link listener.
  if (!actionId || actionId === 'default' || actionId === 'open_task' || actionId === 'dismiss') {
    return;
  }

  if (!taskIdRaw || taskIdRaw.startsWith('temp_')) {
    if (notificationId) {
      await Notifications?.dismissNotificationAsync?.(notificationId).catch(() => {});
      await dismissNotifeeById(notificationId);
    }
    return;
  }

  const taskId = taskIdRaw as Id<'todos'>;

  try {
    const task = await bgConvex.query(api.todos.getById, { id: taskId });
    if (!task) {
      await dismissAllNotificationsForTask(taskIdRaw);
      return;
    }

    // Verify ownership if we have a signed-in userId.
    if (userId && !userId.startsWith('guest_') && task.userId && String(task.userId) !== String(userId)) {
      await dismissAllNotificationsForTask(taskIdRaw);
      return;
    }

    if (actionId === TIMER_ACTIONS.PAUSE) {
      clearPendingOverlay(taskIdRaw);
      await bgConvex.mutation(api.todos.pauseTimer, { id: taskId });
      await cancelTaskNotification(taskIdRaw);
      const updated = await bgConvex.query(api.todos.getById, { id: taskId });
      if (updated) {
        await syncActiveTimerLiveSurface(
          { ...updated, _id: String(updated._id), status: updated.status || 'paused' },
          language
        );
      }
      return;
    }

    if (actionId === TIMER_ACTIONS.RESUME || actionId === REMINDER_ACTIONS.START_FOCUS) {
      clearPendingOverlay(taskIdRaw);
      await bgConvex.mutation(api.todos.startTimer, { id: taskId });
      const updated = await bgConvex.query(api.todos.getById, { id: taskId });
      if (updated) {
        await syncActiveTimerLiveSurface(
          { ...updated, _id: String(updated._id), status: 'in_progress' },
          language
        );
        if (
          updated.timerDirection !== 'up' &&
          typeof updated.timerDuration === 'number' &&
          updated.timerStartTime
        ) {
          const remaining = Math.max(
            1000,
            updated.timerDuration - (Date.now() - updated.timerStartTime)
          );
          await scheduleTimerCompletion(taskIdRaw, updated.text, remaining, false, language);
        }
      }
      if (notificationId && notificationId !== 'nizam_active_timer') {
        await dismissNotifeeById(notificationId);
        await Notifications?.dismissNotificationAsync?.(notificationId).catch(() => {});
      }
      return;
    }

    if (actionId === TIMER_ACTIONS.ADD_5M) {
      const fiveMin = 5 * 60 * 1000;
      const newDuration = (task.timerDuration || 0) + fiveMin;
      await bgConvex.mutation(api.todos.setTimer, {
        id: taskId,
        duration: newDuration,
        timerDirection: 'down',
      });
      if (task.status !== 'in_progress') {
        await bgConvex.mutation(api.todos.startTimer, { id: taskId });
      }
      const updated = await bgConvex.query(api.todos.getById, { id: taskId });
      if (updated && updated.timerStartTime) {
        const remaining = Math.max(
          1000,
          (updated.timerDuration || newDuration) - (Date.now() - updated.timerStartTime)
        );
        await scheduleTimerCompletion(taskIdRaw, updated.text, remaining, false, language);
        await syncActiveTimerLiveSurface(
          { ...updated, _id: String(updated._id), status: 'in_progress' },
          language
        );
      }
      return;
    }

    if (actionId === TIMER_ACTIONS.DONE || actionId === RUNAWAY_ACTIONS.WRAP_UP) {
      clearPendingOverlay(taskIdRaw);
      const actualDurationMs = computeActualDurationMs(
        {
          _id: String(task._id),
          status: task.status,
          timerDuration: task.timerDuration,
          timerDirection: task.timerDirection,
          timerStartTime: task.timerStartTime,
          timeLeftAtPause: task.timeLeftAtPause,
        },
        Date.now()
      );
      await bgConvex.mutation(api.todos.updateStatus, {
        id: taskId,
        status: 'done',
        ...(actualDurationMs && actualDurationMs > 0 ? { actualDurationMs } : {}),
      });
      await dismissAllNotificationsForTask(taskIdRaw);
      await dismissActiveTimerNotifee();
      await syncActiveTimerLiveSurface(null, language);
      return;
    }

    if (actionId === TIMER_ACTIONS.RESET) {
      clearPendingOverlay(taskIdRaw);
      await bgConvex.mutation(api.todos.updateStatus, { id: taskId, status: 'not_started' });
      await dismissAllNotificationsForTask(taskIdRaw);
      await syncActiveTimerLiveSurface(null, language);
      return;
    }

    if (actionId === REMINDER_ACTIONS.SNOOZE_15M) {
      const snoozeAt = Date.now() + 15 * 60 * 1000;
      await scheduleReminderNotification(task.text, snoozeAt, language, taskIdRaw);
      if (notificationId) {
        await dismissNotifeeById(notificationId);
        await Notifications?.dismissNotificationAsync?.(notificationId).catch(() => {});
      }
      return;
    }

    if (actionId === RUNAWAY_ACTIONS.STILL_GOING) {
      const snoozeUntil = Date.now() + 2 * 60 * 60 * 1000;
      await AsyncStorage.setItem(`${RUNAWAY_SNOOZE_PREFIX}${taskIdRaw}`, String(snoozeUntil)).catch(
        () => {}
      );
      if (notificationId) {
        await dismissNotifeeById(notificationId);
        await Notifications?.dismissNotificationAsync?.(notificationId).catch(() => {});
      }
    }
  } catch (e) {
    console.warn('Notification action failed:', actionId, e);
  }
}
