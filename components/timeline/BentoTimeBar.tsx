import React, { useEffect, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { BentoSwatch } from './bentoPalette';
import type { CardTimeVisual } from './bentoCardState';

interface BentoCheckButtonProps {
  done: boolean;
  isTimeUp: boolean;
  swatch: BentoSwatch;
  compact: boolean;
  isArabic: boolean;
  onPress: () => void;
}

export const BentoCheckButton: React.FC<BentoCheckButtonProps> = ({
  done,
  isTimeUp,
  swatch,
  compact,
  isArabic,
  onPress,
}) => {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePress = (e: any) => {
    e?.stopPropagation?.();
    scale.value = withSequence(
      withTiming(0.84, { duration: 75 }),
      withSpring(1, { damping: 12, stiffness: 320 })
    );
    if (!done) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else {
      Haptics.selectionAsync().catch(() => {});
    }
    onPress();
  };

  const size = compact ? 20 : 24;

  return (
    <TouchableOpacity
      onPress={handlePress}
      activeOpacity={0.85}
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: done }}
      accessibilityLabel={
        done
          ? isArabic
            ? 'تم الإنجاز'
            : 'Completed'
          : isArabic
          ? 'تحديد كمكتمل'
          : 'Mark complete'
      }
    >
      <Animated.View
        style={[
          styles.check,
          animatedStyle,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderColor: done
              ? swatch.doneCheckBg
              : isTimeUp
              ? swatch.timeUpRing
              : swatch.ink + '66',
            backgroundColor: done
              ? swatch.doneCheckBg
              : isTimeUp
              ? swatch.timeUpTint
              : swatch.ink + '0A',
          },
        ]}
      >
        {done ? (
          <Ionicons
            name="checkmark"
            size={compact ? 12 : 14}
            color={swatch.doneCheckIcon}
          />
        ) : null}
      </Animated.View>
    </TouchableOpacity>
  );
};

interface BentoTimeBarProps {
  state: CardTimeVisual;
  swatch: BentoSwatch;
  isArabic: boolean;
  compact?: boolean;
  dashCount?: number;
}

export const BentoTimeBar: React.FC<BentoTimeBarProps> = ({
  state,
  swatch,
  isArabic,
  compact = false,
  dashCount,
}) => {
  const [trackWidth, setTrackWidth] = useState(0);
  const glide = useSharedValue(0);

  const height = compact ? 3 : 4;
  const resolvedDashCount = dashCount ?? (compact ? 6 : 10);

  useEffect(() => {
    if (state.kind === 'progressed' && state.isIndeterminate && trackWidth > 0) {
      glide.value = 0;
      glide.value = withRepeat(
        withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
        -1,
        true
      );
      return () => {
        cancelAnimation(glide);
      };
    }
    cancelAnimation(glide);
    glide.value = 0;
  }, [state.kind, state.isIndeterminate, trackWidth, glide]);

  const indeterminateStyle = useAnimatedStyle(() => {
    const segW = trackWidth * 0.34;
    const travel = Math.max(0, trackWidth - segW);
    const tx = isArabic ? -glide.value * travel : glide.value * travel;
    return {
      width: segW,
      transform: [{ translateX: tx }],
    };
  });

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - trackWidth) > 0.5) {
      setTrackWidth(w);
    }
  };

  if (state.kind === 'no_time') {
    return (
      <View
        style={[
          styles.dashRow,
          { gap: compact ? 4 : 5, height },
        ]}
        pointerEvents="none"
      >
        {Array.from({ length: resolvedDashCount }).map((_, idx) => (
          <View
            key={idx}
            style={[
              styles.dashItem,
              {
                height: compact ? 2 : 2.5,
                backgroundColor: swatch.noTimeRail,
              },
            ]}
          />
        ))}
      </View>
    );
  }

  if (state.kind === 'upcoming') {
    return (
      <View
        style={[
          styles.track,
          {
            height,
            backgroundColor: swatch.progressTrack,
            flexDirection: isArabic ? 'row-reverse' : 'row',
          },
        ]}
        pointerEvents="none"
      >
        <View
          style={[
            styles.upcomingPip,
            {
              width: 5,
              height,
              backgroundColor: swatch.ink + '45',
            },
          ]}
        />
      </View>
    );
  }

  if (state.kind === 'progressed' && state.isIndeterminate) {
    return (
      <View
        onLayout={handleLayout}
        style={[
          styles.track,
          {
            height,
            backgroundColor: swatch.progressTrack,
            flexDirection: isArabic ? 'row-reverse' : 'row',
          },
        ]}
        pointerEvents="none"
      >
        {trackWidth > 0 ? (
          <Animated.View
            style={[
              styles.fill,
              indeterminateStyle,
              {
                height,
                backgroundColor: swatch.progressFill,
              },
            ]}
          />
        ) : null}
      </View>
    );
  }

  let fillWidthPct = '100%';
  let fillColor = swatch.progressFill;

  if (state.kind === 'done') {
    fillWidthPct = '100%';
    fillColor = swatch.doneBarFill;
  } else if (state.kind === 'time_up') {
    fillWidthPct = '100%';
    fillColor = swatch.timeUpBarFill;
  } else if (state.kind === 'paused') {
    fillWidthPct = `${Math.max(5, Math.min(100, Math.round((state.progress ?? 0.3) * 100)))}%`;
    fillColor = swatch.pausedFill;
  } else {
    fillWidthPct = `${Math.max(5, Math.min(100, Math.round((state.progress ?? 0) * 100)))}%`;
    fillColor = swatch.progressFill;
  }

  return (
    <View
      style={[
        styles.track,
        {
          height,
          backgroundColor: swatch.progressTrack,
          flexDirection: isArabic ? 'row-reverse' : 'row',
        },
      ]}
      pointerEvents="none"
    >
      <View
        style={[
          styles.fill,
          {
            width: fillWidthPct as `${number}%`,
            height,
            backgroundColor: fillColor,
          },
        ]}
      />
    </View>
  );
};

