import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as FileSystem from 'expo-file-system/legacy';
import { FileSystemUploadType } from 'expo-file-system/legacy';
import { useAction, useMutation } from 'convex/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { api } from '@/convex/_generated/api';
import {
  cancelTaskNotification,
  scheduleReminderNotification,
  scheduleRepeatingReminder,
  scheduleTimerCompletion,
  type RepeatPeriod,
} from '@/utils/notifications';

const apiAny = api as any;
const QUEUE_KEY = 'spongy_offline_queue_v1';

// Account ids that were merged into another account (guest upgrade / guest ->
// signed-in link). Items persisted before the switch keep their old userId,
// so resolve them through this map on flush.
const ownerAliases: Record<string, string> = {};

const resolveOwner = (ownerId: string) => ownerAliases[ownerId] ?? ownerId;

export async function retargetSpongyOfflineQueueOwners(
  fromId: string,
  toId: string
): Promise<void> {
  if (!fromId || !toId || fromId === toId) return;
  ownerAliases[fromId] = toId;
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    let changed = false;
    const next = parsed.map((item: any) => {
      if (item?.userId === fromId) {
        changed = true;
        return { ...item, userId: toId };
      }
      return item;
    });
    if (changed) {
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
    }
  } catch {}
}

export interface QueuedSpongyCapture {
  localId: string;
  userId: string;
  dayKey: string;
  recordedAt: number;
  text?: string;
  audioUri?: string;
  audioMimeType?: string;
  languageHint?: string;
  timeZoneOffsetMins?: number;
  status: 'queued_offline' | 'processing' | 'failed';
  error?: string;
}

export function useSpongyOfflineQueue(userId: string | null | undefined) {
  const [queuedItems, setQueuedItems] = useState<QueuedSpongyCapture[]>([]);
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const syncingRef = useRef(false);

  const generateAudioUploadUrl = useMutation(apiAny.audio.generateAudioUploadUrl);
  const orchestrateCapture = useAction(apiAny.spongyAI.orchestrateCapture);

  const persist = useCallback(async (items: QueuedSpongyCapture[]) => {
    setQueuedItems(items);
    try {
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(items));
    } catch (e) {
      console.warn('Failed saving Spongy offline queue:', e);
    }
  }, []);

  // Hydrate queue from storage
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(QUEUE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as QueuedSpongyCapture[];
          if (Array.isArray(parsed)) setQueuedItems(parsed);
        }
      } catch {}
    })();
  }, []);

  const uploadAudioFile = useCallback(
    async (uri: string, mimeType: string) => {
      const uploadUrl = await generateAudioUploadUrl({});
      const contentType = mimeType || 'audio/m4a';

      if (Platform.OS !== 'web') {
        const uploadResult = await FileSystem.uploadAsync(uploadUrl, uri, {
          httpMethod: 'POST',
          uploadType: FileSystemUploadType.BINARY_CONTENT,
          headers: {
            'Content-Type': contentType,
          },
        });
        if (uploadResult.status !== 200) {
          throw new Error(`Audio upload failed (${uploadResult.status}): ${uploadResult.body}`);
        }
        const json = JSON.parse(uploadResult.body) as { storageId: string };
        return json.storageId;
      }

      const resp = await fetch(uri);
      const blob = await resp.blob();
      const uploadRes = await fetch(uploadUrl, {
        method: 'POST',
        headers: { 'Content-Type': contentType },
        body: blob,
      });
      if (!uploadRes.ok) throw new Error(`Audio upload failed (${uploadRes.status})`);
      const json = (await uploadRes.json()) as { storageId: string };
      return json.storageId;
    },
    [generateAudioUploadUrl]
  );

  const flushQueue = useCallback(
    async (itemsOverride?: QueuedSpongyCapture[]) => {
      if (syncingRef.current || !userId) return;
      const list = itemsOverride ?? queuedItems;
      if (list.length === 0) return;

      syncingRef.current = true;
      setIsSyncing(true);
      try {
        let remaining = [...list];
        for (const item of list) {
          const itemOwner = resolveOwner(item.userId);
          if (itemOwner !== userId) continue;
          try {
            let audioStorageId: string | undefined;
            if (item.audioUri) {
              audioStorageId = await uploadAudioFile(
                item.audioUri,
                item.audioMimeType || 'audio/m4a'
              );
            }
            const res = await orchestrateCapture({
              userId: itemOwner,
              dayKey: item.dayKey,
              recordedAt: item.recordedAt,
              text: item.text,
              audioStorageId,
              audioMimeType: item.audioMimeType || 'audio/m4a',
              languageHint: item.languageHint,
              localId: item.localId,
              timeZoneOffsetMins: item.timeZoneOffsetMins,
            });
            if (res && res.success === false) {
              remaining = remaining.map((r) =>
                r.localId === item.localId
                  ? { ...r, status: 'failed', error: res.reply || 'Transcription failed' }
                  : r
              );
              await persist(remaining);
              continue;
            }
            if (Array.isArray(res?.clientEffects)) {
              const lang = item.languageHint || 'en';
              for (const eff of res.clientEffects) {
                try {
                  if (eff.type === 'schedule_reminder' && eff.taskId && eff.title && eff.dueDate) {
                    if (eff.repeatPeriod && eff.repeatPeriod !== 'none') {
                      await scheduleRepeatingReminder(
                        eff.taskId,
                        eff.title,
                        eff.dueDate,
                        eff.repeatPeriod as RepeatPeriod,
                        eff.repeatCount ?? 1,
                        lang
                      );
                    } else {
                      await scheduleReminderNotification(eff.title, eff.dueDate, lang, eff.taskId);
                    }
                  } else if (eff.type === 'schedule_timer' && eff.taskId && eff.title && eff.durationMs) {
                    await scheduleTimerCompletion(eff.taskId, eff.title, eff.durationMs, false, lang);
                  } else if (eff.type === 'cancel_timer' && eff.taskId) {
                    await cancelTaskNotification(eff.taskId);
                  }
                } catch {}
              }
            }
            remaining = remaining.filter((r) => r.localId !== item.localId);
            await persist(remaining);
          } catch (err: any) {
            remaining = remaining.map((r) =>
              r.localId === item.localId
                ? { ...r, status: 'failed', error: err?.message || 'Sync failed' }
                : r
            );
            await persist(remaining);
          }
        }
      } finally {
        syncingRef.current = false;
        setIsSyncing(false);
      }
    },
    [orchestrateCapture, persist, queuedItems, uploadAudioFile, userId]
  );

  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected);
      setIsOnline(online);
      if (online) {
        flushQueue();
      }
    });
    NetInfo.fetch().then((state) => {
      const online = Boolean(state.isConnected);
      setIsOnline(online);
    });
    return () => unsub();
  }, [flushQueue]);

  const enqueueCapture = useCallback(
    async (capture: Omit<QueuedSpongyCapture, 'status'>) => {
      const next: QueuedSpongyCapture = { ...capture, status: 'queued_offline' };
      const updated = [...queuedItems, next];
      await persist(updated);
      return next;
    },
    [persist, queuedItems]
  );

  const retryItem = useCallback(
    async (localId: string) => {
      const updated = queuedItems.map((i) =>
        i.localId === localId ? { ...i, status: 'queued_offline' as const, error: undefined } : i
      );
      await persist(updated);
      await flushQueue(updated);
    },
    [flushQueue, persist, queuedItems]
  );

  return {
    queuedItems,
    isOnline,
    isSyncing,
    enqueueCapture,
    retryItem,
    uploadAudioFile,
    flushQueue,
  };
}
