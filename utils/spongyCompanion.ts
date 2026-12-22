import AsyncStorage from '@react-native-async-storage/async-storage';
import { Notifications } from './notifications';
import { Platform } from 'react-native';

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

export async function syncSpongyCompanion(
  state: CompanionState,
  options: { enabled: boolean; isArabic: boolean; isDayOff?: boolean }
) {
  if (!Notifications) return;

  if (!options.enabled || options.isDayOff) {
    try {
      if (Notifications.dismissNotificationAsync) {
        await Notifications.dismissNotificationAsync(COMPANION_NOTIF_ID);
      }
    } catch {}
    return;
  }

  let title = '';
  let body = '';
  const isAr = options.isArabic;

  if (state.phase === 'pre_start') {
    title = isAr ? 'سبونجي جاهز' : 'Spongy · Ready when you are';
    body = isAr
      ? 'ابدأ يومك · إجازة · ملاحظة صوتية'
      : 'Start My Day · Day Off · Voice Note';
  } else if (state.phase === 'idle') {
    title = isAr
      ? `تركيز اليوم: ${state.focusMinutes} د`
      : `Today: ${state.focusMinutes}m focus`;
    body = isAr ? 'تسجيل صوتي · بدء تركيز' : 'Voice Log · Start Focus';
  } else {
    title = state.autoCompleted
      ? isAr
        ? `${state.title} · انتهى المؤقت`
        : `${state.title} · Timer ended`
      : `${state.title} · ${state.elapsedLabel}`;
    body = state.autoCompleted
      ? isAr
        ? 'اضغط + لازلت أعمل أو تم'
        : '+ Still Working · Done · Voice Update'
      : isAr
      ? 'إيقاف مؤقت · تم · تحديث صوتي'
      : 'Pause · Done · Voice Update';
  }

  try {
    await Notifications.scheduleNotificationAsync({
      identifier: COMPANION_NOTIF_ID,
      content: {
        title,
        body,
        sticky: Platform.OS === 'android',
        priority: Notifications.AndroidNotificationPriority?.LOW,
        data: { source: 'spongy_companion', phase: state.phase, dayKey: state.dayKey },
      },
      trigger: null,
    });
  } catch (e) {
    console.warn('syncSpongyCompanion skipped:', e);
  }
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
