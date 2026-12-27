import { Platform } from 'react-native';

export const NOTIFEE_ACTIVE_TIMER_ID = 'nizam_active_timer';
export const NOTIFEE_OVERDUE_DIGEST_ID = 'nizam_overdue_digest';
export const NOTIFEE_BRAND_COLOR = '#5E5CE6';
export const NOTIFEE_SMALL_ICON = 'ic_notification';

export interface NotifeeActionButton {
  id: string;
  title: string;
  destructive?: boolean;
}

export interface NotifeeActiveTimerPayload {
  taskId: string;
  title: string;
  subtitle?: string;
  channelId: string;
  direction: 'up' | 'down';
  timestampMs: number;
  paused: boolean;
  progressMax?: number;
  progressCurrent?: number;
  actions: NotifeeActionButton[];
  data?: Record<string, any>;
}

export interface NotifeeRichPayload {
  id: string;
  title: string;
  body: string;
  subtitle?: string;
  channelId: string;
  sound?: string;
  actions?: NotifeeActionButton[];
  data?: Record<string, any>;
  groupId?: string;
  onlyAlertOnce?: boolean;
  bigText?: string;
  inboxLines?: string[];
  summaryText?: string;
}

export interface ExactAlarmStatus {
  supported: boolean;
  granted: boolean;
}

let cachedNotifee: any | null | undefined;
let cachedTypes: any | null = null;

export function getNotifee(): any | null {
  if (Platform.OS !== 'android') return null;
  if (cachedNotifee !== undefined) return cachedNotifee;
  try {
    const mod = require('react-native-notify-kit');
    cachedNotifee = mod?.default ?? mod ?? null;
    cachedTypes = mod ?? null;
  } catch {
    cachedNotifee = null;
    cachedTypes = null;
  }
  return cachedNotifee;
}

export function getNotifeeTypes(): any | null {
  getNotifee();
  return cachedTypes;
}

export function isNotifeeAvailable(): boolean {
  return Boolean(getNotifee());
}

export async function ensureNotifeeChannel(opts: {
  id: string;
  name: string;
  importance: 'low' | 'default' | 'high';
  sound?: string;
  vibration?: boolean;
  vibrationPattern?: number[];
  lights?: boolean;
  lightColor?: string;
}): Promise<void> {
  const notifee = getNotifee();
  const types = getNotifeeTypes();
  if (!notifee || !types) return;

  try {
    const importanceMap = {
      low: types.AndroidImportance?.LOW ?? 2,
      default: types.AndroidImportance?.DEFAULT ?? 3,
      high: types.AndroidImportance?.HIGH ?? 4,
    };
    await notifee.createChannel({
      id: opts.id,
      name: opts.name,
      importance: importanceMap[opts.importance],
      sound: opts.sound,
      vibration: opts.vibration ?? opts.importance !== 'low',
      ...(opts.vibrationPattern && opts.importance !== 'low'
        ? { vibrationPattern: opts.vibrationPattern }
        : {}),
      lights: opts.lights ?? opts.importance !== 'low',
      ...(opts.lightColor ? { lightColor: opts.lightColor } : {}),
      visibility: types.AndroidVisibility?.PUBLIC ?? 1,
      bypassDnd: false,
    });
  } catch {}
}

export async function deleteNotifeeChannel(channelId: string): Promise<void> {
  const notifee = getNotifee();
  if (!notifee) return;
  try {
    await notifee.deleteChannel(channelId);
  } catch {}
}

