import AsyncStorage from '@react-native-async-storage/async-storage';
import { Notifications } from './notifications';

const COMPANION_NOTIF_ID = 'spongy-persistent-companion';
const NUDGE_COUNT_KEY = 'spongy_nudge_count_v1';
const MAX_DAILY_NUDGES = 3;

export type CompanionState =
  | { phase: 'pre_start'; dayKey: string }
  | { phase: 'idle'; dayKey: string; focusMinutes: number }
  | {
      phase: 'running';
      dayKey: string;
      title: string;
      elapsedLabel: string;
      autoCompleted?: boolean;
    };

/**
 * Legacy persistent "Voice Log" companion notification was retired because it
 * fired unsolicited trigger:null alerts on every Convex snapshot update without
 * a channelId or real action buttons. Live running timers now flow exclusively
 * through the unified NotificationOrchestrator (Notifee Chronometer / iOS Live Activity).
 */
export async function syncSpongyCompanion(
  _state: CompanionState,
  _options: { enabled: boolean; isArabic: boolean; isDayOff?: boolean }
) {
  if (!Notifications?.dismissNotificationAsync) return;
  try {
    await Notifications.dismissNotificationAsync(COMPANION_NOTIF_ID);
  } catch {}
}

export async function canSendProactiveNudge(
  dayKey: string,
  opts: { dayStarted: boolean; isDayOff: boolean; inSleepCutoff: boolean }
): Promise<boolean> {
  if (!opts.dayStarted || opts.isDayOff || opts.inSleepCutoff) return false;
  try {
    const raw = await AsyncStorage.getItem(NUDGE_COUNT_KEY);
    const parsed = raw ? (JSON.parse(raw) as { dayKey: string; count: number }) : null;
    if (!parsed || parsed.dayKey !== dayKey) return true;
    return parsed.count < MAX_DAILY_NUDGES;
  } catch {
    return false;
  }
}

export async function recordProactiveNudgeSent(dayKey: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(NUDGE_COUNT_KEY);
    const parsed = raw ? (JSON.parse(raw) as { dayKey: string; count: number }) : null;
    const count = parsed && parsed.dayKey === dayKey ? parsed.count + 1 : 1;
    await AsyncStorage.setItem(NUDGE_COUNT_KEY, JSON.stringify({ dayKey, count }));
  } catch {}
}
