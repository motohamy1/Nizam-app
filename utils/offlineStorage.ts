import AsyncStorage from '@react-native-async-storage/async-storage';

// Global in-memory cache shared across the application
export const memoryCache: Record<string, any> = {};

// ---------------------------------------------------------------------------
// Account scoping
// ---------------------------------------------------------------------------
// Every cached query key and every transient bit of offline state belongs to
// the account that produced it. Switching accounts must never let one account
// read, merge into, or overwrite another account's data.
const ACCOUNT_TAG = '|acct:';
let activeAccountId: string | null = null;

export const getActiveAccountId = () => activeAccountId;

export const setActiveAccountId = (accountId: string | null) => {
  activeAccountId = accountId ?? null;
};

const activeAccountSuffix = () => `${ACCOUNT_TAG}${activeAccountId ?? 'none'}`;

export const isActiveAccountCacheKey = (key: string) =>
  key.endsWith(activeAccountSuffix());

// One-time upgrade path for caches written before cache keys were
// account-scoped. Only keys explicitly carrying this account's userId are
// adopted, so another account's legacy cache can never leak into this one.
export const adoptLegacyCachesForAccount = async (
  accountId: string | null
): Promise<void> => {
  if (!accountId) return;
  try {
    const suffix = `${ACCOUNT_TAG}${accountId}`;
    const marker = `"userId":"${accountId}"`;
    const keys = await AsyncStorage.getAllKeys();
    const legacy = keys.filter(
      (key) =>
        key.startsWith('CACHE_') &&
        !key.includes(ACCOUNT_TAG) &&
        key.includes(marker)
    );
    for (const key of legacy) {
      const raw = await AsyncStorage.getItem(key);
      if (raw == null) continue;
      await AsyncStorage.setItem(`${key}${suffix}`, raw);
      await AsyncStorage.removeItem(key);
    }
  } catch {
    // cache adoption is best-effort
  }
};

// ---------------------------------------------------------------------------
// Server-corrected clock
// ---------------------------------------------------------------------------
// Optimistic timer writes used the raw device clock while the server used its
// own, so any device/server skew made timers jump or appear reset. Every timer
// mutation returns `serverTime`; we keep the delta and use `getServerNow()` for
// all timer math so client and server agree.
let clockOffsetMs = 0;

export const setServerClock = (serverTime: number) => {
  if (typeof serverTime === 'number' && isFinite(serverTime)) {
    clockOffsetMs = serverTime - Date.now();
  }
};

export const getServerNow = () => Date.now() + clockOffsetMs;

// ---------------------------------------------------------------------------
// Pending optimistic overlays & Deletion Tombstones
// ---------------------------------------------------------------------------
// When fresh Convex subscription data lands, `useOfflineQuery` replaces the
// cache wholesale. Overlays and tombstones ensure unacknowledged local mutations
// and deletes survive that replacement until the server has processed them.
interface OverlayEntry {
  patch: Record<string, any>;
  ts: number;
  syncedAt?: number;
}

const OVERLAY_TTL_MS = 120000;
const SYNCED_OVERLAY_GRACE_MS = 1500;
const pendingOverlays: Record<string, OverlayEntry> = {};

// Deletion tombstones: IDs deleted locally that must never be resurrected
// by incoming server subscription snapshots until the delete syncs.
const deletedIdsTombstone = new Set<string>();

export const recordDeletedTombstone = (id: string) => {
  if (!id) return;
  deletedIdsTombstone.add(id);
  clearPendingOverlay(id);
};

export const clearDeletedTombstone = (id: string) => {
  deletedIdsTombstone.delete(id);
};

export const isDeletedTombstoned = (id: string): boolean => {
  return deletedIdsTombstone.has(id);
};

export const setPendingOverlay = (id: string, patch: Record<string, any>) => {
  if (!id || id.startsWith('temp_')) return; // temp docs use pendingTempTodos
  if (deletedIdsTombstone.has(id)) return;
  const prev = pendingOverlays[id];
  pendingOverlays[id] = {
    patch: { ...(prev?.patch || {}), ...patch },
    ts: Date.now(),
    syncedAt: undefined,
  };
};

export const markPendingOverlaySynced = (id: string) => {
  if (!id) return;
  const o = pendingOverlays[id];
  if (o && !o.syncedAt) {
    o.syncedAt = Date.now();
  }
};

export const clearPendingOverlay = (id: string) => {
  delete pendingOverlays[id];
};

const liveOverlay = (id: string): OverlayEntry | undefined => {
  const o = pendingOverlays[id];
  if (!o) return undefined;
  const now = Date.now();
  if (now - o.ts > OVERLAY_TTL_MS) {
    delete pendingOverlays[id];
    return undefined;
  }
  if (o.syncedAt && now - o.syncedAt > SYNCED_OVERLAY_GRACE_MS) {
    delete pendingOverlays[id];
    return undefined;
  }
  return o;
};

const overlayFieldMatches = (key: string, serverVal: any, patchVal: any): boolean => {
  if (patchVal === undefined) {
    return serverVal === undefined || serverVal === null;
  }
  if (serverVal === patchVal) return true;
  // Timestamps generated on client vs server can differ slightly due to clock skew / latency
  if (
    (key === 'timerStartTime' ||
      key === 'timerFirstStartTime' ||
      key === 'timerPausedAt' ||
      key === 'completedAt') &&
    typeof serverVal === 'number' &&
    typeof patchVal === 'number'
  ) {
    return Math.abs(serverVal - patchVal) <= 15000;
  }
  // Arrays like timerSegments are distinct object references on fresh Convex snapshots
  if (key === 'timerSegments' && Array.isArray(patchVal) && Array.isArray(serverVal)) {
    if (serverVal.length !== patchVal.length) return false;
    if (serverVal.length === 0) return true;
    const sLast = serverVal[serverVal.length - 1];
    const pLast = patchVal[patchVal.length - 1];
    return Boolean(sLast?.endedAt) === Boolean(pLast?.endedAt);
  }
  return false;
};

// Clear an overlay once the server has echoed the same values for its keys.
export const reconcileOverlay = (item: any) => {
  if (!item?._id) return;
  if (deletedIdsTombstone.has(item._id)) return;
  const o = pendingOverlays[item._id];
  if (!o) return;
  if (o.syncedAt && Date.now() - o.syncedAt > SYNCED_OVERLAY_GRACE_MS) {
    delete pendingOverlays[item._id];
    return;
  }
  const patchKeys = Object.keys(o.patch);
  const allMatch = patchKeys.every((k) => overlayFieldMatches(k, item[k], o.patch[k]));
  if (allMatch) {
    delete pendingOverlays[item._id];
    return;
  }
  // If the mutation already synced on Convex and server status matches, don't let
  // derived fields (e.g. server-corrected timeLeftAtPause / segments) keep the overlay stuck.
  if (o.syncedAt && o.patch.status !== undefined && item.status === o.patch.status) {
    delete pendingOverlays[item._id];
  }
};

export const applyOverlay = (item: any) => {
  if (!item?._id) return item;
  if (deletedIdsTombstone.has(item._id)) return null;
  const o = liveOverlay(item._id);
  return o ? { ...item, ...o.patch } : item;
};

export const hasOverlay = (id: string) => !deletedIdsTombstone.has(id) && !!liveOverlay(id);

// ---------------------------------------------------------------------------
// Pending locally-created (temp) documents
// ---------------------------------------------------------------------------
// Optimistic temp docs live in the query cache lists, but any incoming server
// snapshot would blow them away before the queued add ever reaches the server.
// This registry re-injects them into merged query results until the temp id is
// mapped to a real server id.
interface TempEntry {
  item: any;
  ts: number;
  // exact CACHE_ keys whose list this temp doc was prepended to; used to
  // re-inject it when a server snapshot replaces those cached arrays.
  cacheKeys: string[];
}

const TEMP_TTL_MS = 6 * 60 * 60 * 1000;
const pendingTempTodos: Map<string, TempEntry> = new Map();