export async function displayActiveTimerNotifee(
  payload: NotifeeActiveTimerPayload
): Promise<boolean> {
  const notifee = getNotifee();
  const types = getNotifeeTypes();
  if (!notifee || !types) return false;

  try {
    const actions = payload.actions.map((a) => ({
      title: a.title,
      pressAction: { id: a.id },
    }));

    await notifee.displayNotification({
      id: NOTIFEE_ACTIVE_TIMER_ID,
      title: payload.title,
      body: payload.subtitle || '',
      data: {
        ...(payload.data || {}),
        taskId: payload.taskId,
        tier: 'live_timer',
        source: 'nizam_active_timer',
      },
      android: {
        channelId: payload.channelId,
        smallIcon: NOTIFEE_SMALL_ICON,
        color: NOTIFEE_BRAND_COLOR,
        ongoing: true,
        autoCancel: false,
        onlyAlertOnce: true,
        category: types.AndroidCategory?.STOPWATCH ?? 'stopwatch',
        importance: types.AndroidImportance?.LOW ?? 2,
        visibility: types.AndroidVisibility?.PUBLIC ?? 1,
        showTimestamp: !payload.paused,
        showChronometer: !payload.paused,
        chronometerDirection: payload.direction,
        timestamp: payload.timestampMs,
        pressAction: { id: 'open_task', launchActivity: 'default' },
        ...(typeof payload.progressMax === 'number' &&
        payload.progressMax > 0 &&
        typeof payload.progressCurrent === 'number'
          ? {
              progress: {
                max: payload.progressMax,
                current: Math.max(0, Math.min(payload.progressMax, payload.progressCurrent)),
                indeterminate: false,
              },
            }
          : {}),
        actions,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function dismissActiveTimerNotifee(): Promise<void> {
  const notifee = getNotifee();
  if (!notifee) return;
  try {
    await notifee.cancelNotification(NOTIFEE_ACTIVE_TIMER_ID);
  } catch {}
}

export async function displayRichNotificationNotifee(
  payload: NotifeeRichPayload
): Promise<boolean> {
  const notifee = getNotifee();
  const types = getNotifeeTypes();
  if (!notifee || !types) return false;

  try {
    const style =
      payload.inboxLines && payload.inboxLines.length > 0
        ? {
            type: types.AndroidStyle?.INBOX ?? 2,
            lines: payload.inboxLines.slice(0, 6),
            summary: payload.summaryText || payload.subtitle,
          }
        : payload.bigText
        ? {
            type: types.AndroidStyle?.BIGTEXT ?? 0,
            text: payload.bigText,
            summary: payload.subtitle,
          }
        : undefined;

    await notifee.displayNotification({
      id: payload.id,
      title: payload.title,
      body: payload.body,
      subtitle: payload.subtitle,
      data: payload.data,
      android: {
        channelId: payload.channelId,
        smallIcon: NOTIFEE_SMALL_ICON,
        color: NOTIFEE_BRAND_COLOR,
        autoCancel: true,
        onlyAlertOnce: payload.onlyAlertOnce ?? true,
        visibility: types.AndroidVisibility?.PUBLIC ?? 1,
        pressAction: { id: 'default', launchActivity: 'default' },
        ...(payload.sound ? { sound: payload.sound } : {}),
        ...(payload.groupId ? { groupId: payload.groupId } : {}),
        ...(style ? { style } : {}),
        ...(payload.actions && payload.actions.length > 0
          ? {
              actions: payload.actions.map((a) => ({
                title: a.title,
                pressAction: { id: a.id },
              })),
            }
          : {}),
      },
    });
    return true;
  } catch {
    return false;
  }
}

export async function dismissNotifeeById(id: string): Promise<void> {
  const notifee = getNotifee();
  if (!notifee) return;
  try {
    await notifee.cancelNotification(id);
  } catch {}
}

export async function cancelAllNotifeeNotifications(): Promise<void> {
  const notifee = getNotifee();
  if (!notifee) return;
  try {
    await notifee.cancelAllNotifications();
  } catch {}
}

export async function getAndroidExactAlarmStatus(): Promise<ExactAlarmStatus> {
  const notifee = getNotifee();
  if (Platform.OS !== 'android' || !notifee?.getNotificationSettings) {
    return { supported: false, granted: true };
  }
  try {
    const settings = await notifee.getNotificationSettings();
    const alarmSetting = settings?.android?.alarm;
    // AndroidNotificationSetting.ENABLED === 1
    if (typeof alarmSetting === 'number') {
      return { supported: true, granted: alarmSetting === 1 };
    }
    return { supported: true, granted: true };
  } catch {
    return { supported: false, granted: true };
  }
}

export async function openAndroidExactAlarmSettings(): Promise<void> {
  const notifee = getNotifee();
  if (Platform.OS !== 'android' || !notifee?.openAlarmPermissionSettings) return;
  try {
    await notifee.openAlarmPermissionSettings();
  } catch {}
}

export async function openAppNotificationSettings(): Promise<void> {
  const notifee = getNotifee();
  if (Platform.OS === 'android' && notifee?.openNotificationSettings) {
    try {
      await notifee.openNotificationSettings();
      return;
    } catch {}
  }
}
