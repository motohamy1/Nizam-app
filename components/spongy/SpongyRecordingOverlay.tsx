import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import useTheme from '@/hooks/useTheme';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';

const SPONGY_IMG = require('@/assets/images/spongy/spongy-floating.png');
const ORB_SIZE = 144;
const SIDE_CURTAIN_W = 76;

type GradientStops = readonly [string, string, string];

interface SpongyRecordingOverlayProps {
  visible: boolean;
  isRecording: boolean;
  isPaused: boolean;
  isProcessing: boolean;
  duration: number;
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

  const [shouldRender, setShouldRender] = useState(visible);
  const wasVisibleRef = useRef(false);
  const [lastActive, setLastActive] = useState({
    isRecording,
    isPaused,
    isProcessing,
    duration,
  });

  useEffect(() => {
    if (visible) {
      setLastActive({ isRecording, isPaused, isProcessing, duration });
    }
  }, [visible, isRecording, isPaused, isProcessing, duration]);

  const displayIsRecording = visible ? isRecording : lastActive.isRecording;
  const displayIsPaused = visible ? isPaused : lastActive.isPaused;
  const displayIsProcessing = visible ? isProcessing : lastActive.isProcessing;
  const displayDuration = visible ? duration : lastActive.duration;
  const activelyListening = displayIsRecording && !displayIsPaused && !displayIsProcessing;

  const topCurtainH = insets.top + 148;
  const bottomCurtainH = insets.bottom + 184;

  const progress = useSharedValue(0);
  const energy = useSharedValue(0.35);
  const breath = useSharedValue(0);

  const finishHide = useCallback(() => {
    setShouldRender(false);
  }, []);

