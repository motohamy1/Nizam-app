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
  FadeIn,
  FadeOut,
  SlideInDown,
  SlideOutDown,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import useTheme from '@/hooks/useTheme';
import { VoiceWaveform } from '@/components/VoiceWaveform';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';

const SPONGY_IMG = require('@/assets/images/spongy/spongy-orb.png');

interface SpongyRecordingOverlayProps {
  visible: boolean;
  isRecording: boolean;
  isPaused: boolean;
  isProcessing: boolean;
  duration: number;
  audioLevel: number;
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
  audioLevel,
  isArabic,
  onPauseToggle,
  onCancel,
  onSend,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const insets = useSafeAreaInsets();

  const orbScale = useSharedValue(1);
  const ring1 = useSharedValue(0);
  const ring2 = useSharedValue(0);
  const liveDotOpacity = useSharedValue(1);

  const activelyListening = isRecording && !isPaused && !isProcessing;

  useEffect(() => {
    if (!visible) {
      cancelAnimation(orbScale);
      cancelAnimation(ring1);
      cancelAnimation(ring2);
      cancelAnimation(liveDotOpacity);
      orbScale.value = 1;
      ring1.value = 0;
      ring2.value = 0;
      liveDotOpacity.value = 1;
      return;
    }

    if (activelyListening) {
      ring1.value = 0;
      ring1.value = withRepeat(
        withTiming(1, { duration: 1800, easing: Easing.out(Easing.cubic) }),
        -1,
        false
      );
      ring2.value = 0.45;
      ring2.value = withRepeat(
        withTiming(1.45, { duration: 1800, easing: Easing.out(Easing.cubic) }),
        -1,
        false
      );
      liveDotOpacity.value = withRepeat(
        withSequence(
          withTiming(0.28, { duration: 520 }),
          withTiming(1, { duration: 520 })
        ),
        -1,
        true
      );
    } else if (isProcessing) {
      cancelAnimation(ring1);
      cancelAnimation(ring2);
      ring1.value = 0;
      ring1.value = withRepeat(
        withTiming(1, { duration: 1300, easing: Easing.out(Easing.quad) }),
        -1,
        false
      );
      orbScale.value = withRepeat(
        withSequence(
          withTiming(1.06, { duration: 500 }),
          withTiming(0.98, { duration: 500 })
        ),
        -1,
        true
      );
      liveDotOpacity.value = 1;
    } else {
      cancelAnimation(ring1);
      cancelAnimation(ring2);
      cancelAnimation(liveDotOpacity);
      ring1.value = withTiming(0, { duration: 220 });
      ring2.value = withTiming(0, { duration: 220 });
      orbScale.value = withTiming(1, { duration: 220 });
      liveDotOpacity.value = 0.45;
    }
  }, [visible, activelyListening, isProcessing, orbScale, ring1, ring2, liveDotOpacity]);

  useEffect(() => {
    if (!visible || !activelyListening) return;
    const clamped = Math.max(0.2, Math.min(1.25, audioLevel || 0.4));
    orbScale.value = withTiming(1 + clamped * 0.09, { duration: 110 });
  }, [audioLevel, visible, activelyListening, orbScale]);

  const orbStyle = useAnimatedStyle(() => ({
    transform: [{ scale: orbScale.value }],
  }));

  const ring1Style = useAnimatedStyle(() => {
    const progress = ring1.value % 1;
    return {
      opacity: (1 - progress) * (activelyListening || isProcessing ? 0.55 : 0),
      transform: [{ scale: 1 + progress * 0.85 }],
    };
  });

  const ring2Style = useAnimatedStyle(() => {
    const progress = ring2.value % 1;
    return {
      opacity: (1 - progress) * (activelyListening ? 0.35 : 0),
      transform: [{ scale: 1 + progress * 1.15 }],
    };
  });

