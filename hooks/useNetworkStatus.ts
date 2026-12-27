import NetInfo from '@react-native-community/netinfo';
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let isConnectedState = true;
let isInitialized = false;
let unsubscribeNetInfo: (() => void) | null = null;
const listeners = new Set<Listener>();

function ensureStarted() {
  if (isInitialized) return;
  isInitialized = true;

  NetInfo.fetch()
    .then((state) => {
      const next = state.isConnected ?? true;
      if (next !== isConnectedState) {
        isConnectedState = next;
        listeners.forEach((l) => l());
      }
    })
    .catch(() => {});

  unsubscribeNetInfo = NetInfo.addEventListener((state) => {
    const next = state.isConnected ?? true;
    if (next !== isConnectedState) {
      isConnectedState = next;
      listeners.forEach((l) => l());
    }
  });
}

function subscribe(listener: Listener): () => void {
  ensureStarted();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && unsubscribeNetInfo) {
      unsubscribeNetInfo();
      unsubscribeNetInfo = null;
      isInitialized = false;
    }
  };
}

function getSnapshot(): boolean {
  return isConnectedState;
}

export function getIsConnectedSync(): boolean {
  ensureStarted();
  return isConnectedState;
}

export function useNetworkStatus(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
