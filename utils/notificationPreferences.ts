import AsyncStorage from '@react-native-async-storage/async-storage';

export interface NotificationCategoryPrefs {
  enabled: boolean;
  timers: boolean;
  reminders: boolean;
  dailyNudges: boolean;
  streakRescue: boolean;
  prayerQuietMode: boolean;
  quietHoursStart: number; // 0..23
  quietHoursEnd: number;   // 0..23
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationCategoryPrefs = {
  enabled: true,
  timers: true,
  reminders: true,
  dailyNudges: true,
  streakRescue: true,
  prayerQuietMode: true,
  quietHoursStart: 23,
  quietHoursEnd: 7,
};

const prefsKeyForUser = (userId?: string | null) =>
  `NOTIF_PREFS_V3_${userId || 'anon'}`;

const LEGACY_PREF_KEYS = [
  'OVERDUE_NUDGED_V1',
  'spongy_nudge_count_v1',
];

let cachedPrefs: NotificationCategoryPrefs = { ...DEFAULT_NOTIFICATION_PREFS };
let cachedUserId: string | null = null;
const listeners = new Set<(prefs: NotificationCategoryPrefs) => void>();

export function subscribeNotificationPrefs(
  listener: (prefs: NotificationCategoryPrefs) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitPrefs(prefs: NotificationCategoryPrefs) {
  for (const listener of listeners) {
    try {
      listener(prefs);
    } catch {}
  }
}

export function getCachedNotificationPrefs(): NotificationCategoryPrefs {
  return cachedPrefs;
}

export async function loadNotificationPrefs(
  userId?: string | null
): Promise<NotificationCategoryPrefs> {
  const key = prefsKeyForUser(userId);
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NotificationCategoryPrefs>;
      cachedPrefs = { ...DEFAULT_NOTIFICATION_PREFS, ...parsed };
      cachedUserId = userId || null;
      return cachedPrefs;
    }
  } catch {}
  cachedPrefs = { ...DEFAULT_NOTIFICATION_PREFS };
  cachedUserId = userId || null;
  return cachedPrefs;
}

export async function saveNotificationPrefs(
  patch: Partial<NotificationCategoryPrefs>,
  userId?: string | null
): Promise<NotificationCategoryPrefs> {
  const effectiveUser = userId ?? cachedUserId;
  const next: NotificationCategoryPrefs = {
    ...cachedPrefs,
    ...patch,
  };
  cachedPrefs = next;
  cachedUserId = effectiveUser;
  try {
    await AsyncStorage.setItem(prefsKeyForUser(effectiveUser), JSON.stringify(next));
  } catch {}
  emitPrefs(next);
  return next;
}

export function syncPrefsFromServer(
  serverEnabled?: boolean,
  serverCategoryPrefs?: Partial<Omit<NotificationCategoryPrefs, 'enabled'>> | null
): NotificationCategoryPrefs {
  const next: NotificationCategoryPrefs = {
    ...cachedPrefs,
    ...(typeof serverEnabled === 'boolean' ? { enabled: serverEnabled } : {}),
    ...(serverCategoryPrefs || {}),
  };
  const changed = JSON.stringify(next) !== JSON.stringify(cachedPrefs);
  if (changed) {
    cachedPrefs = next;
    emitPrefs(next);
  }
  return cachedPrefs;
}

export async function clearAccountNotificationStorage(userId?: string | null): Promise<void> {
  try {
    const keysToRemove = [...LEGACY_PREF_KEYS];
    if (userId) {
      keysToRemove.push(`OVERDUE_NUDGED_V2_${userId}`);
      keysToRemove.push(`NOTIF_NUDGE_STATE_V3_${userId}`);
      keysToRemove.push(`RUNAWAY_NOTIFIED_V3_${userId}`);
    }
    await AsyncStorage.multiRemove(keysToRemove).catch(() => {});
  } catch {}
}
