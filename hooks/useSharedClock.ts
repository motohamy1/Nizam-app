import { getServerNow } from '@/utils/offlineStorage';
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let currentTick = getServerNow();
let intervalId: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<Listener>();

function emit() {
  currentTick = getServerNow();
  listeners.forEach((l) => l());
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  if (intervalId === null) {
    currentTick = getServerNow();
    intervalId = setInterval(emit, 1000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
  };
}

function getSnapshot(): number {
  return currentTick;
}

export function useSharedSecondTick(enabled: boolean = true): number {
  return useSyncExternalStore(
    enabled ? subscribe : noopSubscribe,
    getSnapshot,
    getSnapshot
  );
}

const noopSubscribe = () => () => {};
