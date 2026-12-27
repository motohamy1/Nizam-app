import { useEffect } from 'react';
import { Notifications } from '@/utils/notifications';

export interface UseSpongyCompanionOptions {
  userId: string | null | undefined;
  language?: string;
}

/**
 * Legacy persistent "Voice Log" notification has been retired.
 * This hook now strictly sweeps away any leftover `spongy-persistent-companion`
 * notification from older builds while the root `useNotificationOrchestrator`
 * owns all live timer surfaces (Notifee Chronometer / iOS Live Activity).
 */
export function useSpongyCompanion({ userId }: UseSpongyCompanionOptions): void {
  useEffect(() => {
    if (!Notifications?.dismissNotificationAsync) return;
    Notifications.dismissNotificationAsync('spongy-persistent-companion').catch(() => {});
  }, [userId]);
}