export const registerPendingTemp = (item: any, cacheKeys: string[] = []) => {
  if (!item?._id) return;
  const prev = pendingTempTodos.get(item._id);
  pendingTempTodos.set(item._id, {
    item: prev ? { ...prev.item, ...item } : item,
    ts: prev?.ts ?? Date.now(),
    cacheKeys: Array.from(new Set([...(prev?.cacheKeys ?? []), ...cacheKeys])),
  });
};

export const getPendingTempTodos = (): any[] => {
  const now = Date.now();
  const alive: any[] = [];
  for (const [id, entry] of pendingTempTodos.entries()) {
    if (now - entry.ts > TEMP_TTL_MS) {
      pendingTempTodos.delete(id);
      continue;
    }
    alive.push(applyOverlay(entry.item));
  }
  return alive;
};

export const getPendingTempTodosForCacheKey = (cacheKey: string): any[] => {
  const now = Date.now();
  const alive: any[] = [];
  for (const [id, entry] of pendingTempTodos.entries()) {
    if (now - entry.ts > TEMP_TTL_MS) {
      pendingTempTodos.delete(id);
      continue;
    }
    if (entry.cacheKeys.includes(cacheKey)) alive.push(applyOverlay(entry.item));
  }
  return alive;
};

// True while a temp doc is still registered as un-synced. Used to tell a live
// optimistic temp apart from an old temp baked into a persisted cache snapshot.
export const hasPendingTemp = (id: any): boolean => {
  if (typeof id !== 'string' || !id.startsWith('temp_')) return false;
  const entry = pendingTempTodos.get(id);
  if (!entry) return false;
  if (Date.now() - entry.ts > TEMP_TTL_MS) {
    pendingTempTodos.delete(id);
    return false;
  }
  return true;
};

export const patchTempTodo = (tempId: string, patch: Record<string, any>) => {
  const entry = pendingTempTodos.get(tempId);
  if (entry) {
    entry.item = { ...entry.item, ...patch };
  }
  setPendingOverlay(tempId, patch); // no-op for temp ids, guarded inside
  // keep cache lists in sync
  Object.keys(memoryCache).forEach((key) => {
    if (key.startsWith('CACHE_todos') && isActiveAccountCacheKey(key)) {
      const current = memoryCache[key];
      if (Array.isArray(current)) {
        const idx = current.findIndex((t: any) => t?._id === tempId);
        if (idx >= 0) {
          const next = [...current];
          next[idx] = { ...next[idx], ...patch };
          memoryCache[key] = next;
          AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => {});
        }
      }
    }
  });
  notifyCacheChanged();
};

// Permanently drop a temp doc once its real server id is known.
export const removeTempEntry = async (tempId: string) => {
  if (!tempId) return;
  pendingTempTodos.delete(tempId);
  delete pendingOverlays[tempId];
  let changed = false;
  Object.keys(memoryCache).forEach((key) => {
    if (!isActiveAccountCacheKey(key)) return;
    if (key.startsWith('CACHE_todos') || key.startsWith('CACHE_projects') || key.startsWith('CACHE_yearly') || key.startsWith('CACHE_daily') || key.startsWith('CACHE_monthly') || key.startsWith('CACHE_categoryItems') || key.startsWith('CACHE_plannerItems')) {
      const current = memoryCache[key];
      if (Array.isArray(current)) {
        const next = current.filter((t: any) => t?._id !== tempId);
        if (next.length !== current.length) {
          memoryCache[key] = next;
          changed = true;
          AsyncStorage.setItem(key, JSON.stringify(next)).catch(() => {});
        }
      } else if (current?._id === tempId) {
        delete memoryCache[key];
        changed = true;
        AsyncStorage.removeItem(key).catch(() => {});
      }
    }
  });
  if (changed) {
    notifyCacheChanged();
  }
};

// ---------------------------------------------------------------------------
// Persistent tempId -> serverId mappings
// ---------------------------------------------------------------------------
// The offline queue lives across app restarts, so id mappings must too; later
// batches can then remap mutations that reference a previously created doc.
const ID_MAP_KEY = 'OFFLINE_ID_MAP';
let idMappings: Record<string, string> = {};
let idMapPromise: Promise<Record<string, string>> | null = null;

export const getIdMappings = async (): Promise<Record<string, string>> => {
  if (idMapPromise) return idMapPromise;
  idMapPromise = AsyncStorage.getItem(ID_MAP_KEY)
    .then((json) => {
      idMappings = json ? JSON.parse(json) : {};
      return idMappings;
    })
    .catch(() => {
      idMappings = {};
      return idMappings;
    });
  return idMapPromise;
};

export const saveIdMapping = async (tempId: string, realId: string) => {
  if (!tempId || !realId || tempId === realId) return;
  const map = await getIdMappings();
  map[tempId] = realId;
  await AsyncStorage.setItem(ID_MAP_KEY, JSON.stringify(map)).catch(() => {});
  await removeTempEntry(tempId);
};

// ---------------------------------------------------------------------------
// Queue mutex
// ---------------------------------------------------------------------------
// Every queue write is a read-modify-write on AsyncStorage. Without
// serialization, a push racing with a sync commit loses one of them.
let queueLock: Promise<any> = Promise.resolve();
export const withQueueLock = <T,>(fn: () => Promise<T>): Promise<T> => {
  const next = queueLock.then(fn, fn);
  queueLock = next.catch(() => {});
  return next;
};

// Subscriber listeners for reactive query re-renders
const listeners = new Set<() => void>();
const keyedListeners = new Map<string, Set<() => void>>();

export const subscribeToCache = (callback: () => void) => {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
};

export const subscribeToCacheKey = (key: string, callback: () => void) => {
  let set = keyedListeners.get(key);
  if (!set) {
    set = new Set();
    keyedListeners.set(key, set);
  }
  set.add(callback);
  return () => {
    const current = keyedListeners.get(key);
    if (!current) return;
    current.delete(callback);
    if (current.size === 0) keyedListeners.delete(key);
  };
};

// Queue listeners: a mutation can end up queued while the device still reports
// "connected" (e.g. after the client-side network timeout race). NetInfo will
// not fire for those, so the sync manager needs an in-process signal too.
const queueListeners = new Set<() => void>();

export const subscribeToQueue = (callback: () => void) => {
  queueListeners.add(callback);
  return () => {
    queueListeners.delete(callback);
  };
};

export const notifyQueueChanged = () => {
  queueListeners.forEach((cb) => {
    try {
      cb();
    } catch (e) {
      console.warn('Error in queue subscriber:', e);
    }
  });
};

let notifyMicrotaskScheduled = false;
let pendingChangedKeys: Set<string> | null = null;
let broadcastAllPending = false;

export const notifyCacheChanged = (changedKeys?: string[]) => {
  if (!changedKeys || changedKeys.length === 0) {
    broadcastAllPending = true;
  } else if (!broadcastAllPending) {
    if (!pendingChangedKeys) pendingChangedKeys = new Set();
    for (const k of changedKeys) pendingChangedKeys.add(k);
  }

  if (notifyMicrotaskScheduled) return;
  notifyMicrotaskScheduled = true;
  const schedule = typeof queueMicrotask === 'function'
    ? queueMicrotask
    : (fn: () => void) => Promise.resolve().then(fn);

  schedule(() => {
    notifyMicrotaskScheduled = false;
    const isAll = broadcastAllPending;
    const keys = pendingChangedKeys;
    broadcastAllPending = false;
    pendingChangedKeys = null;

    listeners.forEach((cb) => {
      try {
        cb();
      } catch (e) {
        console.warn('Error in cache subscriber:', e);
      }
    });

    if (isAll) {
      keyedListeners.forEach((set) => {
        set.forEach((cb) => {
          try {
            cb();
          } catch (e) {
            console.warn('Error in keyed cache subscriber:', e);
          }
        });
      });
    } else if (keys) {
      keys.forEach((k) => {
        const set = keyedListeners.get(k);
        if (!set) return;
        set.forEach((cb) => {
          try {
            cb();
          } catch (e) {
            console.warn('Error in keyed cache subscriber:', e);
          }
        });
      });
    }
  });
};

