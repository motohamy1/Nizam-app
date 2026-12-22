import { useCallback, useMemo, useState } from 'react';
import { api } from '@/convex/_generated/api';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQuery } from '@/hooks/useOfflineQuery';
import { useOfflineMutation } from '@/hooks/useOfflineMutation';
import { DayWindow, normalizeDayWindow } from '@/utils/dayWindow';

/** The user's own day: when it starts and how long it lasts. */
export function useDayWindow() {
  const { userId } = useAuth();
  const isLocalGuest = typeof userId === 'string' && userId.startsWith('guest_');
  const settings = useOfflineQuery<any>(
    'auth.getUserSettings',
    api.auth.getUserSettings,
    userId && !isLocalGuest ? { userId } : 'skip'
  );
  const updateSettings = useOfflineMutation(api.auth.updateSettings, 'auth:updateSettings');
  const [guestWindow, setGuestWindow] = useState<DayWindow | null>(null);
  const [guestPrayers, setGuestPrayers] = useState<boolean | null>(null);

  // Optional day extras are off until the user turns them on.
  const showPrayers = guestPrayers ?? settings?.showPrayerTimes ?? false;

  const setShowPrayers = useCallback(
    async (next: boolean) => {
      if (isLocalGuest || !userId) {
        setGuestPrayers(next);
        return;
      }
      await updateSettings({ userId, showPrayerTimes: next } as any);
    },
    [userId, isLocalGuest, updateSettings]
  );

  const dayWindow = useMemo(
    () => guestWindow ?? normalizeDayWindow(settings?.dayStartMinutes, settings?.dayLengthMinutes),
    [guestWindow, settings?.dayStartMinutes, settings?.dayLengthMinutes]
  );

  const setDayWindow = useCallback(
    async (next: DayWindow) => {
      const clean = normalizeDayWindow(next.startMinutes, next.lengthMinutes);
      if (isLocalGuest || !userId) {
        setGuestWindow(clean);
        return;
      }
      await updateSettings({
        userId,
        dayStartMinutes: clean.startMinutes,
        dayLengthMinutes: clean.lengthMinutes,
      } as any);
    },
    [userId, isLocalGuest, updateSettings]
  );

  return { dayWindow, setDayWindow, showPrayers, setShowPrayers };
}

export default useDayWindow;
