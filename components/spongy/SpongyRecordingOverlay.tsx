import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import useTheme from '@/hooks/useTheme';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';

const SPONGY_IMG = require('@/assets/images/spongy/spongy-floating.png');

interface SpongyRecordingOverlayProps {
  visible: boolean;
  isRecording: boolean;
  isPaused: boolean;
  isProcessing: boolean;
  duration: number;
  /** UI-thread mic level (0–1.25). When omitted, the bot breathes calmly. */
  audioLevelShared?: SharedValue<number>;
  isArabic: boolean;
  onPauseToggle: () => void;
  onCancel: () => void;
  onSend: () => void;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const SpongyRecordingOverlay: React.FC<SpongyRecordingOverlayProps> = ({
  visible,
  isRecording,
  isPaused,
  isProcessing,
  duration,
  audioLevelShared,
  isArabic,
  onPauseToggle,
  onCancel,
  onSend,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const insets = useSafeAreaInsets();

  const activelyListening = isRecording && !isPaused && !isProcessing;

  // UI-thread animation values — the live voice level never triggers a React
  // render, so the screen behind the overlay stays smooth while speaking.
  const appear = useSharedValue(0);
  const energy = useSharedValue(0.4);
  const breath = useSharedValue(0);

  useEffect(() => {
    if (!visible) {
      appear.value = 0;
      return;
    }
    appear.value = 0;
    appear.value = withSpring(1, { damping: 18, stiffness: 190, mass: 0.8 });
    breath.value = 0;
    breath.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 950, easing: Easing.inOut(Easing.quad) }),
        withTiming(0, { duration: 950, easing: Easing.inOut(Easing.quad) })
      ),
      -1,
      false
    );
    return () => {
      cancelAnimation(appear);
      cancelAnimation(breath);
    };
  }, [visible, appear, breath]);

  // Smooth the raw mic level on the UI thread and pump the bot with it.
  const hasSharedLevel = !!audioLevelShared;
  useAnimatedReaction(
    () => (hasSharedLevel && audioLevelShared ? audioLevelShared.value : 0),
    (level) => {
      if (!hasSharedLevel) return;
      const clamped = Math.max(0.2, Math.min(1.25, level || 0.4));
      const target = activelyListening ? clamped : isPaused ? 0.18 : isProcessing ? 0.62 : 0.3;
      energy.value = withTiming(target, { duration: 110, easing: Easing.out(Easing.quad) });
    },
    [activelyListening, isPaused, isProcessing, hasSharedLevel]
  );

  useEffect(() => {
    if (!visible) return;
    if (!activelyListening) {
      energy.set(
        withTiming(isProcessing ? 0.62 : isPaused ? 0.18 : 0.3, {
          duration: 220,
          easing: Easing.out(Easing.quad),
        })
      );
    }
  }, [visible, activelyListening, isPaused, isProcessing, energy]);

  const stageStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, appear.value),
    transform: [{ translateY: (1 - appear.value) * 26 }],
  }));

  const orbStyle = useAnimatedStyle(() => {
    // Audio level "pumps" the bot; a slow breath keeps it alive between words.
    const pump = activelyListening ? Math.max(0, energy.value - 0.35) * 0.22 : 0;
    const scale =
      (0.78 + appear.value * 0.22) * (1 + pump + breath.value * 0.035 + (isProcessing ? 0.02 : 0));
    return {
      transform: [{ scale }],
    };
  });

  const glowOuterStyle = useAnimatedStyle(() => {
    const e = energy.value;
    return {
      opacity: Math.min(1, appear.value) * (0.16 + e * 0.3),
      transform: [{ scale: appear.value * (0.85 + e * 0.55 + breath.value * 0.1) }],
    };
  });

  const glowInnerStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, appear.value) * (0.22 + energy.value * 0.22),
    transform: [{ scale: appear.value * (0.9 + breath.value * 0.08) }],
  }));

  const rippleStyle = useAnimatedStyle(() => {
    const active = activelyListening || isProcessing;
    const progress = breath.value;
    return {
      opacity: active ? (1 - progress) * 0.35 * Math.min(1, appear.value) : 0,
      transform: [{ scale: 1 + progress * (isProcessing ? 0.9 : 0.55) }],
    };
  });

  const liveDotStyle = useAnimatedStyle(() => ({
    opacity: activelyListening ? 0.4 + breath.value * 0.6 : isPaused ? 0.5 : 1,
  }));

  const accentColor = isProcessing
    ? palette.lavender
    : isPaused
    ? palette.cream
    : palette.rose;

  const statusLabel = isProcessing
    ? isArabic
      ? 'سبونجي بينظّم طلبك…'
      : 'Spongy is orchestrating…'
    : isPaused
    ? isArabic
      ? 'التسجيل متوقف مؤقتاً'
      : 'Recording paused'
    : isArabic
    ? 'سبونجي بيسمعك…'
    : 'Spongy is listening…';

  const subHint = isProcessing
    ? isArabic
      ? 'جاري تحليل الصوت وتنفيذ الإجراءات'
      : 'Understanding voice & applying updates'
    : isArabic
    ? 'اتكلم بطبيعتك — مهام، مواعيد، أو تحديث يومك'
    : 'Speak naturally — tasks, schedule, or day updates';

  const textShadow = {
    textShadowColor: isDarkMode ? 'rgba(0, 0, 0, 0.55)' : 'rgba(255, 255, 255, 0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  };

  const floatingBtnBg = isDarkMode ? 'rgba(20, 21, 30, 0.72)' : 'rgba(255, 255, 255, 0.86)';
  const floatingBtnBorder = isDarkMode ? 'rgba(255, 255, 255, 0.14)' : 'rgba(30, 27, 53, 0.12)';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => {
        if (!isProcessing) onCancel();
      }}
    >
      <View style={styles.root} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.stage,
            { paddingBottom: Math.max(insets.bottom + 18, 28) },
            stageStyle,
          ]}
        >
          {/* Floating status + timer (no card wrapper) */}
          <View style={[styles.topRow, isArabic && styles.rowRtl]}>
            <Animated.View
              style={[styles.liveDot, { backgroundColor: accentColor }, liveDotStyle]}
            />
            <Text
              style={[styles.statusText, { color: palette.ink }, textShadow]}
              numberOfLines={1}
            >
              {statusLabel}
            </Text>
            <Text style={[styles.timerText, { color: accentColor }, textShadow]}>
              {formatClock(duration)}
            </Text>
          </View>

          {/* Bot: pumps & pulsates with the voice level, no waveform */}
          <View style={styles.orbStage}>
            <Animated.View
              pointerEvents="none"
              style={[styles.glowOuter, { backgroundColor: accentColor }, glowOuterStyle]}
            />
            <Animated.View
              pointerEvents="none"
              style={[styles.glowInner, { backgroundColor: accentColor }, glowInnerStyle]}
            />
            <Animated.View
              pointerEvents="none"
              style={[styles.rippleRing, { borderColor: accentColor }, rippleStyle]}
            />
            <Animated.View style={[styles.orbWrap, orbStyle]}>
              <Image source={SPONGY_IMG} style={styles.orbImg} resizeMode="contain" />
            </Animated.View>
          </View>

          <Text style={[styles.subHint, { color: palette.ink }, textShadow]} numberOfLines={2}>
            {subHint}
          </Text>

          {/* Floating control bar (buttons only, no container card) */}
          <View style={[styles.controlsRow, isArabic && styles.rowRtl]}>
            <TouchableOpacity
              activeOpacity={0.82}
              disabled={isProcessing}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onCancel();
              }}
              accessibilityLabel={isArabic ? 'إلغاء التسجيل' : 'Cancel recording'}
              style={[
                styles.secondaryBtn,
                {
                  backgroundColor: floatingBtnBg,
                  borderColor: floatingBtnBorder,
                  opacity: isProcessing ? 0.4 : 1,
                },
              ]}
            >
              <Ionicons name="close" size={22} color={palette.ink} />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.82}
              disabled={isProcessing}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onPauseToggle();
              }}
              accessibilityLabel={
                isPaused
                  ? isArabic
                    ? 'استكمال التسجيل'
                    : 'Resume recording'
                  : isArabic
                  ? 'إيقاف مؤقت'
                  : 'Pause recording'
              }
              style={[
                styles.secondaryBtn,
                {
                  backgroundColor: isPaused ? palette.cream + '26' : floatingBtnBg,
                  borderColor: isPaused ? palette.cream : floatingBtnBorder,
                  opacity: isProcessing ? 0.4 : 1,
                },
              ]}
            >
              <Ionicons
                name={isPaused ? 'play' : 'pause'}
                size={20}
                color={isPaused ? palette.cream : palette.ink}
              />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.9}
              disabled={isProcessing}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                onSend();
              }}
              style={styles.sendWrap}
            >
              <LinearGradient
                colors={['#8B53FE', '#6D28D9']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.sendBtn, isArabic && styles.rowRtl]}
              >
                {isProcessing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="sparkles" size={17} color="#E9D5FF" />
                )}
                <Text style={styles.sendBtnText}>
                  {isProcessing
                    ? isArabic
                      ? 'جاري التنفيذ…'
                      : 'Dispatching…'
                    : isArabic
                    ? 'إرسال لسبونجي'
                    : 'Send to Spongy'}
                </Text>
                {!isProcessing && (
                  <View style={styles.sendArrowCircle}>
                    <Ionicons name="arrow-up" size={15} color="#6D28D9" />
                  </View>
                )}
              </LinearGradient>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

const ORB_SIZE = 128;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  stage: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 18,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  timerText: {
    fontFamily: MONO_FONT,
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.6,
  },
  orbStage: {
    width: 240,
    height: 208,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowOuter: {
    position: 'absolute',
    width: 196,
    height: 196,
    borderRadius: 98,
  },
  glowInner: {
    position: 'absolute',
    width: 154,
    height: 154,
    borderRadius: 77,
  },
  rippleRing: {
    position: 'absolute',
    width: 148,
    height: 148,
    borderRadius: 74,
    borderWidth: 2,
  },
  orbWrap: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    overflow: 'hidden',
  },
  orbImg: {
    width: '100%',
    height: '100%',
  },
  subHint: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 16,
    paddingHorizontal: 16,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  secondaryBtn: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendWrap: {
    flex: 1,
    borderRadius: 25,
    overflow: 'hidden',
    shadowColor: '#8B53FE',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 8,
  },
  sendBtn: {
    height: 50,
    paddingHorizontal: 16,
    borderRadius: 25,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sendBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  sendArrowCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default SpongyRecordingOverlay;
