import React, { useEffect } from 'react';
import { Image, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';

interface SpongyCornerDockProps {
  isRecording: boolean;
  isProcessing: boolean;
  duration: number;
  queuedCount: number;
  isArabic: boolean;
  bottomOffset: number;
  size?: number;
  onTapVoice: () => void;
  onHoldChat: () => void;
}

const SPONGY_CORNER_IMG = require('@/assets/images/spongy/spongy-corner.png');

function formatRecTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const SpongyCornerDock: React.FC<SpongyCornerDockProps> = ({
  isRecording,
  isProcessing,
  duration,
  queuedCount,
  isArabic,
  bottomOffset,
  size = 136,
  onTapVoice,
  onHoldChat,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const scale = useSharedValue(1);
  const ripple = useSharedValue(0);

  useEffect(() => {
    if (isRecording || isProcessing) {
      scale.value = withRepeat(
        withSequence(
          withTiming(1.06, { duration: 600 }),
          withTiming(1.0, { duration: 600 })
        ),
        -1,
        true
      );
      ripple.value = 0;
      ripple.value = withRepeat(withTiming(1, { duration: 1400 }), -1, false);
    } else {
      cancelAnimation(scale);
      cancelAnimation(ripple);
      scale.value = withTiming(1, { duration: 180 });
      ripple.value = withTiming(0, { duration: 180 });
    }
    return () => {
      cancelAnimation(scale);
      cancelAnimation(ripple);
    };
  }, [isProcessing, isRecording, ripple, scale]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const rippleStyle = useAnimatedStyle(() => ({
    opacity: (1 - ripple.value) * (isRecording || isProcessing ? 0.65 : 0),
    transform: [{ scale: 0.92 + ripple.value * 0.72 }],
  }));

  const handleVoicePress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onTapVoice();
  };

  const handleChatHold = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    onHoldChat();
  };

  const showActivePill = isRecording || isProcessing || queuedCount > 0;
  const rippleSize = size * 1.95;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dock, { bottom: bottomOffset, height: size + 24 }]}
    >
      {/* Concentric Ripple Wave when Listening / Processing */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.rippleRing,
          {
            width: rippleSize,
            height: rippleSize,
            borderRadius: rippleSize / 2,
            borderColor: isRecording ? palette.rose : palette.lavender,
            bottom: -rippleSize / 2,
            ...(isArabic ? { left: -rippleSize / 2 } : { right: -rippleSize / 2 }),
          },
          rippleStyle,
        ]}
      />

      {/* Transient Status Pill (only when active or queued, zero idle clutter) */}
      {showActivePill && (
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={handleChatHold}
          style={[
            styles.hintWrap,
            isArabic ? { right: 16 } : { left: 16 },
            {
              backgroundColor: isRecording ? palette.roseTint : palette.surfaceHigh,
              borderColor: isRecording ? palette.rose : palette.lavender,
            },
          ]}
        >
          {isRecording ? (
            <Text style={[styles.hintActive, { color: palette.rose }]}>
              {isArabic
                ? `● ${formatRecTime(duration)} · اضغط للإيقاف`
                : `● ${formatRecTime(duration)} · Tap to run`}
            </Text>
          ) : isProcessing ? (
            <Text style={[styles.hintActive, { color: palette.lavender }]}>
              {isArabic ? 'جاري التنظيم…' : 'Orchestrating…'}
            </Text>
          ) : (
            <Text style={[styles.hintActive, { color: palette.inkMuted }]}>
              {isArabic
                ? `${queuedCount} بالانتظار أوفلاين`
                : `${queuedCount} queued offline`}
            </Text>
          )}
        </TouchableOpacity>
      )}

      {/* Flush bottom-right (or bottom-left in RTL) 3D plush Spongy */}
      <Pressable
        onPress={handleVoicePress}
        onLongPress={handleChatHold}
        delayLongPress={320}
        accessibilityRole="button"
        accessibilityLabel={
          isArabic
            ? 'سبونجي: اضغط للتسجيل الصوتي، مطوّل للمحادثة'
            : 'Spongy: tap for voice capture, hold for chat'
        }
        style={[
          styles.mascotWrap,
          {
            width: size,
            height: size,
            borderTopLeftRadius: isArabic ? 0 : size,
            borderTopRightRadius: isArabic ? size : 0,
          },
          isArabic ? styles.mascotLeft : styles.mascotRight,
        ]}
      >
        <Animated.View style={[styles.mascotInner, pulseStyle]}>
          <Image
            source={SPONGY_CORNER_IMG}
            style={[
              styles.mascotImg,
              isArabic && { transform: [{ scaleX: -1 }] },
            ]}
            resizeMode="cover"
          />
        </Animated.View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 30,
  },
  rippleRing: {
    position: 'absolute',
    borderWidth: 2,
  },
  hintWrap: {
    position: 'absolute',
    bottom: 24,
    maxWidth: '58%',
    zIndex: 2,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  hintActive: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.25,
    fontVariant: ['tabular-nums'],
  },
  mascotWrap: {
    position: 'absolute',
    bottom: -1,
    overflow: 'hidden',
  },
  mascotRight: {
    right: 0,
  },
  mascotLeft: {
    left: 0,
  },
  mascotInner: {
    width: '100%',
    height: '100%',
  },
  mascotImg: {
    width: '100%',
    height: '100%',
  },
});
