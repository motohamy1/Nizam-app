import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { Notifications, type TimerNotificationData } from './notifications';
import { executeNotificationAction } from './notificationActions';
import { getNotifee, getNotifeeTypes } from './notifeeBridge';

export const BACKGROUND_NOTIFICATION_TASK = 'BACKGROUND_NOTIFICATION_TASK';

TaskManager.defineTask(BACKGROUND_NOTIFICATION_TASK, async ({ data, error }) => {
  if (error || !data) return;

  const notificationData = data as any;
  const actionIdentifier = String(notificationData.actionIdentifier || '');
  const contentData = (notificationData.notification?.request?.content?.data ||
    {}) as Partial<TimerNotificationData>;
  const notificationId = notificationData.notification?.request?.identifier as string | undefined;

  if (!actionIdentifier || actionIdentifier === Notifications?.DEFAULT_ACTION_IDENTIFIER) {
    return;
  }

  await executeNotificationAction({
    actionId: actionIdentifier,
    notificationId,
    data: contentData,
  });
});

// Register Notifee Android background event handler in global scope so
// Chronometer Pause / Resume / Done / +5m and Reminder Snooze buttons work
// even when the app process is backgrounded or killed.
if (Platform.OS === 'android') {
  const notifee = getNotifee();
  const types = getNotifeeTypes();
  if (notifee?.onBackgroundEvent && types?.EventType) {
    notifee.onBackgroundEvent(async ({ type, detail }: any) => {
      const actionId = detail?.pressAction?.id;
      const notification = detail?.notification;
      const notificationId = notification?.id as string | undefined;
      const data = (notification?.data || {}) as Partial<TimerNotificationData>;

      if (type === types.EventType.ACTION_PRESS && actionId) {
        await executeNotificationAction({
          actionId: String(actionId),
          notificationId,
          data,
        });
      } else if (type === types.EventType.DISMISSED) {
        await executeNotificationAction({
          actionId: 'dismiss',
          notificationId,
          data,
        });
      }
    });
  }
}
