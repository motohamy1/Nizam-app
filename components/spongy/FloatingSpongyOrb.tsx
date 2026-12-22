import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Image,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import {
  formatDayKey,
  useSpongyOrchestrator,
} from '@/hooks/useSpongyOrchestrator';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';

const STORAGE_KEY = 'nizam_floating_spongy_pos_v1';
const HINT_KEY = 'nizam_floating_spongy_hint_seen_v1';
const ORB_SIZE = 54;
const SPONGY_IMG = require('@/assets/images/spongy/spongy-orb.png');

interface FloatingSpongyOrbProps {
  visible?: boolean;
}

/**
 * Small, circular, draggable fuzzy Spongy bot floating across tabs.
 * Zero chat input bars on other tabs:
 * - Drag anywhere and it persists its spot.
 * - Tap for instant voice orchestration (shows a tiny transient status pill).
 * - Long-press to open the Spongy tab for full conversation & control.
 */
export const FloatingSpongyOrb: React.FC<FloatingSpongyOrbProps> = ({
  visible = true,
}) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const { userId, language } = useAuth();
  const isArabic = language === 'ar';

  const todayDayKey = useMemo(() => formatDayKey(Date.now()), []);
  const spongy = useSpongyOrchestrator(
    visible ? userId : null,
    todayDayKey,
    language
  );

  const defaultX = isArabic ? 16 : width - ORB_SIZE - 16;
  const defaultY = height - insets.bottom - 164;

  const pan = useRef(new RNAnimated.ValueXY({ x: defaultX, y: defaultY })).current;
  const posRef = useRef({ x: defaultX, y: defaultY });
  const dragStartRef = useRef({ x: defaultX, y: defaultY });
  const movedRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);
  const pulseAnim = useRef(new RNAnimated.Value(1)).current;

  const [isDragging, setIsDragging] = useState(false);
  const [transientPill, setTransientPill] = useState<string | null>(null);
  const [orbOnLeft, setOrbOnLeft] = useState(isArabic);
  const [showFirstHint, setShowFirstHint] = useState(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(HINT_KEY)
      .then((seen) => {
        if (active && !seen) setShowFirstHint(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const dismissHint = () => {
    if (!showFirstHint) return;
    setShowFirstHint(false);
    AsyncStorage.setItem(HINT_KEY, '1').catch(() => {});
  };

  const clampPos = (x: number, y: number) => {
    const minX = 10;
    const maxX = Math.max(minX, width - ORB_SIZE - 10);
    const minY = insets.top + 14;
    const maxY = Math.max(minY, height - insets.bottom - ORB_SIZE - 78);
    return {
      x: Math.min(maxX, Math.max(minX, x)),
      y: Math.min(maxY, Math.max(minY, y)),
    };
  };

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          const clamped = clampPos(parsed.x, parsed.y);
          posRef.current = clamped;
          pan.setValue(clamped);
          setOrbOnLeft(clamped.x < width / 2);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);

  useEffect(() => {
    if (spongy.recorder.isRecording || spongy.isProcessing) {
      const loop = RNAnimated.loop(
        RNAnimated.sequence([
          RNAnimated.timing(pulseAnim, {
            toValue: 1.09,
            duration: 500,
            useNativeDriver: true,
          }),
          RNAnimated.timing(pulseAnim, {
            toValue: 1,
            duration: 500,
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
      return () => loop.stop();
    }
    pulseAnim.setValue(1);
    return undefined;
  }, [spongy.recorder.isRecording, spongy.isProcessing, pulseAnim]);

  const showNotice = (text: string) => {
    setTransientPill(text);
    setTimeout(() => {
      setTransientPill((curr) => (curr === text ? null : curr));
    }, 3600);
  };

  const handleTapRef = useRef<() => void>(() => {});
  handleTapRef.current = async () => {
    dismissHint();
    if (!userId) {
      router.push('/(tabs)?homeMode=spongy' as any);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const wasRecording = spongy.recorder.isRecording;
    const res = await spongy.toggleVoiceCapture();
    if (wasRecording && res) {
      const count = Array.isArray(res.receiptItems) ? res.receiptItems.length : 0;
      if (count > 0) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        showNotice(
          isArabic ? `✓ ${count} عملية` : `✓ ${count} op${count > 1 ? 's' : ''} applied`
        );
      } else if (res.offline) {
        showNotice(isArabic ? 'حُفظ أوفلاين' : 'Saved offline');
      } else if (res.reply) {
        showNotice(res.reply.slice(0, 38));
      }
    }
  };

  const openSpongyRef = useRef<() => void>(() => {});
  openSpongyRef.current = () => {
    dismissHint();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    router.push('/(tabs)?homeMode=spongy' as any);
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
      onPanResponderGrant: () => {
        dragStartRef.current = { ...posRef.current };
        movedRef.current = false;
        longPressedRef.current = false;
        longPressTimerRef.current = setTimeout(() => {
          if (!movedRef.current) {
            longPressedRef.current = true;
            openSpongyRef.current();
          }
        }, 460);
      },
      onPanResponderMove: (_, g) => {
        if (!movedRef.current && (Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6)) {
          movedRef.current = true;
          setIsDragging(true);
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
        }
        if (movedRef.current) {
          const next = clampPos(
            dragStartRef.current.x + g.dx,
            dragStartRef.current.y + g.dy
          );
          pan.setValue(next);
          posRef.current = next;
        }
      },
      onPanResponderRelease: () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        setIsDragging(false);
        if (movedRef.current) {
          const saved = clampPos(posRef.current.x, posRef.current.y);
          posRef.current = saved;
          pan.setValue(saved);
          setOrbOnLeft(saved.x < width / 2);
          AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved)).catch(() => {});
        } else if (!longPressedRef.current) {
          handleTapRef.current();
        }
      },
      onPanResponderTerminate: () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        setIsDragging(false);
      },
    })
  ).current;

  if (!visible) return null;

  const isRec = spongy.recorder.isRecording;
  const isProc = spongy.isProcessing;
  const ringColor = isRec
    ? palette.rose
    : isProc
    ? palette.lavender
    : isDragging
    ? palette.lime
    : '#F59E0B';

  const statusText = isRec
    ? isArabic
      ? `● استماع ${Math.floor(spongy.recorder.duration)}ث · اضغط للتنفيذ`
      : `● Listening ${Math.floor(spongy.recorder.duration)}s · Tap to run`
    : isProc
    ? isArabic
      ? 'جارٍ التنفيذ…'
      : 'Dispatching…'
    : transientPill
    ? transientPill
    : showFirstHint
    ? isArabic
      ? 'اضغط صوت · مطوّل سبونجي · اسحب للنقل'
      : 'Tap: voice · Hold: Spongy · Drag: move'
    : null;

  return (
    <RNAnimated.View
      pointerEvents="box-none"
      style={[
        styles.anchor,
        {
          transform: [
            { translateX: pan.x },
            { translateY: pan.y },
          ],
        },
      ]}
    >
      <View
        pointerEvents="box-none"
        style={[
          styles.row,
          { flexDirection: orbOnLeft ? 'row' : 'row-reverse' },
        ]}
      >
        <RNAnimated.View
          {...panResponder.panHandlers}
          style={[
            styles.orb,
            {
              backgroundColor: palette.surface,
              borderColor: ringColor,
              shadowColor: isRec ? palette.rose : palette.lavender,
              transform: [{ scale: isDragging ? 1.06 : pulseAnim }],
            },
          ]}
        >
          <Image
            source={SPONGY_IMG}
            style={styles.orbImg}
            resizeMode="cover"
          />
          {isRec && <View style={[styles.liveDot, { backgroundColor: palette.rose }]} />}
        </RNAnimated.View>

        {Boolean(statusText) && (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => openSpongyRef.current()}
            style={[
              styles.pill,
              {
                backgroundColor: palette.surface,
                borderColor: isRec ? palette.rose : palette.lavender,
              },
            ]}
          >
            <Text
              style={[
                styles.pillText,
                { color: isRec ? palette.rose : palette.ink },
              ]}
              numberOfLines={1}
            >
              {statusText}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </RNAnimated.View>
  );
};

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 999,
  },
  row: {
    alignItems: 'center',
    gap: 8,
  },
  orb: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 10,
  },
  orbImg: {
    width: ORB_SIZE,
    height: ORB_SIZE,
  },
  liveDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  pill: {
    maxWidth: 220,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 6,
  },
  pillText: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    fontWeight: '700',
  },
});
