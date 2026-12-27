import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import {
  applyOverlay,
  getCacheKey,
  getPendingTempTodosForCacheKey,
  hasPendingTemp,
  isActiveAccountCacheKey,
  isDeletedTombstoned,
  memoryCache,
  reconcileOverlay,
  removeTempEntry,
  scheduleCachePersist,
  subscribeToCacheKey,
} from '@/utils/offlineStorage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from 'convex/react';
import { useEffect, useMemo, useRef, useState } from 'react';

const singleResultQueryKeys = [
  'auth.getUserSettings',
  'projects.getCategory',
  'projects.getProject',
  'projects.getProjectMetadata',
  'projects.getSubCategory',
  'spongy.getBotInsights',
  'spongy.getDaySnapshot',
  'spongy.getStreakRhythm',
  'todos.getById',
];

const isEmptySingleResultCache = (queryKey: string, value: any) =>
  singleResultQueryKeys.includes(queryKey) && Array.isArray(value) && value.length === 0;

// Cache persistence (debounced, account-scoped) lives in offlineStorage so an
// account switch cancels any pending write from the previous account.
const readMemoryCache = (key: string): any => {
  try {
    return memoryCache?.[key];
  } catch {
    return undefined;
  }
};

const findInListCaches = (prefix: string, id: string): any => {
  try {
    for (const k of Object.keys(memoryCache)) {
      if (!k.startsWith(prefix) || !isActiveAccountCacheKey(k)) continue;
      const list = memoryCache[k];
      if (Array.isArray(list)) {
        const found = list.find((item: any) => item?._id === id);
        if (found) return found;
      }
    }
  } catch {}
  return undefined;
};

const readCachedValue = (queryKey: string, args: any, cacheKey: string): any => {
  const memVal = readMemoryCache(cacheKey);
  if (memVal !== undefined && !isEmptySingleResultCache(queryKey, memVal)) {
    return memVal;
  }
  if (queryKey === 'todos.getById' && args?.id) {
    const found = findInListCaches('CACHE_todos', args.id);
    if (found) {
      memoryCache[cacheKey] = found;
      return found;
    }
  }
  if (queryKey === 'projects.getProjectMetadata' && args?.id) {
    const found = findInListCaches('CACHE_projects.getProjects', args.id);
    if (found) {
      memoryCache[cacheKey] = found;
      return found;
    }
  }
  return undefined;
};

function hasOfflineId(args: any): boolean {
  if (!args || typeof args !== 'object' || args === 'skip') return false;
  for (const key of Object.keys(args)) {
    if (key === 'localId') continue;
    const val = args[key];
    if (typeof val === 'string' && val.startsWith('temp_') && /id$/i.test(key)) {
      return true;
    } else if (typeof val === 'object' && val !== null) {
      if (hasOfflineId(val)) return true;
    }
  }
  return false;
}

function withPendingState(cacheKey: string, data: any, isServerData: boolean = false): any {
  if (data === undefined || data === null) return data;

  if (Array.isArray(data)) {
    const fresh = data.filter((item: any) => {
      const id = item?._id;
      if (!id) return false;
      if (isDeletedTombstoned(id)) return false;
      return !(typeof id === 'string' && id.startsWith('temp_') && !hasPendingTemp(id));
    });

    const merged = fresh
      .map((item: any) => {
        if (item && typeof item === 'object') {
          if (isServerData) reconcileOverlay(item);
          return applyOverlay(item);
        }
        return item;
      })
      .filter(Boolean);

    const seen = new Set(merged.map((i: any) => i?._id));
    const serverLocalIds = new Set(
      merged.map((i: any) => i?.localId).filter((l: any) => typeof l === 'string' && l.startsWith('temp_'))
    );
    const temps = getPendingTempTodosForCacheKey(cacheKey).filter((t: any) => {
      if (seen.has(t._id)) return false;
      if (serverLocalIds.has(t._id)) {
        setTimeout(() => {
          removeTempEntry(t._id).catch(() => {});
        }, 0);
        return false;
      }
      return true;
    });
    if (temps.length > 0) return [...temps, ...merged];
    return merged;
  }

  if (typeof data === 'object' && data?._id) {
    if (isServerData) reconcileOverlay(data);
    return applyOverlay(data);
  }

  return data;
}

export function useOfflineQuery<T = any>(queryKey: string, queryFn: any, args?: any): T | undefined {
  const isSkipped = args === 'skip';
  const convexArgs = isSkipped || hasOfflineId(args) ? 'skip' : args;
  const convexData = useQuery(queryFn, convexArgs);
  const cacheKey = getCacheKey(queryKey, args);
  const argsRef = useRef(args);
  argsRef.current = args;

  const isConnected = useNetworkStatus();
  const isOffline = !isConnected;

  const [prevCacheKey, setPrevCacheKey] = useState(cacheKey);
  const [offlineData, setOfflineData] = useState<any>(() => {
    if (isSkipped) return undefined;
    return readCachedValue(queryKey, args, cacheKey);
  });

  if (cacheKey !== prevCacheKey) {
    setPrevCacheKey(cacheKey);
    setOfflineData(isSkipped ? undefined : readCachedValue(queryKey, args, cacheKey));
  }

  // Only read AsyncStorage when the in-memory cache is cold for this key.
  useEffect(() => {
    if (isSkipped) return;
    const warm = readMemoryCache(cacheKey);
    if (warm !== undefined && !isEmptySingleResultCache(queryKey, warm)) {
      return;
    }
    let cancelled = false;
    AsyncStorage.getItem(cacheKey)
      .then((value) => {
        if (cancelled || !value) return;
        try {
          const parsed = JSON.parse(value);
          if (!isEmptySingleResultCache(queryKey, parsed)) {
            memoryCache[cacheKey] = parsed;
            setOfflineData(parsed);
          }
        } catch {
          // ignore parse error
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cacheKey, queryKey, isSkipped]);

  // Key-scoped cache subscription with stable deps (no inline args churn).
  useEffect(() => {
    if (isSkipped) return;
    return subscribeToCacheKey(cacheKey, () => {
      const memVal = readCachedValue(queryKey, argsRef.current, cacheKey);
      if (memVal !== undefined) {
        setOfflineData(memVal);
      }
    });
  }, [cacheKey, isSkipped, queryKey]);

  // Update in-memory cache immediately and debounce persistence off-gesture.
  useEffect(() => {
    if (convexData !== undefined && !isSkipped) {
      memoryCache[cacheKey] = convexData;
      scheduleCachePersist(cacheKey, convexData);
    }
  }, [convexData, cacheKey, isSkipped]);

  return useMemo(() => {
    if (isSkipped) return undefined;
    const base = isOffline
      ? offlineData !== undefined
        ? offlineData
        : !singleResultQueryKeys.includes(queryKey)
          ? []
          : offlineData
      : convexData !== undefined
        ? convexData
        : offlineData;

    const isServer = !isOffline && convexData !== undefined && base === convexData;
    return withPendingState(cacheKey, base, isServer) as T | undefined;
  }, [cacheKey, isSkipped, isOffline, convexData, offlineData, queryKey]);
}