export const getCacheKey = (queryKey: string, args: any) => {
  return `CACHE_${queryKey}_${JSON.stringify(args || {})}${activeAccountSuffix()}`;
};

// ---------------------------------------------------------------------------
// Debounced cache persistence for useOfflineQuery
// ---------------------------------------------------------------------------
const lastPersistedJsonByKey = new Map<string, string>();
const pendingPersistTimers = new Map<string, ReturnType<typeof setTimeout>>();

export const scheduleCachePersist = (cacheKey: string, data: any) => {
  if (!isActiveAccountCacheKey(cacheKey)) return;
  const existing = pendingPersistTimers.get(cacheKey);
  if (existing) clearTimeout(existing);
  const accountAtSchedule = activeAccountId;
  const timer = setTimeout(() => {
    pendingPersistTimers.delete(cacheKey);
    const run = () => {
      // Drop the write if the account switched while the timer or idle
      // callback was pending so account A's snapshot can never be persisted
      // as account B's cache.
      if (activeAccountId !== accountAtSchedule) return;
      try {
        const json = JSON.stringify(data);
        if (lastPersistedJsonByKey.get(cacheKey) !== json) {
          lastPersistedJsonByKey.set(cacheKey, json);
          AsyncStorage.setItem(cacheKey, json).catch(() => {});
        }
      } catch {
        // ignore serialization error
      }
    };
    const ric = (globalThis as any).requestIdleCallback;
    if (typeof ric === 'function') {
      ric(run, { timeout: 1000 });
    } else {
      run();
    }
  }, 600);
  pendingPersistTimers.set(cacheKey, timer);
};

// Drop all in-memory/persisted state owned by the previous account. Call this
// whenever the active account changes (sign in, sign up, sign out, guest
// upgrade). The mutation queue is intentionally NOT cleared: queued items are
// owner-tagged and only replayed for the account that created them.
export const resetOfflineStateForAccountSwitch = async (
  nextAccountId: string | null
): Promise<void> => {
  pendingPersistTimers.forEach((timer) => clearTimeout(timer));
  pendingPersistTimers.clear();
  lastPersistedJsonByKey.clear();

  Object.keys(memoryCache).forEach((key) => {
    if (key.startsWith('CACHE_')) delete memoryCache[key];
  });
  Object.keys(pendingOverlays).forEach((key) => delete pendingOverlays[key]);
  deletedIdsTombstone.clear();
  pendingTempTodos.clear();

  setActiveAccountId(nextAccountId);
  notifyCacheChanged();

  try {
    const suffix = `${ACCOUNT_TAG}${nextAccountId ?? 'none'}`;
    const keys = await AsyncStorage.getAllKeys();
    const doomed = keys.filter(
      (key) => key.startsWith('CACHE_') && !key.endsWith(suffix)
    );
    if (doomed.length > 0) {
      await AsyncStorage.multiRemove(doomed);
    }
  } catch {
    // cache cleanup is best-effort
  }
};

export const getCachedQuerySync = (queryKey: string, args: any) => {
  const key = getCacheKey(queryKey, args);
  return memoryCache[key];
};

export const saveCachedQuery = async (queryKey: string, args: any, data: any) => {
  const key = getCacheKey(queryKey, args);
  memoryCache[key] = data;
  notifyCacheChanged();
  try {
    await AsyncStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    console.warn('Failed to persist query cache to storage', err);
  }
};

export const getCachedQuery = async (queryKey: string, args: any) => {
  const key = getCacheKey(queryKey, args);
  if (memoryCache[key] !== undefined) {
    return memoryCache[key];
  }
  try {
    const value = await AsyncStorage.getItem(key);
    if (value !== null) {
      const parsed = JSON.parse(value);
      memoryCache[key] = parsed;
      return parsed;
    }
  } catch (err) {
    console.warn('Failed to read query cache from storage', err);
  }
  return null;
};

export const updateCachedQuery = async (
  queryKey: string,
  args: any,
  updater: (oldData: any) => any
) => {
  const key = getCacheKey(queryKey, args);
  let currentData = memoryCache[key];
  if (currentData === undefined) {
    currentData = await getCachedQuery(queryKey, args);
  }
  if (currentData !== undefined && currentData !== null) {
    const updated = updater(currentData);
    await saveCachedQuery(queryKey, args, updated);
  }
};

// --- Mutation Queue Management ---

export interface QueuedMutation {
  id: string;
  tempId?: string;
  // Account that created this item. Only that account may replay it.
  ownerId?: string;
  mutationKey: string;
  mutationPath: string;
  args: any;
  timestamp: number;
  retryCount?: number;
  // temp ids this item must wait on until they are mapped to server ids
  requiresIds?: string[];
  // items sharing a family collapse: only the latest desired state survives
  coalesceKey?: string;
}

// Older builds queued items without an ownerId; fall back to the userId the
// mutation was written for so existing queues stay safely attributed.
export const queuedItemOwner = (item: QueuedMutation): string | null => {
  if (item.ownerId) return item.ownerId;
  const uid = (item.args as any)?.userId;
  return typeof uid === 'string' ? uid : null;
};

export const queuedItemBelongsToAccount = (
  item: QueuedMutation,
  accountId: string | null | undefined
): boolean => !!accountId && queuedItemOwner(item) === String(accountId);

const QUEUE_KEY = 'OFFLINE_MUTATION_QUEUE';

const readQueueRaw = async (): Promise<QueuedMutation[]> => {
  const queueJson = await AsyncStorage.getItem(QUEUE_KEY);
  return queueJson ? JSON.parse(queueJson) : [];
};

const TEMP_ID_RE = /^temp_/;

const collectTempIds = (value: any, found: Set<string>) => {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((v) => collectTempIds(v, found));
    return;
  }
  Object.entries(value).forEach(([key, val]) => {
    // localId is intentionally the temp id (server-side idempotency key), not
    // a dependency that must be remapped before the item can run.
    if (key === 'localId') return;
    if (typeof val === 'string' && TEMP_ID_RE.test(val) && /id$/i.test(key)) {
      found.add(val);
    } else {
      collectTempIds(val, found);
    }
  });
};

// Mutations that express a desired end-state for a doc collapse in the queue:
// the newest one replaces older ones touching the same ids, so a start->pause
// ->resume tap sequence syncs exactly once with the final state instead of
// replaying every intermediate toggle.
const computeCoalesceKey = (mutationPath: string, args: any): string | undefined => {
  const targetId = args?.id || args?.todoId;
  if (mutationPath === 'todos:updateStatus' && targetId) return `status:${targetId}`;
  if (
    (mutationPath === 'todos:startTimer' ||
      mutationPath === 'todos:pauseTimer' ||
      mutationPath === 'todos:startSubtaskTimer' ||
      mutationPath === 'todos:pauseSubtaskTimer' ||
      mutationPath === 'todos:resetTimer') &&
    targetId
  ) {
    return `timerState:${targetId}`;
  }
  if (mutationPath === 'todos:setTimerRunState' && Array.isArray(args?.updates) && args.updates.length > 0) {
    const ids = args.updates.map((u: any) => u?.id).filter(Boolean).sort();
    return `timerState:${ids.join(',')}`;
  }
  return undefined;
};

const idsOfCoalesceKey = (key?: string): string[] => {
  if (!key) return [];
  const idx = key.indexOf(':');
  return idx >= 0 ? key.slice(idx + 1).split(',') : [];
};