  useEffect(() => {
    if (visible) {
      wasVisibleRef.current = true;
      setShouldRender(true);
      cancelAnimation(progress);
      progress.value = withTiming(1, {
        duration: 340,
        easing: Easing.out(Easing.cubic),
      });
      cancelAnimation(breath);
      breath.value = 0;
      breath.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 950, easing: Easing.inOut(Easing.quad) }),
          withTiming(0, { duration: 950, easing: Easing.inOut(Easing.quad) })
        ),
        -1,
        false
      );
      return;
    }

    if (!wasVisibleRef.current) return;
    wasVisibleRef.current = false;
    cancelAnimation(breath);
    cancelAnimation(progress);
    progress.value = withTiming(
      0,
      { duration: 280, easing: Easing.inOut(Easing.cubic) },
      (finished) => {
        if (finished) {
          runOnJS(finishHide)();
        }
      }
    );
  }, [visible, progress, breath, finishHide]);

  useEffect(() => {
    return () => {
      cancelAnimation(progress);
      cancelAnimation(breath);
      cancelAnimation(energy);
    };
  }, [progress, breath, energy]);

  const hasSharedLevel = !!audioLevelShared;
  useAnimatedReaction(
    () => (hasSharedLevel && visible && audioLevelShared ? audioLevelShared.value : 0),
    (level) => {
      if (!hasSharedLevel || !visible) return;
      const clamped = Math.max(0.2, Math.min(1.25, level || 0.4));
      const target = activelyListening
        ? clamped
        : displayIsPaused
        ? 0.18
        : displayIsProcessing
        ? 0.62
        : 0.3;
      energy.value = withTiming(target, { duration: 110, easing: Easing.out(Easing.quad) });
    },
    [activelyListening, displayIsPaused, displayIsProcessing, hasSharedLevel, visible]
  );

  useEffect(() => {
    if (!visible) return;
    if (!activelyListening) {
      energy.value = withTiming(displayIsProcessing ? 0.62 : displayIsPaused ? 0.18 : 0.3, {
        duration: 220,
        easing: Easing.out(Easing.quad),
      });
    }
  }, [visible, activelyListening, displayIsPaused, displayIsProcessing, energy]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
  }));

  const topCurtainStyle = useAnimatedStyle(() => {
    const pulse = activelyListening
      ? Math.min(1, 0.74 + Math.max(0, energy.value - 0.2) * 0.3 + breath.value * 0.1)
      : 0.85;
    return {
      opacity: progress.value * pulse,
      transform: [{ translateY: (1 - progress.value) * -topCurtainH }],
    };
  }, [activelyListening, topCurtainH]);

  const bottomCurtainStyle = useAnimatedStyle(() => {
    const pulse = activelyListening
      ? Math.min(1, 0.74 + Math.max(0, energy.value - 0.2) * 0.3 + breath.value * 0.1)
      : 0.85;
    return {
      opacity: progress.value * pulse,
      transform: [{ translateY: (1 - progress.value) * bottomCurtainH }],
    };
  }, [activelyListening, bottomCurtainH]);

  const leftCurtainStyle = useAnimatedStyle(() => {
    const pulse = activelyListening
      ? Math.min(1, 0.74 + Math.max(0, energy.value - 0.2) * 0.3 + breath.value * 0.1)
      : 0.85;
    return {
      opacity: progress.value * pulse,
      transform: [{ translateX: (1 - progress.value) * -SIDE_CURTAIN_W }],
    };
  }, [activelyListening]);

  const rightCurtainStyle = useAnimatedStyle(() => {
    const pulse = activelyListening
      ? Math.min(1, 0.74 + Math.max(0, energy.value - 0.2) * 0.3 + breath.value * 0.1)
      : 0.85;
    return {
      opacity: progress.value * pulse,
      transform: [{ translateX: (1 - progress.value) * SIDE_CURTAIN_W }],
    };
  }, [activelyListening]);

  const topZoneStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * -46 }],
  }));

  const centerZoneStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: 0.84 + progress.value * 0.16 }],
  }));

  const bottomZoneStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 76 }],
  }));

  const orbStyle = useAnimatedStyle(() => {
    const pump = activelyListening ? Math.max(0, energy.value - 0.35) * 0.22 : 0;
    const scale =
      (0.84 + progress.value * 0.16) *
      (1 + pump + breath.value * 0.035 + (displayIsProcessing ? 0.02 : 0));
    return {
      transform: [{ scale }],
    };
  }, [activelyListening, displayIsProcessing]);

  const glowOuterStyle = useAnimatedStyle(() => {
    const e = energy.value;
    return {
      opacity: progress.value * (0.16 + e * 0.28),
      transform: [{ scale: progress.value * (0.86 + e * 0.52 + breath.value * 0.09) }],
    };
  });

  const glowInnerStyle = useAnimatedStyle(() => ({
    opacity: progress.value * (0.22 + energy.value * 0.22),
    transform: [{ scale: progress.value * (0.9 + breath.value * 0.08) }],
  }));

  const rippleStyle = useAnimatedStyle(() => {
    const active = activelyListening || displayIsProcessing;
    const wave = breath.value;
    return {
      opacity: active ? (1 - wave) * 0.36 * progress.value : 0,
      transform: [{ scale: 1 + wave * (displayIsProcessing ? 0.85 : 0.52) }],
    };
  }, [activelyListening, displayIsProcessing]);

  const liveDotStyle = useAnimatedStyle(() => ({
    opacity: activelyListening ? 0.4 + breath.value * 0.6 : displayIsPaused ? 0.55 : 1,
  }), [activelyListening, displayIsPaused]);

  if (!shouldRender) return null;

  const accentColor = displayIsProcessing
    ? palette.lavender
    : displayIsPaused
    ? isDarkMode
      ? palette.cream
      : '#C26510'
    : palette.rose;

  const orbGlowColor = displayIsProcessing
    ? palette.lavender
    : displayIsPaused
    ? palette.cream
    : palette.rose;

  const curtainPalette: {
    vertical: GradientStops;
    horizontal: GradientStops;
    rim: string;
  } = displayIsProcessing
    ? isDarkMode
      ? {
          vertical: [
            'rgba(167, 139, 250, 0.48)',
            'rgba(109, 40, 217, 0.20)',
            'rgba(167, 139, 250, 0)',
          ],
          horizontal: [
            'rgba(139, 83, 254, 0.34)',
            'rgba(167, 139, 250, 0.12)',
            'rgba(139, 83, 254, 0)',
          ],
          rim: 'rgba(219, 212, 253, 0.55)',
        }
      : {
          vertical: [
            'rgba(108, 56, 233, 0.26)',
            'rgba(139, 83, 254, 0.10)',
            'rgba(108, 56, 233, 0)',
          ],
          horizontal: [
            'rgba(108, 56, 233, 0.18)',
            'rgba(139, 83, 254, 0.07)',
            'rgba(108, 56, 233, 0)',
          ],
          rim: 'rgba(108, 56, 233, 0.34)',
        }
    : displayIsPaused
    ? isDarkMode
      ? {
          vertical: [
            'rgba(246, 229, 201, 0.34)',
            'rgba(245, 158, 11, 0.12)',
            'rgba(246, 229, 201, 0)',
          ],
          horizontal: [
            'rgba(245, 158, 11, 0.24)',
            'rgba(246, 229, 201, 0.08)',
            'rgba(245, 158, 11, 0)',
          ],
          rim: 'rgba(246, 229, 201, 0.45)',
        }
      : {
          vertical: [
            'rgba(217, 119, 6, 0.22)',
            'rgba(245, 158, 11, 0.08)',
            'rgba(217, 119, 6, 0)',
          ],
          horizontal: [
            'rgba(217, 119, 6, 0.15)',
            'rgba(245, 158, 11, 0.06)',
            'rgba(217, 119, 6, 0)',
          ],
          rim: 'rgba(217, 119, 6, 0.30)',
        }
    : isDarkMode
    ? {
        vertical: [
          'rgba(139, 83, 254, 0.44)',
          'rgba(251, 113, 133, 0.18)',
          'rgba(139, 83, 254, 0)',
        ],
        horizontal: [
          'rgba(251, 113, 133, 0.30)',
          'rgba(139, 83, 254, 0.12)',
          'rgba(251, 113, 133, 0)',
        ],
        rim: 'rgba(167, 139, 250, 0.55)',
      }
    : {
        vertical: [
          'rgba(124, 58, 237, 0.24)',
          'rgba(225, 29, 72, 0.10)',
          'rgba(124, 58, 237, 0)',
        ],
        horizontal: [
          'rgba(225, 29, 72, 0.16)',
          'rgba(124, 58, 237, 0.08)',
          'rgba(225, 29, 72, 0)',
        ],
        rim: 'rgba(124, 58, 237, 0.32)',
      };

  const statusLabel = displayIsProcessing
    ? isArabic
      ? 'سبونجي بينظّم طلبك…'
      : 'Spongy is orchestrating…'
    : displayIsPaused
    ? isArabic
      ? 'التسجيل متوقف مؤقتاً'
      : 'Recording paused'
    : isArabic
    ? 'سبونجي بيسمعك…'
    : 'Spongy is listening…';

  const subHint = displayIsProcessing
    ? isArabic
      ? 'جاري تحليل الصوت وتنفيذ الإجراءات'
      : 'Understanding voice & applying updates'
    : isArabic
    ? 'اتكلم بطبيعتك · مهام، مواعيد، أو تحديث يومك'
    : 'Speak naturally · tasks, schedule, or day updates';

  const veilColor = isDarkMode ? 'rgba(10, 11, 18, 0.93)' : 'rgba(244, 243, 252, 0.95)';
  const shadowOpacity = isDarkMode ? 0.35 : 0.12;
  const controlsDisabled = displayIsProcessing || !visible;

  return (
    <Modal
      visible={shouldRender}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => {
        if (visible && !displayIsProcessing) onCancel();
      }}
    >
      <View style={styles.root} pointerEvents={visible ? 'auto' : 'none'}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, backdropStyle]}
        >
          {Platform.OS === 'ios' && (
            <BlurView
              intensity={isDarkMode ? 48 : 56}
              tint={isDarkMode ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
          )}
          <View style={[StyleSheet.absoluteFill, { backgroundColor: veilColor }]} />
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[styles.topCurtain, { height: topCurtainH }, topCurtainStyle]}
        >
          <LinearGradient
            colors={curtainPalette.vertical}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.topRim, { backgroundColor: curtainPalette.rim }]} />
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[styles.bottomCurtain, { height: bottomCurtainH }, bottomCurtainStyle]}
        >
          <LinearGradient
            colors={curtainPalette.vertical}
            start={{ x: 0.5, y: 1 }}
            end={{ x: 0.5, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.bottomRim, { backgroundColor: curtainPalette.rim }]} />
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[styles.leftCurtain, leftCurtainStyle]}
        >
          <LinearGradient
            colors={curtainPalette.horizontal}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.leftRim, { backgroundColor: curtainPalette.rim }]} />
        </Animated.View>

        <Animated.View
          pointerEvents="none"
          style={[styles.rightCurtain, rightCurtainStyle]}
        >
          <LinearGradient
            colors={curtainPalette.horizontal}
            start={{ x: 1, y: 0.5 }}
            end={{ x: 0, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.rightRim, { backgroundColor: curtainPalette.rim }]} />
        </Animated.View>

        <View
          style={[
            styles.stage,
            {
              paddingTop: Math.max(insets.top + 18, 36),
              paddingBottom: Math.max(insets.bottom + 24, 34),
            },
          ]}
        >
          <Animated.View
            style={[
              styles.statusPill,
              isArabic && styles.rowRtl,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                shadowOpacity,
              },
              topZoneStyle,
            ]}
          >
            <Animated.View
              style={[styles.liveDot, { backgroundColor: accentColor }, liveDotStyle]}
            />
            <Text style={[styles.statusText, { color: palette.ink }]} numberOfLines={1}>
              {statusLabel}
            </Text>
            <View style={[styles.pillDivider, { backgroundColor: palette.border }]} />
            <Text style={[styles.timerText, { color: accentColor }]}>
              {formatClock(displayDuration)}
            </Text>
          </Animated.View>

          <Animated.View style={[styles.centerZone, centerZoneStyle]}>
            <View style={styles.orbStage}>
              <Animated.View
                pointerEvents="none"
                style={[styles.glowOuter, { backgroundColor: orbGlowColor }, glowOuterStyle]}
              />
              <Animated.View
                pointerEvents="none"
                style={[styles.glowInner, { backgroundColor: orbGlowColor }, glowInnerStyle]}
              />
              <Animated.View
                pointerEvents="none"
                style={[styles.rippleRing, { borderColor: orbGlowColor }, rippleStyle]}
              />
              <Animated.View style={[styles.orbWrap, orbStyle]}>
                <Image source={SPONGY_IMG} style={styles.orbImg} resizeMode="contain" />
              </Animated.View>
            </View>

            <Text style={[styles.subHint, { color: palette.inkMuted }]} numberOfLines={2}>
              {subHint}
            </Text>
          </Animated.View>

          <Animated.View style={[styles.bottomZone, bottomZoneStyle]}>
            <View style={[styles.controlsRow, isArabic && styles.rowRtl]}>
              <TouchableOpacity
                activeOpacity={0.82}
                disabled={controlsDisabled}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  onCancel();
                }}
                accessibilityLabel={isArabic ? 'إلغاء التسجيل' : 'Cancel recording'}
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: palette.surfaceHigh,
                    borderColor: palette.border,
                    shadowOpacity,
                    opacity: displayIsProcessing ? 0.45 : 1,
                  },
                ]}
              >
                <Ionicons name="close" size={23} color={palette.ink} />
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.82}
                disabled={controlsDisabled}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  onPauseToggle();
                }}
                accessibilityLabel={
                  displayIsPaused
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
                    backgroundColor: displayIsPaused
                      ? isDarkMode
                        ? '#2E261C'
                        : '#FFF1E2'
                      : palette.surfaceHigh,
                    borderColor: displayIsPaused ? accentColor : palette.border,
                    shadowOpacity,
                    opacity: displayIsProcessing ? 0.45 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={displayIsPaused ? 'play' : 'pause'}
                  size={21}
                  color={displayIsPaused ? accentColor : palette.ink}
                />
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.9}
                disabled={controlsDisabled}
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
                  {displayIsProcessing ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="sparkles" size={17} color="#E9D5FF" />
                  )}
                  <Text style={styles.sendBtnText}>
                    {displayIsProcessing
                      ? isArabic
                        ? 'جاري التنفيذ…'
                        : 'Dispatching…'
                      : isArabic
                      ? 'إرسال لسبونجي'
                      : 'Send to Spongy'}
                  </Text>
                  {!displayIsProcessing && (
                    <View style={styles.sendArrowCircle}>
                      <Ionicons name="arrow-up" size={15} color="#6D28D9" />
                    </View>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </Animated.View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topCurtain: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  bottomCurtain: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  leftCurtain: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: SIDE_CURTAIN_W,
  },
  rightCurtain: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: SIDE_CURTAIN_W,
  },
  topRim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
  },
  bottomRim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 2,
  },
  leftRim: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 2,
  },
  rightRim: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: 2,
  },
  stage: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 14,
    elevation: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  pillDivider: {
    width: 1,
    height: 14,
  },
  timerText: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.5,
  },
  centerZone: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbStage: {
    width: 264,
    height: 236,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowOuter: {
    position: 'absolute',
    width: 224,
    height: 224,
    borderRadius: 112,
  },
  glowInner: {
    position: 'absolute',
    width: 174,
    height: 174,
    borderRadius: 87,
  },
  rippleRing: {
    position: 'absolute',
    width: 164,
    height: 164,
    borderRadius: 82,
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
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    textAlign: 'center',
    maxWidth: 300,
    marginTop: 8,
  },
  bottomZone: {
    width: '100%',
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
  },
  secondaryBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 8,
    elevation: 4,
  },
  sendWrap: {
    flex: 1,
    borderRadius: 27,
    overflow: 'hidden',
    shadowColor: '#8B53FE',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 8,
  },
  sendBtn: {
    height: 54,
    paddingHorizontal: 18,
    borderRadius: 27,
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
