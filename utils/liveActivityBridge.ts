import { Platform } from 'react-native';

export interface LiveTimerActivityPayload {
  taskId: string;
  title: string;
  subtitle?: string;
  startedAtMs: number;
  endAtMs?: number;
  direction: 'up' | 'down';
  paused: boolean;
  progressPct?: number;
}

interface ExpoLiveActivityModule {
  startActivity?: (state: any, config?: any) => string | undefined;
  updateActivity?: (id: string, state: any) => void;
  stopActivity?: (id: string, state?: any) => void;
}

let liveActivityMod: ExpoLiveActivityModule | null | undefined;
let activeActivityId: string | null = null;
let activeTaskId: string | null = null;

function getLiveActivityModule(): ExpoLiveActivityModule | null {
  if (Platform.OS !== 'ios') return null;
  if (liveActivityMod !== undefined) return liveActivityMod;
  try {
    liveActivityMod = require('expo-live-activity') as ExpoLiveActivityModule;
  } catch {
    liveActivityMod = null;
  }
  return liveActivityMod;
}

export function isLiveActivityAvailable(): boolean {
  const mod = getLiveActivityModule();
  return Boolean(mod && typeof mod.startActivity === 'function');
}

export function syncIosLiveActivity(payload: LiveTimerActivityPayload | null): void {
  const mod = getLiveActivityModule();
  if (!mod) return;

  try {
    if (!payload) {
      if (activeActivityId && mod.stopActivity) {
        mod.stopActivity(activeActivityId);
      }
      activeActivityId = null;
      activeTaskId = null;
      return;
    }

    const state = {
      title: payload.title,
      subtitle: payload.subtitle || (payload.paused ? 'Paused' : 'Focus session'),
      progressBar:
        payload.direction === 'down' && payload.endAtMs
          ? { date: payload.endAtMs }
          : undefined,
    };

    if (activeActivityId && activeTaskId === payload.taskId && mod.updateActivity) {
      mod.updateActivity(activeActivityId, state);
      return;
    }

    if (activeActivityId && mod.stopActivity) {
      mod.stopActivity(activeActivityId);
      activeActivityId = null;
    }

    if (mod.startActivity) {
      activeActivityId =
        mod.startActivity(state, {
          deepLinkUrl: `nizamapp://task/${payload.taskId}`,
        }) || null;
      activeTaskId = activeActivityId ? payload.taskId : null;
    }
  } catch {
    activeActivityId = null;
    activeTaskId = null;
  }
}

export function stopIosLiveActivity(): void {
  syncIosLiveActivity(null);
}