interface BentoStateCueProps {
  state: CardTimeVisual;
  swatch: BentoSwatch;
  isArabic: boolean;
  compact?: boolean;
  fontFamily: string;
}

export const BentoStateCue: React.FC<BentoStateCueProps> = ({
  state,
  swatch,
  isArabic,
  compact = false,
  fontFamily,
}) => {
  const text = compact ? state.compactLabel : state.label;
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (state.kind === 'progressed' && state.isLive) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(0.35, { duration: 900, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        false
      );
      return () => {
        cancelAnimation(pulse);
      };
    }
    cancelAnimation(pulse);
    pulse.value = 1;
  }, [state.kind, state.isLive, pulse]);

  const pulseDotStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
  }));

  if (!text) return null;

  const rowDir = isArabic ? 'row-reverse' : 'row';

  if (state.kind === 'done') {
    const hasPill = swatch.doneCueBg !== 'transparent';
    return (
      <View
        style={[
          styles.cueRow,
          hasPill && styles.timeUpPill,
          { flexDirection: rowDir },
          hasPill && { backgroundColor: swatch.doneCueBg },
        ]}
      >
        <Ionicons name="checkmark-circle" size={11} color={swatch.doneText} />
        <Text
          numberOfLines={1}
          style={[styles.cueText, { color: swatch.doneText, fontFamily }]}
        >
          {text}
        </Text>
      </View>
    );
  }

  if (state.kind === 'progressed') {
    return (
      <View style={[styles.cueRow, { flexDirection: rowDir }]}>
        <Animated.View
          style={[
            styles.liveDot,
            pulseDotStyle,
            { backgroundColor: swatch.ink },
          ]}
        />
        <Text
          numberOfLines={1}
          style={[styles.cueText, styles.tabular, { color: swatch.ink, fontFamily }]}
        >
          {text}
        </Text>
      </View>
    );
  }

  if (state.kind === 'paused') {
    return (
      <View style={[styles.cueRow, { flexDirection: rowDir }]}>
        <Ionicons name="pause" size={10} color={swatch.inkSoft} />
        <Text
          numberOfLines={1}
          style={[styles.cueText, styles.tabular, { color: swatch.inkSoft, fontFamily }]}
        >
          {text}
        </Text>
      </View>
    );
  }

  if (state.kind === 'time_up') {
    return (
      <View
        style={[
          styles.cueRow,
          styles.timeUpPill,
          { flexDirection: rowDir, backgroundColor: swatch.timeUpCueBg },
        ]}
      >
        <Ionicons name="time-outline" size={10} color={swatch.timeUpText} />
        <Text
          numberOfLines={1}
          style={[styles.cueText, { color: swatch.timeUpText, fontFamily }]}
        >
          {text}
        </Text>
      </View>
    );
  }

  if (state.kind === 'upcoming') {
    return (
      <View style={[styles.cueRow, { flexDirection: rowDir }]}>
        <Text
          numberOfLines={1}
          style={[styles.cueText, styles.tabular, { color: swatch.inkSoft, fontFamily }]}
        >
          {text}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.cueRow, { flexDirection: rowDir }]}>
      <Ionicons name="infinite-outline" size={11} color={swatch.inkSoft} />
      <Text
        numberOfLines={1}
        style={[styles.cueText, { color: swatch.inkSoft, fontFamily }]}
      >
        {text}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  check: {
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    width: '100%',
    borderRadius: 999,
    overflow: 'hidden',
    alignItems: 'center',
  },
  fill: {
    borderRadius: 999,
  },
  upcomingPip: {
    borderRadius: 999,
  },
  dashRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
  },
  dashItem: {
    flex: 1,
    borderRadius: 2,
  },
  cueRow: {
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  cueText: {
    fontSize: 10,
    fontWeight: '800',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  timeUpPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
});