  const liveDotStyle = useAnimatedStyle(() => ({
    opacity: liveDotOpacity.value,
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

  const cardBg = isDarkMode ? 'rgba(18, 20, 30, 0.96)' : 'rgba(255, 253, 248, 0.98)';
  const cardBorder = isDarkMode ? 'rgba(185, 162, 255, 0.24)' : 'rgba(108, 56, 233, 0.18)';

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
      <View style={styles.root}>
        <Animated.View
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(180)}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: isDarkMode ? 'rgba(6, 7, 12, 0.72)' : 'rgba(20, 16, 38, 0.45)' },
          ]}
        />

        <Animated.View
          entering={SlideInDown.springify().damping(20).stiffness(240)}
          exiting={SlideOutDown.duration(200)}
          style={[
            styles.capsuleWrap,
            { paddingBottom: Math.max(insets.bottom + 14, 24) },
          ]}
        >
          <View
            style={[
              styles.capsule,
              {
                backgroundColor: cardBg,
                borderColor: cardBorder,
                shadowColor: isProcessing ? palette.lavender : '#000',
              },
            ]}
          >
            {/* Top Rim Gradient Accent */}
            <LinearGradient
              colors={
                isProcessing
                  ? ['#8B53FE', '#C084FC', '#00E8DE']
                  : ['#FB7185', '#A78BFA', '#F59E0B']
              }
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.topRim}
            />

            {/* Status Pill + Monospace Timer */}
            <View style={[styles.topRow, isArabic && styles.rowRtl]}>
              <View
                style={[
                  styles.statusChip,
                  {
                    backgroundColor: isDarkMode
                      ? 'rgba(255,255,255,0.06)'
                      : 'rgba(108,56,233,0.07)',
                    borderColor: accentColor + '55',
                  },
                  isArabic && styles.rowRtl,
                ]}
              >
                <Animated.View
                  style={[styles.liveDot, { backgroundColor: accentColor }, liveDotStyle]}
                />
                <Text style={[styles.statusText, { color: palette.ink }]}>
                  {statusLabel}
                </Text>
              </View>

              <Text style={[styles.timerText, { color: accentColor }]}>
                {formatClock(duration)}
              </Text>
            </View>

            {/* Center Audio-Reactive Spongy Orb */}
            <View style={styles.orbStage}>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.rippleRing,
                  { borderColor: accentColor },
                  ring2Style,
                ]}
              />
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.rippleRing,
                  { borderColor: isProcessing ? palette.lavender : palette.lavender },
                  ring1Style,
                ]}
              />
              <Animated.View
                style={[
                  styles.orbFrame,
                  {
                    borderColor: accentColor,
                    shadowColor: accentColor,
                  },
                  orbStyle,
                ]}
              >
                <Image source={SPONGY_IMG} style={styles.orbImg} resizeMode="cover" />
              </Animated.View>
            </View>

            {/* Live Multi-Layer SVG Waveform */}
            <View style={styles.waveWrap}>
              <VoiceWaveform
                isListening={activelyListening}
                audioLevel={isProcessing ? 0.55 : audioLevel}
              />
            </View>

            <Text style={[styles.subHint, { color: palette.inkMuted }]}>
              {subHint}
            </Text>

            {/* Tactile Action Bar */}
            <View style={[styles.controlsRow, isArabic && styles.rowRtl]}>
              {/* Cancel */}
              <TouchableOpacity
                activeOpacity={0.8}
                disabled={isProcessing}
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  onCancel();
                }}
                accessibilityLabel={isArabic ? 'إلغاء التسجيل' : 'Cancel recording'}
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: isDarkMode
                      ? 'rgba(255,255,255,0.07)'
                      : 'rgba(30,27,53,0.06)',
                    borderColor: palette.border,
                    opacity: isProcessing ? 0.4 : 1,
                  },
                ]}
              >
                <Ionicons name="close" size={22} color={palette.ink} />
              </TouchableOpacity>

              {/* Pause / Resume */}
              <TouchableOpacity
                activeOpacity={0.8}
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
                    backgroundColor: isPaused
                      ? palette.cream + '24'
                      : isDarkMode
                      ? 'rgba(255,255,255,0.07)'
                      : 'rgba(30,27,53,0.06)',
                    borderColor: isPaused ? palette.cream : palette.border,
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

              {/* Primary Luminous Send Button */}
              <TouchableOpacity
                activeOpacity={0.88}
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
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  capsuleWrap: {
    paddingHorizontal: 14,
  },
  capsule: {
    borderRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 18,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.42,
    shadowRadius: 24,
    elevation: 18,
  },
  topRim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    opacity: 0.9,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  timerText: {
    fontFamily: MONO_FONT,
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.6,
  },
  orbStage: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 108,
    marginVertical: 2,
  },
  rippleRing: {
    position: 'absolute',
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 2,
  },
  orbFrame: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 2.5,
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 16,
    elevation: 12,
  },
  orbImg: {
    width: '100%',
    height: '100%',
  },
  waveWrap: {
    height: 74,
    marginTop: -4,
    marginBottom: 2,
    justifyContent: 'center',
  },
  subHint: {
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 16,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  secondaryBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendWrap: {
    flex: 1,
    borderRadius: 24,
    overflow: 'hidden',
    shadowColor: '#8B53FE',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.38,
    shadowRadius: 12,
    elevation: 8,
  },
  sendBtn: {
    height: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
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
