import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import CardParticleField from './CardParticleField';
import { getServerNow } from '@/utils/offlineStorage';

const formatTime = (ms: number) => {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = minutes.toString().padStart(2, '0');
  if (hours > 0) return `${hours.toString().padStart(2, '0')}:${mm}`;
  return `${mm}:${seconds.toString().padStart(2, '0')}`;
};

export interface TimelineTimerState {
  isRunning: boolean;
  isPaused: boolean;
  isCountDown: boolean;
  /** 0..1 fill of the countdown, null for a stopwatch. */
  progress: number | null;
  label: string | null;
}

export function useTimelineTimer(task: any): TimelineTimerState {
  const status = task?.status;
  const isRunning = status === 'in_progress';
  const isPaused = status === 'paused';
  const [now, setNow] = useState(() => getServerNow());

  useEffect(() => {
    if (!isRunning) return;
    setNow(getServerNow());
    const interval = setInterval(() => setNow(getServerNow()), 1000);
    return () => clearInterval(interval);
  }, [isRunning]);

  const isCountUp = task?.timerDirection === 'up';
  const duration: number = task?.timerDuration || 0;

  if (isRunning && task?.timerStartTime) {
    const elapsed = Math.max(0, now - task.timerStartTime);
    if (isCountUp || duration <= 0) {
      return { isRunning, isPaused, isCountDown: false, progress: null, label: formatTime(elapsed) };
    }
    const left = Math.max(0, duration - elapsed);
    return {
      isRunning,
      isPaused,
      isCountDown: true,
      progress: left === 0 ? 1 : Math.min(1, elapsed / duration),
      label: formatTime(left),
    };
  }

  if (isPaused) {
    const paused = task?.timeLeftAtPause ?? 0;
    if (isCountUp || duration <= 0) {
      return { isRunning, isPaused, isCountDown: false, progress: null, label: formatTime(paused) };
    }
    const left = paused > 0 ? paused : duration;
    return {
      isRunning,
      isPaused,
      isCountDown: true,
      progress: Math.min(1, Math.max(0, duration - left) / duration),
      label: formatTime(left),
    };
  }

  return { isRunning, isPaused, isCountDown: !isCountUp, progress: null, label: null };
}

/** Crystal dust that fills a running or paused block from the bottom (countdown) or drifts (stopwatch). */
export const TimelineBlockParticles: React.FC<{ timer: TimelineTimerState }> = ({ timer }) => {
  if (!timer.isRunning && !timer.isPaused) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <CardParticleField
        progress={timer.progress ?? 0}
        isRunning={timer.isRunning}
        isCountDown={timer.isCountDown}
      />
    </View>
  );
};

interface TimerControlProps {
  timer: TimelineTimerState;
  color: string;
  compact?: boolean;
  onRun: () => void;
  onPause: () => void;
}

/** Live time readout with a play / pause button for a Timeline block. */
export const TimelineTimerControl: React.FC<TimerControlProps> = ({ timer, color, compact, onRun, onPause }) => (
  <View style={styles.row}>
    {timer.label ? (
      <Text style={[styles.label, { color, fontSize: compact ? 9 : 10.5 }]}>{timer.label}</Text>
    ) : null}
    <TouchableOpacity
      onPress={timer.isRunning ? onPause : onRun}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={[styles.btn, { backgroundColor: color, width: compact ? 16 : 20, height: compact ? 16 : 20 }]}
      accessibilityRole="button"
    >
      <Ionicons name={timer.isRunning ? 'pause' : 'play'} size={compact ? 9 : 11} color="#0E0E0B" />
    </TouchableOpacity>
  </View>
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  label: { fontWeight: '800', fontVariant: ['tabular-nums'] },
  btn: { borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});

export const TaskBlockParticles: React.FC<{ task: any }> = ({ task }) => {
  const timer = useTimelineTimer(task);
  return <TimelineBlockParticles timer={timer} />;
};

export const TaskBlockTimer: React.FC<{
  task: any;
  color: string;
  compact?: boolean;
  onRun: () => void;
  onPause: () => void;
}> = ({ task, ...rest }) => {
  const timer = useTimelineTimer(task);
  return <TimelineTimerControl timer={timer} {...rest} />;
};
