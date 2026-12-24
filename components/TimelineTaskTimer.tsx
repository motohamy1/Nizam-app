import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import CardParticleField from './CardParticleField';
import { getServerNow } from '@/utils/offlineStorage';
import { textOn } from '@/utils/colorUtils';

const formatTime = (ms: number) => {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const mm = minutes.toString().padStart(2, '0');
  if (hours > 0) return `${hours.toString().padStart(2, '0')}:${mm}`;
  return `${mm}:${seconds.toString().padStart(2, '0')}`;
};

const formatPlannedDuration = (ms: number) => {
  const totalMinutes = Math.max(1, Math.round(ms / 60000));
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
};

export interface TimelineTimerState {
  isRunning: boolean;
  isPaused: boolean;
  isCountDown: boolean;
  /** 0..1 fill of the countdown, null for a stopwatch. */
  progress: number | null;
  label: string | null;
  plannedLabel: string | null;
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

  const duration: number = task?.timerDuration || 0;
  const isCountUp = task?.timerDirection === 'up' || duration <= 0;
  const plannedLabel = !isCountUp && duration > 0 ? formatPlannedDuration(duration) : null;

  if (isRunning && task?.timerStartTime) {
    const elapsed = Math.max(0, now - task.timerStartTime);
    if (isCountUp) {
      return {
        isRunning,
        isPaused,
        isCountDown: false,
        progress: null,
        label: formatTime(elapsed),
        plannedLabel,
      };
    }
    const left = Math.max(0, duration - elapsed);
    return {
      isRunning,
      isPaused,
      isCountDown: true,
      progress: left === 0 ? 1 : Math.min(1, elapsed / duration),
      label: formatTime(left),
      plannedLabel,
    };
  }

  if (isPaused) {
    const paused = task?.timeLeftAtPause ?? 0;
    if (isCountUp) {
      return {
        isRunning,
        isPaused,
        isCountDown: false,
        progress: null,
        label: formatTime(paused),
        plannedLabel,
      };
    }
    const left = paused > 0 ? paused : duration;
    return {
      isRunning,
      isPaused,
      isCountDown: true,
      progress: Math.min(1, Math.max(0, duration - left) / duration),
      label: formatTime(left),
      plannedLabel,
    };
  }

  return {
    isRunning,
    isPaused,
    isCountDown: !isCountUp,
    progress: null,
    label: null,
    plannedLabel,
  };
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
  buttonIconColor?: string;
  isArabic?: boolean;
  showStatusText?: boolean;
  onRun: () => void;
  onPause: () => void;
}

/** Live time readout with a play / pause / resume button for a Timeline block. */
export const TimelineTimerControl: React.FC<TimerControlProps> = ({
  timer,
  color,
  compact,
  buttonIconColor,
  isArabic = false,
  showStatusText = false,
  onRun,
  onPause,
}) => {
  const iconColor = buttonIconColor ?? textOn(color, '#0E0E0B', '#FFFFFF');
  const displayLabel =
    timer.label ||
    (showStatusText && timer.isPaused
      ? isArabic
        ? 'موقوف'
        : 'Paused'
      : showStatusText && timer.isRunning
      ? isArabic
        ? 'نشط'
        : 'Live'
      : null);

  return (
    <View style={styles.row}>
      {displayLabel ? (
        <View
          style={[
            timer.isPaused && styles.pausedChip,
            timer.isPaused && { borderColor: color + '66' },
          ]}
        >
          <Text style={[styles.label, { color, fontSize: compact ? 9 : 10.5 }]}>
            {timer.isPaused && !compact && showStatusText
              ? `${isArabic ? 'موقوف' : 'PAUSED'} ${displayLabel}`
              : displayLabel}
          </Text>
        </View>
      ) : null}
      <TouchableOpacity
        onPress={(e) => {
          e.stopPropagation?.();
          if (timer.isRunning) onPause();
          else onRun();
        }}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={[
          styles.btn,
          {
            backgroundColor: timer.isPaused ? 'transparent' : color,
            borderWidth: timer.isPaused ? 1.5 : 0,
            borderColor: color,
            width: compact ? 18 : 22,
            height: compact ? 18 : 22,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel={
          timer.isRunning
            ? isArabic
              ? 'إيقاف مؤقت'
              : 'Pause'
            : timer.isPaused
            ? isArabic
              ? 'متابعة'
              : 'Continue'
            : isArabic
            ? 'بدء'
            : 'Start'
        }
      >
        <Ionicons
          name={timer.isRunning ? 'pause' : 'play'}
          size={compact ? 9 : 11}
          color={timer.isPaused ? color : iconColor}
        />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pausedChip: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  label: { fontWeight: '800', fontVariant: ['tabular-nums'] },
  btn: { borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});

export const TaskBlockParticles: React.FC<{ task: any }> = ({ task }) => {
  const timer = useTimelineTimer(task);
  return <TimelineBlockParticles timer={timer} />;
};

export const TaskBlockTimer: React.FC<{
  task: any;
  color: string;
  compact?: boolean;
  buttonIconColor?: string;
  isArabic?: boolean;
  showStatusText?: boolean;
  onRun: () => void;
  onPause: () => void;
}> = ({ task, ...rest }) => {
  const timer = useTimelineTimer(task);
  return <TimelineTimerControl timer={timer} {...rest} />;
};