export const pushMutationToQueue = (
  mutationKey: string,
  mutationPath: string,
  args: any,
  tempId?: string
): Promise<string | null> =>
  withQueueLock(async () => {
    try {
      const queue = await readQueueRaw();
      const ownerId = activeAccountId ?? undefined;
      const sameOwner = (item: QueuedMutation) =>
        (queuedItemOwner(item) ?? undefined) === ownerId;

      const now = Date.now();
      const dupe = queue.find((item) => {
        if (!sameOwner(item)) return false;
        if (tempId && item.tempId === tempId && item.mutationPath === mutationPath) return true;
        if (item.mutationPath === mutationPath && JSON.stringify(item.args) === JSON.stringify(args)) {
          return now - item.timestamp < 4000;
        }
        return false;
      });

      if (dupe) {
        console.log(`Suppressed duplicate queued mutation: ${mutationPath}`);
        return dupe.id;
      }

      const coalesceKey = computeCoalesceKey(mutationPath, args);
      let nextQueue = queue;
      if (coalesceKey) {
        const newIds = new Set(idsOfCoalesceKey(coalesceKey));
        const tempIds = new Set<string>();
        if (tempId) tempIds.add(tempId);
        collectTempIds(args, tempIds);
        // An older item is superseded when it targets the same doc (or an
        // overlapping set of docs) with a newer desired-state mutation.
        nextQueue = queue.filter((item) => {
          if (!item.coalesceKey || !sameOwner(item)) return true;
          const oldIds = new Set(idsOfCoalesceKey(item.coalesceKey));
          for (const t of tempIds) if (oldIds.has(t)) return false;
          for (const id of newIds) if (oldIds.has(id)) return false;
          return true;
        });
      }

      const requires = new Set<string>();
      collectTempIds(args, requires);

      const itemId = Date.now().toString() + Math.random().toString();
      nextQueue.push({
        id: itemId,
        tempId,
        ownerId,
        mutationKey,
        mutationPath,
        args,
        timestamp: now,
        retryCount: 0,
        coalesceKey,
        requiresIds: requires.size > 0 ? Array.from(requires) : undefined,
      });
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(nextQueue));
      notifyQueueChanged();
      return itemId;
    } catch (err) {
      console.warn('Failed to push to mutation queue', err);
      return null;
    }
  });

// Remove a single item once it has been successfully applied — the queue must
// never contain mutations the server already processed, even if the app dies
// mid-batch.
export const removeQueuedMutation = (id: string): Promise<void> =>
  withQueueLock(async () => {
    try {
      const queue = await readQueueRaw();
      const next = queue.filter((item) => item.id !== id);
      if (next.length !== queue.length) {
        await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
      }
    } catch (err) {
      console.warn('Failed to remove queued mutation', err);
    }
  });

export const bumpQueuedItemRetry = (id: string, retryCount: number): Promise<void> =>
  withQueueLock(async () => {
    try {
      const queue = await readQueueRaw();
      const idx = queue.findIndex((item) => item.id === id);
      if (idx >= 0) {
        queue[idx] = { ...queue[idx], retryCount };
        await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
      }
    } catch (err) {
      console.warn('Failed to bump queued mutation retry', err);
    }
  });

// Drop every queued item that still depends on a temp id whose owning create
// was dropped (or never made it). Without this, orphaned subtasks would sit at
// the queue head waiting on an id that will never be mapped, blocking every
// later mutation until the deferral timeout.
export const dropQueuedDependents = (tempId: string): Promise<void> =>
  withQueueLock(async () => {
    try {
      const queue = await readQueueRaw();
      const doomed = new Set<string>([tempId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const item of queue) {
          if (item.id && doomed.has(item.id)) continue;
          const deps = item.requiresIds || [];
          if (deps.some((t) => doomed.has(t)) || (item.tempId && doomed.has(item.tempId))) {
            doomed.add(item.id);
            if (item.tempId && !doomed.has(item.tempId)) {
              doomed.add(item.tempId);
              changed = true;
            }
            changed = true;
          }
        }
      }
      const next = queue.filter((item) => !doomed.has(item.id));
      if (next.length !== queue.length) {
        console.warn(`Dropping ${queue.length - next.length} queued mutation(s) orphaned by a failed create.`);
        await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
      }
    } catch (err) {
      console.warn('Failed to drop queued dependents', err);
    }
  });

export const getMutationQueue = (): Promise<QueuedMutation[]> =>
  withQueueLock(async () => {
    try {
      return await readQueueRaw();
    } catch (err) {
      return [];
    }
  });

// Sync manager entry point: only mutations owned by the active account.
export const getMutationQueueForAccount = (
  accountId: string | null | undefined
): Promise<QueuedMutation[]> =>
  withQueueLock(async () => {
    try {
      const queue = await readQueueRaw();
      return queue
        .filter((item) => queuedItemBelongsToAccount(item, accountId))
        .map((item) =>
          item.ownerId ? item : { ...item, ownerId: String(accountId) }
        );
    } catch (err) {
      return [];
    }
  });

// Re-attribute queued mutations when an anonymous/guest account is upgraded or
// linked to a signed-in account, so pending writes land on the account the
// user is actually using instead of being replayed under the old id.
export const retargetQueuedMutationsOwner = (
  fromId: string,
  toId: string
): Promise<number> =>
  withQueueLock(async () => {
    if (!fromId || !toId || fromId === toId) return 0;
    try {
      const queue = await readQueueRaw();
      const rewrite = (value: any): any => {
        if (Array.isArray(value)) return value.map(rewrite);
        if (value && typeof value === 'object') {
          const out: Record<string, any> = {};
          Object.entries(value).forEach(([k, v]) => {
            out[k] =
              (k === 'userId' || k === 'ownerId') && v === fromId
                ? toId
                : rewrite(v);
          });
          return out;
        }
        return value;
      };
      let changed = 0;
      const next = queue.map((item) => {
        const owner = queuedItemOwner(item);
        let referencesOld = owner === fromId;
        if (!referencesOld) {
          try {
            referencesOld = JSON.stringify(item.args ?? {}).includes(fromId);
          } catch {
            referencesOld = false;
          }
        }
        if (!referencesOld) return item;
        changed++;
        return { ...item, ownerId: toId, args: rewrite(item.args) };
      });
      if (changed > 0) {
        await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
        notifyQueueChanged();
      }
      return changed;
    } catch (err) {
      console.warn('Failed to retarget queued mutations', err);
      return 0;
    }
  });

export const clearMutationQueue = (): Promise<void> =>
  withQueueLock(async () => {
    try {
      await AsyncStorage.removeItem(QUEUE_KEY);
    } catch (err) {}
  });

export const setMutationQueue = (queue: QueuedMutation[]): Promise<void> =>
  withQueueLock(async () => {
    try {
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    } catch (err) {
      console.warn('Failed to set mutation queue', err);
    }
  });

// Remove an optimistic temp entry from all caches matching the given prefixes.
export const rollbackOptimisticEntry = (prefixes: string[], tempId: string) => {
  if (!tempId) return;
  pendingTempTodos.delete(tempId);
  delete pendingOverlays[tempId];
  Object.keys(memoryCache).forEach((key) => {
    if (prefixes.some((p) => key.startsWith(p)) && isActiveAccountCacheKey(key)) {
      const current = memoryCache[key];
      if (Array.isArray(current)) {
        const updated = current.filter((item: any) => item?._id !== tempId);
        if (updated.length !== current.length) {
          memoryCache[key] = updated;
          AsyncStorage.setItem(key, JSON.stringify(updated)).catch(() => {});
        }
      }
    }
  });
  notifyCacheChanged();
};

// --- Automatic Optimistic Local Store Execution ---

export const applyOptimisticMutation = (mutationPath: string, args: any): any => {
  const tempId = `temp_${Date.now()}_${Math.floor(Math.random() * 100000)}`;

  // Find and update all memoryCache entries matching specific prefixes.
  // Returns the exact keys touched so creates can register themselves for
  // re-injection into those specific query results.
  const updateMatchingCaches = (prefix: string, updater: (val: any, key: string) => any): string[] => {
    const touched: string[] = [];
    Object.keys(memoryCache).forEach((key) => {
      if (key.startsWith(prefix) && isActiveAccountCacheKey(key)) {
        touched.push(key);
        const current = memoryCache[key];
        if (current !== undefined) {
          const updated = updater(current, key);
          if (updated !== undefined) {
            memoryCache[key] = updated;
            AsyncStorage.setItem(key, JSON.stringify(updated)).catch(() => {});
          }
        }
      }
    });
    return touched;
  };

  switch (mutationPath) {
    // ─── TODOS ─────────────────────────────────────────────────────────────────
    case 'todos:addTodo': {
      const isSubtask = !!args.parentId;
      const isStartingNow = args.status === 'in_progress';
      const startTs = isStartingNow ? (args.timerStartTime ?? getServerNow()) : args.timerStartTime;
      const newTodo = {
        _id: tempId,
        _creationTime: Date.now(),
        ...args,
        status: args.status || 'not_started',
        ...(startTs !== undefined ? { timerStartTime: startTs } : {}),
        ...(isStartingNow
          ? {
              timerFirstStartTime: startTs,
              timerSegments: [{ startedAt: startTs }],
            }
          : {}),
        hashtags: args.hashtags || [],
        text: args.text || '',
        description: args.description || '',
      };

      // The server `todos.get` query only returns TOP-LEVEL items, so a
      // subtask must never be prepended to the top-level lists: injecting it
      // there made the home Kanban/checklist render every pending subtask as
      // an individual task until its queued add synced (long window on slow
      // networks). Subtasks only belong in their parent's getSubtasks cache.
      const touchedTodoKeys = isSubtask
        ? []
        : updateMatchingCaches('CACHE_todos_', (todosList) => {
            if (!Array.isArray(todosList)) return [newTodo];
            // If it already exists, replace; otherwise prepend
            return [newTodo, ...todosList.filter((t: any) => t._id !== tempId)];
          });

      // If it has a parent, also update getSubtasks cache
      if (args.parentId) {
        let touchedSubKeys = updateMatchingCaches('CACHE_todos.getSubtasks_', (subtasks) => {
          if (!Array.isArray(subtasks)) return [newTodo];
          return [...subtasks.filter((s: any) => s._id !== tempId), newTodo];
        });
        // Seed the parent's getSubtasks cache if it doesn't exist yet (e.g.
        // first-ever subtask for that parent, created offline), so the detail
        // modal shows it immediately.
        const subKey = getCacheKey('todos.getSubtasks', { parentId: args.parentId });
        if (!touchedSubKeys.includes(subKey) && memoryCache[subKey] === undefined) {
          memoryCache[subKey] = [newTodo];
          AsyncStorage.setItem(subKey, JSON.stringify([newTodo])).catch(() => {});
          touchedSubKeys = [...touchedSubKeys, subKey];
        }
        touchedTodoKeys.push(...touchedSubKeys);
      }

      // Save getById cache for immediate detail access
      const getByIdKey = getCacheKey('todos.getById', { id: tempId });
      memoryCache[getByIdKey] = newTodo;
      AsyncStorage.setItem(getByIdKey, JSON.stringify(newTodo)).catch(() => {});

      // Keep it re-injectable into query results that arrive from the server
      // before the queued add is replayed.
      registerPendingTemp(newTodo, [...touchedTodoKeys, getByIdKey]);

      notifyCacheChanged();
      return tempId;
    }

    case 'todos:setTimerRunState': {
      const updates = Array.isArray(args?.updates) ? args.updates : [];
      const openSeg = (prev: any[] | undefined, now: number) => {
        const next = Array.isArray(prev)
          ? prev.map((s) => ({
              startedAt: s.startedAt,
              ...(s.endedAt !== undefined ? { endedAt: s.endedAt } : {}),
            }))
          : [];
        if (next.length > 0 && next[next.length - 1].endedAt === undefined) {
          next[next.length - 1].endedAt = Math.max(next[next.length - 1].startedAt, now);
        }
        next.push({ startedAt: now });
        return next.slice(-64);
      };
      const closeSeg = (prev: any[] | undefined, fallbackStart: number | undefined, now: number) => {
        const next = Array.isArray(prev)
          ? prev.map((s) => ({
              startedAt: s.startedAt,
              ...(s.endedAt !== undefined ? { endedAt: s.endedAt } : {}),
            }))
          : [];
        if (next.length > 0) {
          if (next[next.length - 1].endedAt === undefined) {
            next[next.length - 1].endedAt = Math.max(next[next.length - 1].startedAt, now);
          }
          return next.slice(-64);
        }
        if (typeof fallbackStart === 'number') {
          return [{ startedAt: Math.min(fallbackStart, now), endedAt: now }];
        }
        return [];
      };
      const findCachedTodo = (id: string): any => {
        for (const key of Object.keys(memoryCache)) {
          if (!key.startsWith('CACHE_todos') || !isActiveAccountCacheKey(key)) continue;
          const cached = memoryCache[key];
          if (Array.isArray(cached)) {
            const found = cached.find((t: any) => t?._id === id);
            if (found) return found;
          } else if (cached && typeof cached === 'object' && cached._id === id) {
            return cached;
          }
        }
        return undefined;
      };

      const applyOne = (update: any, existing?: any) => {
        const now = getServerNow();
        const patch: Record<string, any> = { status: update.status };
        if (update.status === 'in_progress') {
          if (existing?.status === 'in_progress' && typeof existing?.timerStartTime === 'number') {
            return {};
          }
          patch.timerStartTime =
            typeof update.timerStartTime === 'number' ? update.timerStartTime : now;
          patch.timeLeftAtPause = undefined;
          patch.timerPausedAt = undefined;
          patch.timerSegments = Array.isArray(update.timerSegments)
            ? update.timerSegments.slice(-64)
            : openSeg(existing?.timerSegments, now);
          if (!existing?.timerFirstStartTime) {
            patch.timerFirstStartTime = now;
          }
          // Only infer count-up when we actually have the existing doc and confirmed
          // it has neither a countdown duration nor an explicit timerDirection.
          if (existing && !existing.timerDuration && !existing.timerDirection) {
            patch.timerDirection = 'up';
          }
        } else if (update.status === 'paused') {
          patch.timerStartTime = undefined;
          patch.timerPausedAt =
            typeof update.timerPausedAt === 'number' ? update.timerPausedAt : now;
          patch.timerSegments = Array.isArray(update.timerSegments)
            ? update.timerSegments.slice(-64)
            : closeSeg(existing?.timerSegments, existing?.timerStartTime, now);
          if (typeof update.timeLeftAtPause === 'number') {
            patch.timeLeftAtPause = update.timeLeftAtPause;
          }
        } else {
          patch.timerStartTime = undefined;
          patch.timerPausedAt = undefined;
          if (update.status === 'done') {
            patch.timeLeftAtPause = undefined;
            patch.completedAt = now;
            const closed = closeSeg(existing?.timerSegments, existing?.timerStartTime, now);
            if (closed.length > 0) patch.timerSegments = closed;
          } else if (update.status === 'not_started') {
            patch.timeLeftAtPause = undefined;
            patch.timerSegments = undefined;
          }
        }
        return patch;
      };

      updates.forEach((update: any) => {
        if (!update?.id) return;
        const existing = findCachedTodo(update.id);
        const patch = applyOne(update, existing);
        if (Object.keys(patch).length === 0) return;
        if (update.id.startsWith('temp_')) {
          patchTempTodo(update.id, patch);
        } else {
          setPendingOverlay(update.id, patch);
        }
      });

      updateMatchingCaches('CACHE_todos', (cached) => {
        if (Array.isArray(cached)) {
          return cached.map((item: any) => {
            const update = updates.find((u: any) => u?.id === item?._id);
            return update ? { ...item, ...applyOne(update, item) } : item;
          });
        } else if (cached && cached._id) {
          const update = updates.find((u: any) => u?.id === cached._id);
          return update ? { ...cached, ...applyOne(update, cached) } : cached;
        }
        return cached;
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'todos:updateTodo':
    case 'todos:updateStatus':
    case 'todos:setTimer':
    case 'todos:startTimer':
    case 'todos:pauseTimer':
    case 'todos:startSubtaskTimer':
    case 'todos:pauseSubtaskTimer':
    case 'todos:resetTimer':
    case 'todos:removeTimer':
    case 'todos:linkTask':
    case 'todos:linkProject': {
      const targetId = args.id || args.todoId;
      if (!targetId) break;

      let capturedPatch: Record<string, any> | null = null;
      const OVERLAY_KEYS = [
        'text',
        'description',
        'status',
        'priority',
        'dueDate',
        'date',
        'timerStartTime',
        'timerFirstStartTime',
        'timeLeftAtPause',
        'timerPausedAt',
        'timerSegments',
        'completedAt',
        'actualDurationMs',
        'timerDuration',
        'timerDirection',
        'projectId',
        'categoryId',
        'subCategoryId',
        'goalId',
        'hashtags',
        'repeatPeriod',
        'repeatCount',
        'location',
        'meetingLink'
      ];

      const patchTodo = (item: any) => {
        if (item._id !== targetId) return item;
        const updated = { ...item };

        const openLocalSeg = (prev: any[] | undefined, now: number) => {
          const next = Array.isArray(prev)
            ? prev.map((s) => ({
                startedAt: s.startedAt,
                ...(s.endedAt !== undefined ? { endedAt: s.endedAt } : {}),
              }))
            : [];
          if (next.length > 0 && next[next.length - 1].endedAt === undefined) {
            next[next.length - 1].endedAt = Math.max(next[next.length - 1].startedAt, now);
          }
          next.push({ startedAt: now });
          return next.slice(-64);
        };
        const closeLocalSeg = (prev: any[] | undefined, fallbackStart: number | undefined, now: number) => {
          const next = Array.isArray(prev)
            ? prev.map((s) => ({
                startedAt: s.startedAt,
                ...(s.endedAt !== undefined ? { endedAt: s.endedAt } : {}),
              }))
            : [];
          if (next.length > 0) {
            if (next[next.length - 1].endedAt === undefined) {
              next[next.length - 1].endedAt = Math.max(next[next.length - 1].startedAt, now);
            }
            return next.slice(-64);
          }
          if (typeof fallbackStart === 'number') {
            return [{ startedAt: Math.min(fallbackStart, now), endedAt: now }];
          }
          return [];
        };

        if (mutationPath === 'todos:updateStatus') {
          const now = getServerNow();
          updated.status = args.status;
          if (args.actualDurationMs !== undefined) {
            updated.actualDurationMs = args.actualDurationMs;
          }
          if (args.status === 'done') {
            const prevStart = updated.timerStartTime;
            updated.completedAt = now;
            updated.timerStartTime = undefined;
            updated.timeLeftAtPause = undefined;
            updated.timerPausedAt = undefined;
            const closed = closeLocalSeg(updated.timerSegments, prevStart, now);
            if (closed.length > 0) updated.timerSegments = closed;
          } else if (args.status === 'paused') {
            if (updated.timerStartTime) {
              const elapsed = Math.max(0, now - updated.timerStartTime);
              if (updated.timerDirection === 'up' || !updated.timerDuration) {
                updated.timeLeftAtPause = elapsed;
              } else {
                updated.timeLeftAtPause = Math.max(0, updated.timerDuration - elapsed);
              }
            }
            updated.timerPausedAt = now;
            updated.timerSegments = closeLocalSeg(updated.timerSegments, updated.timerStartTime, now);
            updated.timerStartTime = undefined;
            updated.completedAt = undefined;
          } else if (args.status === 'not_started') {
            updated.timerStartTime = undefined;
            updated.timeLeftAtPause = undefined;
            updated.timerPausedAt = undefined;
            updated.timerSegments = undefined;
            updated.completedAt = undefined;
          } else {
            updated.completedAt = undefined;
          }
        } else if (mutationPath === 'todos:startTimer' || mutationPath === 'todos:startSubtaskTimer') {
          const now = getServerNow();
          updated.status = 'in_progress';
          updated.timerStartTime = now;
          if (!updated.timerFirstStartTime) updated.timerFirstStartTime = now;
          updated.timeLeftAtPause = undefined;
          updated.timerPausedAt = undefined;
          updated.timerSegments = openLocalSeg(updated.timerSegments, now);
        } else if (mutationPath === 'todos:pauseTimer' || mutationPath === 'todos:pauseSubtaskTimer') {
          const now = getServerNow();
          updated.status = 'paused';
          if (updated.timerStartTime) {
            const elapsed = now - updated.timerStartTime;
            if (updated.timerDirection === 'up') {
              updated.timeLeftAtPause = (updated.timeLeftAtPause || 0) + elapsed;
            } else if (updated.timerDuration) {
              const currentLeft = updated.timeLeftAtPause !== undefined ? updated.timeLeftAtPause : updated.timerDuration;
              updated.timeLeftAtPause = Math.max(0, currentLeft - elapsed);
            }
          }
          updated.timerPausedAt = now;
          updated.timerSegments = closeLocalSeg(updated.timerSegments, updated.timerStartTime, now);
          updated.timerStartTime = undefined;
        } else if (mutationPath === 'todos:resetTimer') {
          updated.status = 'not_started';
          updated.timerStartTime = undefined;
          updated.timeLeftAtPause = undefined;
          updated.timerPausedAt = undefined;
          updated.timerSegments = undefined;
        } else if (mutationPath === 'todos:removeTimer') {
          updated.timerDuration = undefined;
          updated.timerDirection = undefined;
          updated.timerStartTime = undefined;
          updated.timeLeftAtPause = undefined;
          updated.timerPausedAt = undefined;
          updated.timerSegments = undefined;
          updated.status = 'not_started';
        } else if (mutationPath === 'todos:setTimer') {
          const newDuration = args.duration !== undefined ? args.duration : args.timerDuration;
          if (newDuration !== undefined) {
            const oldDuration = updated.timerDuration;
            updated.timerDuration = newDuration;
            if (updated.status === 'paused') {
              if (oldDuration !== undefined && updated.timeLeftAtPause !== undefined) {
                const diff = newDuration - oldDuration;
                updated.timeLeftAtPause = Math.max(0, updated.timeLeftAtPause + diff);
              } else {
                updated.timeLeftAtPause = newDuration;
              }
            } else if (updated.status === 'not_started') {
              updated.timeLeftAtPause = undefined;
            }
          }
          if (args.timerDirection !== undefined) {
            updated.timerDirection = args.timerDirection;
            if (args.timerDirection === 'up') {
              updated.timerDuration = 0;
            }
          }
          if (args.timerStartTime !== undefined) updated.timerStartTime = args.timerStartTime;
          if ('dueDate' in args) updated.dueDate = args.dueDate;
          if (args.date !== undefined) updated.date = args.date;
        } else if (mutationPath === 'todos:linkTask') {
          if ('categoryId' in args) updated.categoryId = args.categoryId;
          if ('subCategoryId' in args) updated.subCategoryId = args.subCategoryId;
          if ('projectId' in args) updated.projectId = args.projectId;
          if ('goalId' in args) updated.goalId = args.goalId;
        } else if (mutationPath === 'todos:linkProject') {
          if ('projectId' in args) updated.projectId = args.projectId;
        } else {
          // General updateTodo
          Object.assign(updated, args);
        }

        if (!capturedPatch) {
          capturedPatch = {};
          OVERLAY_KEYS.forEach((k) => {
            if ((updated as any)[k] !== (item as any)[k]) {
              capturedPatch![k] = (updated as any)[k];
            }
          });
        }

        return updated;
      };

      updateMatchingCaches('CACHE_todos', (cached, key) => {
        if (Array.isArray(cached)) {
          let next = cached.map(patchTodo);
          // The server `todos` get-query only returns top-level items: mirror
          // that by dropping an item the moment it is nested under a parent.
          if (mutationPath === 'todos:updateTodo' && args.parentId && key?.startsWith('CACHE_todos_')) {
            next = next.filter((t: any) => t._id !== targetId);
          }
          return next;
        } else if (cached && typeof cached === 'object' && cached._id === targetId) {
          return patchTodo(cached);
        }
        return cached;
      });

      // Record the optimistic field changes so they survive a server snapshot
      // replacement until the server echoes them back.
      if (capturedPatch && Object.keys(capturedPatch).length > 0) {
        if (targetId.startsWith('temp_')) {
          patchTempTodo(targetId, capturedPatch);
        } else {
          setPendingOverlay(targetId, capturedPatch);
        }
      }

      notifyCacheChanged();
      return { success: true };
    }

    case 'todos:deleteTodo': {
      const targetId = args.id || args.todoId;
      if (!targetId) break;

      recordDeletedTombstone(targetId);

      updateMatchingCaches('CACHE_todos', (cached) => {
        if (Array.isArray(cached)) {
          cached.forEach((t: any) => {
            if (t?.parentId === targetId) recordDeletedTombstone(t._id);
          });
          return cached.filter((t: any) => t._id !== targetId && t.parentId !== targetId);
        } else if (cached && typeof cached === 'object' && (cached._id === targetId || cached.parentId === targetId)) {
          return undefined;
        }
        return cached;
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'todos:deleteChecklistItem': {
      const targetId = args.id || args.todoId;
      if (!targetId) break;

      recordDeletedTombstone(targetId);

      // The item disappears, but its linked tasks survive (server unlinks them).
      updateMatchingCaches('CACHE_todos_', (list) => {
        if (!Array.isArray(list)) return list;
        return list
          .filter((t: any) => t._id !== targetId)
          .map((t: any) => (t.parentId === targetId ? { ...t, parentId: undefined } : t));
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'todos:addTaskChecklistItem': {
      const newCheck = {
        _id: tempId,
        _creationTime: Date.now(),
        todoId: args.todoId,
        userId: args.userId,
        text: args.text,
        isCompleted: false,
      };

      const touchedCheckKeys = updateMatchingCaches('CACHE_todos.getTaskChecklists_', (list) => {
        if (!Array.isArray(list)) return [newCheck];
        return [...list.filter((i: any) => i._id !== tempId), newCheck];
      });
      registerPendingTemp(newCheck, touchedCheckKeys);

      notifyCacheChanged();
      return tempId;
    }

    case 'todos:toggleTaskChecklistItem': {
      updateMatchingCaches('CACHE_todos.getTaskChecklists_', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((i: any) => (i._id === args.id ? { ...i, isCompleted: !i.isCompleted } : i));
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'todos:deleteTaskChecklistItem': {
      updateMatchingCaches('CACHE_todos.getTaskChecklists_', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((i: any) => i._id !== args.id);
      });

      notifyCacheChanged();
      return { success: true };
    }

    // ─── SPACES & CATEGORIES ───────────────────────────────────────────────────
    case 'projects:addCategory': {
      const newCat = {
        _id: tempId,
        _creationTime: Date.now(),
        ...args,
      };

      const touchedCatKeys = updateMatchingCaches('CACHE_projects.getCategories', (list) => {
        if (!Array.isArray(list)) return [newCat];
        return [...list.filter((c: any) => c._id !== tempId), newCat];
      });

      // Ensure default user query cache key is also seeded if touchedCatKeys was empty
      const defaultUserCatKey = args.userId ? getCacheKey('projects.getCategories', { userId: args.userId }) : getCacheKey('projects.getCategories', {});
      if (!touchedCatKeys.includes(defaultUserCatKey)) {
        const currentList = memoryCache[defaultUserCatKey];
        const nextList = Array.isArray(currentList) ? [...currentList.filter((c: any) => c._id !== tempId), newCat] : [newCat];
        memoryCache[defaultUserCatKey] = nextList;
        AsyncStorage.setItem(defaultUserCatKey, JSON.stringify(nextList)).catch(() => {});
        touchedCatKeys.push(defaultUserCatKey);
      }

      const getCatKey = getCacheKey('projects.getCategory', { id: tempId });
      memoryCache[getCatKey] = newCat;
      AsyncStorage.setItem(getCatKey, JSON.stringify(newCat)).catch(() => {});

      registerPendingTemp(newCat, [...touchedCatKeys, getCatKey]);

      notifyCacheChanged();
      return tempId;
    }

    case 'projects:updateCategory': {
      const catId = args.id;
      updateMatchingCaches('CACHE_projects.getCategories', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((c: any) => (c._id === catId ? { ...c, ...args } : c));
      });

      updateMatchingCaches('CACHE_projects.getCategory_', (cat) => {
        if (!cat || cat._id !== catId) return cat;
        return { ...cat, ...args };
      });

      notifyCacheChanged();
      return { success: true };
    }

        case 'projects:deleteCategory': {
      const catId = args.id;
      updateMatchingCaches('CACHE_projects.getCategories', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((c: any) => c._id !== catId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:linkCategoryToGoal': {
      const catId = args.id;
      updateMatchingCaches('CACHE_projects.getCategories', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((c: any) => (c._id === catId ? { ...c, goalId: args.goalId } : c));
      });

      updateMatchingCaches('CACHE_projects.getCategory_', (cat) => {
        if (!cat || cat._id !== catId) return cat;
        return { ...cat, goalId: args.goalId };
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:addSubCategory': {
      const newSub = {
        _id: tempId,
        _creationTime: Date.now(),
        ...args,
      };

      const touchedSubKeys = updateMatchingCaches('CACHE_projects.getSubCategories', (list) => {
        if (!Array.isArray(list)) return [newSub];
        return [...list.filter((s: any) => s._id !== tempId), newSub];
      });
      registerPendingTemp(newSub, touchedSubKeys);

      notifyCacheChanged();
      return tempId;
    }

    case 'projects:updateSubCategory': {
      const subId = args.id;
      updateMatchingCaches('CACHE_projects.getSubCategories', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((s: any) => (s._id === subId ? { ...s, ...args } : s));
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:deleteSubCategory': {
      const subId = args.id;
      updateMatchingCaches('CACHE_projects.getSubCategories', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((s: any) => s._id !== subId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    // ─── PROJECTS ──────────────────────────────────────────────────────────────
    case 'projects:addProject': {
      const newProj = {
        _id: tempId,
        _creationTime: Date.now(),
        ...args,
      };

      const touchedProjKeys = updateMatchingCaches('CACHE_projects.getProjects', (list) => {
        if (!Array.isArray(list)) return [newProj];
        return [...list.filter((p: any) => p._id !== tempId), newProj];
      });

      const metaKey = getCacheKey('projects.getProjectMetadata', { id: tempId });
      memoryCache[metaKey] = newProj;
      AsyncStorage.setItem(metaKey, JSON.stringify(newProj)).catch(() => {});

      registerPendingTemp(newProj, [...touchedProjKeys, metaKey]);

      notifyCacheChanged();
      return tempId;
    }

    case 'projects:updateProject': {
      const projId = args.id;
      updateMatchingCaches('CACHE_projects.getProjects', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((p: any) => (p._id === projId ? { ...p, ...args } : p));
      });

      updateMatchingCaches('CACHE_projects.getProject', (p) => {
        if (!p || p._id !== projId) return p;
        return { ...p, ...args };
      });

      notifyCacheChanged();
      return { success: true };
    }

        case 'projects:deleteProject': {
      const projId = args.id;
      updateMatchingCaches('CACHE_projects.getProjects', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((p: any) => p._id !== projId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:linkProjectToGoal': {
      const projId = args.id;
      updateMatchingCaches('CACHE_projects.getProjects', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((p: any) => (p._id === projId ? { ...p, goalId: args.goalId } : p));
      });

      updateMatchingCaches('CACHE_projects.getProject', (p) => {
        if (!p || p._id !== projId) return p;
        return { ...p, goalId: args.goalId };
      });

      notifyCacheChanged();
      return { success: true };
    }

    // ─── CATEGORY & PLANNER ITEMS ──────────────────────────────────────────────
    case 'projects:addCategoryItem': {
      const newItem = {
        _id: tempId,
        _creationTime: Date.now(),
        isCompleted: false,
        isExpanded: false,
        ...args,
      };

      const touchedItemKeys = updateMatchingCaches('CACHE_categoryItems', (list) => {
        if (!Array.isArray(list)) return [newItem];
        return [...list.filter((i: any) => i._id !== tempId), newItem];
      });
      registerPendingTemp(newItem, touchedItemKeys);

      notifyCacheChanged();
      return tempId;
    }

    case 'projects:updateCategoryItem': {
      const itemId = args.id;
      updateMatchingCaches('CACHE_categoryItems', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((i: any) => (i._id === itemId ? { ...i, ...args } : i));
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:deleteCategoryItem': {
      const itemId = args.id;
      updateMatchingCaches('CACHE_categoryItems', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((i: any) => i._id !== itemId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:addPlannerItem': {
      const newPlanner = {
        _id: tempId,
        _creationTime: Date.now(),
        isCompleted: false,
        ...args,
      };

      const touchedPlannerKeys = updateMatchingCaches('CACHE_plannerItems', (list) => {
        if (!Array.isArray(list)) return [newPlanner];
        return [...list.filter((i: any) => i._id !== tempId), newPlanner];
      });
      registerPendingTemp(newPlanner, touchedPlannerKeys);

      notifyCacheChanged();
      return tempId;
    }

    case 'projects:updatePlannerItem': {
      const itemId = args.id;
      updateMatchingCaches('CACHE_plannerItems', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((i: any) => (i._id === itemId ? { ...i, ...args } : i));
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:deletePlannerItem': {
      const itemId = args.id;
      updateMatchingCaches('CACHE_plannerItems', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((i: any) => i._id !== itemId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    // ─── PROJECT CHECKLISTS & RESOURCES ────────────────────────────────────────
    case 'projects:addChecklistItem': {
      const newCheck = {
        _id: tempId,
        _creationTime: Date.now(),
        projectId: args.projectId,
        text: args.text,
        isCompleted: false,
      };

      const touchedProjCheckKeys = updateMatchingCaches('CACHE_projects.getProjectChecklists', (list) => {
        if (!Array.isArray(list)) return [newCheck];
        return [...list.filter((i: any) => i._id !== tempId), newCheck];
      });
      registerPendingTemp(newCheck, touchedProjCheckKeys);

      notifyCacheChanged();
      return tempId;
    }

    case 'projects:toggleChecklistItem': {
      const itemId = args.id;
      updateMatchingCaches('CACHE_projects.getProjectChecklists', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((i: any) => (i._id === itemId ? { ...i, isCompleted: !i.isCompleted } : i));
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:deleteChecklistItem': {
      const itemId = args.id;
      updateMatchingCaches('CACHE_projects.getProjectChecklists', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((i: any) => i._id !== itemId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'projects:addResource': {
      const newRes = {
        _id: tempId,
        _creationTime: Date.now(),
        ...args,
      };

      const touchedResKeys = updateMatchingCaches('CACHE_projects.getProjectResources', (list) => {
        if (!Array.isArray(list)) return [newRes];
        return [...list.filter((r: any) => r._id !== tempId), newRes];
      });
      registerPendingTemp(newRes, touchedResKeys);

      notifyCacheChanged();
      return tempId;
    }

    case 'projects:deleteResource': {
      const resId = args.id;
      updateMatchingCaches('CACHE_projects.getProjectResources', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((r: any) => r._id !== resId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    // ─── GOALS & ACHIEVEMENTS ──────────────────────────────────────────────────
    case 'yearlyGoals:createGoal':
    case 'yearlyGoals:addGoal':
    case 'yearlyGoals:addMonthGoal':
    case 'yearlyGoals:addDayGoal': {
      const newGoal = {
        _id: tempId,
        _creationTime: Date.now(),
        isCompleted: false,
        ...args,
      };

      const prependGoal = (list: any) =>
        Array.isArray(list) ? [...list.filter((g: any) => g._id !== tempId), newGoal] : [newGoal];
      const touchedGoalKeys = [
        ...updateMatchingCaches('CACHE_yearlyGoals', prependGoal),
        ...updateMatchingCaches('CACHE_monthlyGoals', prependGoal),
        ...updateMatchingCaches('CACHE_dailyGoals', prependGoal),
      ];
      registerPendingTemp(newGoal, touchedGoalKeys);

      notifyCacheChanged();
      return tempId;
    }

    case 'yearlyGoals:updateGoal': {
      const goalId = args.id;
      updateMatchingCaches('CACHE_yearlyGoals', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((g: any) => (g._id === goalId ? { ...g, ...args } : g));
      });

      notifyCacheChanged();
      return { success: true };
    }

        case 'yearlyGoals:deleteGoal': {
      const goalId = args.id;
      updateMatchingCaches('CACHE_yearlyGoals', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((g: any) => g._id !== goalId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'aiGoals:saveArchitectGoals': {
      if (Array.isArray(args.goals)) {
        args.goals.forEach((g: any, index: number) => {
          const subTempId = `${tempId}_${index}`;
          const newGoal = {
            _id: subTempId,
            _creationTime: Date.now() + index,
            isCompleted: false,
            userId: args.userId,
            year: args.year,
            month: args.month,
            day: args.day,
            ...g,
          };
          const prependGoal = (list: any) =>
            Array.isArray(list) ? [...list.filter((x: any) => x._id !== subTempId), newGoal] : [newGoal];
          const touched = [
            ...updateMatchingCaches('CACHE_yearlyGoals', prependGoal),
            ...updateMatchingCaches('CACHE_monthlyGoals', prependGoal),
            ...updateMatchingCaches('CACHE_dailyGoals', prependGoal),
          ];
          registerPendingTemp(newGoal, touched);
        });
        notifyCacheChanged();
      }
      return tempId;
    }

    case 'yearlyGoals:createAchievement':
    case 'yearlyGoals:addAchievement':
    case 'yearlyGoals:addMonthAchievement':
    case 'yearlyGoals:addDayAchievement': {
      const newAch = {
        _id: tempId,
        _creationTime: Date.now(),
        isCompleted: false,
        ...args,
      };

      const prependAch = (list: any) =>
        Array.isArray(list) ? [...list.filter((a: any) => a._id !== tempId), newAch] : [newAch];
      const touchedAchKeys = [
        ...updateMatchingCaches('CACHE_yearlyAchievements', prependAch),
        ...updateMatchingCaches('CACHE_monthlyAchievements', prependAch),
        ...updateMatchingCaches('CACHE_dailyAchievements', prependAch),
      ];
      registerPendingTemp(newAch, touchedAchKeys);

      notifyCacheChanged();
      return tempId;
    }

    case 'yearlyGoals:updateAchievement': {
      const achId = args.id;
      updateMatchingCaches('CACHE_yearlyAchievements', (list) => {
        if (!Array.isArray(list)) return list;
        return list.map((a: any) => (a._id === achId ? { ...a, ...args } : a));
      });

      notifyCacheChanged();
      return { success: true };
    }

    case 'yearlyGoals:deleteAchievement': {
      const achId = args.id;
      updateMatchingCaches('CACHE_yearlyAchievements', (list) => {
        if (!Array.isArray(list)) return list;
        return list.filter((a: any) => a._id !== achId);
      });

      notifyCacheChanged();
      return { success: true };
    }

    // ─── AUTH / SETTINGS ───────────────────────────────────────────────────────
    case 'auth:updateSettings': {
      updateMatchingCaches('CACHE_auth.getUserSettings', (settings) => {
        if (!settings) return args;
        return { ...settings, ...args };
      });

      notifyCacheChanged();
      return { success: true };
    }

    default: {
      notifyCacheChanged();
      return tempId;
    }
  }

  return tempId;
};
