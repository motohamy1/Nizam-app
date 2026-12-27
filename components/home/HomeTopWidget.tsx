import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useAuth } from '@/hooks/useAuth';
import { useOfflineQuery } from '@/hooks/useOfflineQuery';
import { api } from '@/convex/_generated/api';
import { getAppFont } from '@/utils/globalFont';
import {
  DEFAULT_WISDOM_PREFS,
  WISDOM_PREFS_STORAGE_KEY,
  formatCompactHeaderDate,
  getMsUntilNextRotation,
  resolveActiveWisdom,
  sanitizeWisdomPrefs,
  type WisdomPreferences,
} from '@/utils/dailyWisdom';
import { WisdomSettingsSheet } from './WisdomSettingsSheet';

interface HomeTopWidgetProps {
  selectedDate?: number;
  todayStart?: number;
  onSelectDate?: (dayStart: number) => void;
  onOpenDayPlanner?: (dayTimestamp: number) => void;
  homeStyles?: any;
  isArabic?: boolean;
  taskCounts?: Map<number, number>;
  onActivePillLayout?: (layout: { x: number; y: number; width: number; height: number; cx: number }) => void;
  doneCount?: number;
  totalCount?: number;
  streakCount?: number;
  hasRunningTask?: boolean;
  onStartFocusTimer?: () => void;
  onQuickAddTask?: () => void;
  onOpenRunningTask?: () => void;
}

export const BAR_WIDGET_COLOR = '#C084FC';
export const BAR_WIDGET_GRADIENT = ['#C084FC', '#C084FC'] as const;
export const LIME_ACCENT = BAR_WIDGET_COLOR;
export const LIME_TOP_GRADIENT = BAR_WIDGET_GRADIENT;

export const COLOR_DARK_PURPLE = '#18042B';
export const COLOR_VIOLET_ACCENT = '#5B1497';
export const COLOR_WARM_OFFWHITE = COLOR_DARK_PURPLE;
export const COLOR_VIOLET = COLOR_DARK_PURPLE;
export const COLOR_BLACK = COLOR_DARK_PURPLE;
export const COLOR_GOLD_ORANGE = COLOR_VIOLET_ACCENT;
export const SAND_GOLD_ACCENT = '#f6d7a1';
export const PURPLE_SHIMMER_ACCENT = '#641D7F';
export const PURPLE_SHIMMER_GRADIENT = ['#3B0E4C', '#641D7F', '#8E2CAC', '#521466'] as const;

const MAX_TIMEOUT_MS = 2147483647;

export const HomeTopWidget: React.FC<HomeTopWidgetProps> = ({
  selectedDate,
  todayStart,
  onOpenDayPlanner,
  isArabic = false,
  doneCount = 0,
  totalCount = 0,
  streakCount = 1,
  hasRunningTask = false,
  onStartFocusTimer,
  onQuickAddTask,
  onOpenRunningTask,
}) => {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { userId } = useAuth();
  const isLocalGuest = typeof userId === 'string' && userId.startsWith('guest_');
  const userSettings = useOfflineQuery<any>(
    'auth.getUserSettings',
    api.auth.getUserSettings,
    userId && !isLocalGuest ? { userId } : 'skip'
  );

  const [prefs, setPrefs] = useState<WisdomPreferences>(DEFAULT_WISDOM_PREFS);
  const [clockMs, setClockMs] = useState<number>(() => Date.now());
  const [settingsOpen, setSettingsOpen] = useState(false);

  const quoteOpacity = useSharedValue(1);
  const lastQuoteIdRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(WISDOM_PREFS_STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        try {
          setPrefs(sanitizeWisdomPrefs(JSON.parse(raw)));
        } catch {}
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        setClockMs(Date.now());
      }
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const waitMs = getMsUntilNextRotation(prefs.cadence, clockMs);
    if (waitMs === null) return;
    const timer = setTimeout(() => {
      setClockMs(Date.now());
    }, Math.min(waitMs, MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [prefs.cadence, clockMs]);

  const handleUpdatePrefs = useCallback(
    (updater: (prev: WisdomPreferences) => WisdomPreferences) => {
      setPrefs((prev) => {
        const next = sanitizeWisdomPrefs(updater(prev));
        AsyncStorage.setItem(WISDOM_PREFS_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    []
  );

  const { entry: activeEntry, isPinned } = useMemo(
    () => resolveActiveWisdom(prefs, clockMs),
    [prefs, clockMs]
  );

  useEffect(() => {
    if (lastQuoteIdRef.current === null) {
      lastQuoteIdRef.current = activeEntry.id;
      return;
    }
    if (lastQuoteIdRef.current === activeEntry.id) return;
    lastQuoteIdRef.current = activeEntry.id;
    quoteOpacity.value = 0.25;
    quoteOpacity.value = withTiming(1, {
      duration: 240,
      easing: Easing.out(Easing.quad),
    });
  }, [activeEntry.id, quoteOpacity]);

  const quoteAnimStyle = useAnimatedStyle(() => ({
    opacity: quoteOpacity.value,
  }));

  const handleProfilePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    router.push('/(tabs)/settings');
  }, [router]);

  const handleOpenSettings = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setSettingsOpen(true);
  }, []);

  const handlePlannerPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onOpenDayPlanner?.(selectedDate ?? todayStart ?? Date.now());
  }, [onOpenDayPlanner, selectedDate, todayStart]);

  const handleFocusPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (hasRunningTask) {
      onOpenRunningTask?.();
      return;
    }
    if (totalCount > 0) {
      onStartFocusTimer?.();
      return;
    }
    onQuickAddTask?.();
  }, [hasRunningTask, totalCount, onOpenRunningTask, onStartFocusTimer, onQuickAddTask]);

  const fontSemiBold = getAppFont('semiBold', isArabic);
  const fontBold = getAppFont('bold', isArabic);
  const fontExtraBold = getAppFont('extraBold', isArabic);

  const rowDir = isArabic ? styles.rowRtl : undefined;
  const textAlign = isArabic ? 'right' : 'left';
  const compactDate = useMemo(
    () => formatCompactHeaderDate(clockMs, isArabic),
    [clockMs, isArabic]
  );
  const customAnchor = (isArabic ? prefs.customAnchorAr : prefs.customAnchorEn).trim();

  const progressLabel =
    totalCount > 0
      ? isArabic
        ? `${doneCount}/${totalCount} اليوم`
        : `${doneCount}/${totalCount} Today`
      : isArabic
      ? 'خطّط ليومك'
      : 'Plan Day';

  const focusLabel = hasRunningTask
    ? isArabic
      ? 'جلسة نشطة'
      : 'Live Focus'
    : isArabic
    ? 'تركيز'
    : 'Focus';

  return (
    <View style={styles.shadowWrapper}>
      <View
        style={[
          styles.container,
          {
            paddingTop: insets.top > 0 ? insets.top + 4 : 8,
          },
        ]}
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <View style={[StyleSheet.absoluteFill, { backgroundColor: BAR_WIDGET_COLOR }]} />
          <View style={[styles.depthOrb, isArabic ? styles.depthOrbLeft : styles.depthOrbRight]} />
          <View style={styles.bottomHairline} />
        </View>

        <View style={styles.innerContent}>
          <View style={[styles.topRow, rowDir]}>
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={handleOpenSettings}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={isArabic ? 'إعدادات الحكمة' : 'Wisdom settings'}
              style={styles.circleBtn}
            >
              <Ionicons name="sparkles" size={15} color={COLOR_DARK_PURPLE} />
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.82}
              onPress={handleProfilePress}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={isArabic ? 'الملف الشخصي' : 'User Profile'}
              style={styles.circleBtn}
            >
              {userSettings?.profilePictureUrl ? (
                <Image
                  source={{ uri: userSettings.profilePictureUrl }}
                  style={styles.profileAvatar}
                  contentFit="cover"
                />
              ) : (
                <Ionicons name="person" size={16} color={COLOR_DARK_PURPLE} />
              )}
            </TouchableOpacity>
          </View>

          <View style={[styles.anchorRow, rowDir]}>
            <Text
              numberOfLines={1}
              ellipsizeMode="tail"
              style={[
                styles.anchorText,
                { fontFamily: fontSemiBold, textAlign },
              ]}
            >
              {customAnchor ? `${compactDate} · ${customAnchor}` : compactDate}
            </Text>

            {isPinned && (
              <Ionicons name="pin" size={11} color={COLOR_VIOLET_ACCENT} />
            )}
          </View>

          <Pressable
            onPress={handleOpenSettings}
            accessibilityRole="button"
            accessibilityLabel={isArabic ? 'فتح إعدادات الحكمة اليومية' : 'Open daily wisdom settings'}
            style={[styles.wisdomSlot, rowDir]}
          >
            <View style={styles.wisdomBar} />
            <Animated.Text
              numberOfLines={2}
              ellipsizeMode="tail"
              style={[
                styles.wisdomText,
                {
                  fontFamily: fontBold,
                  fontSize: isArabic ? 16 : 17,
                  lineHeight: isArabic ? 26 : 23,
                  textAlign,
                },
                quoteAnimStyle,
              ]}
            >
              {isArabic ? activeEntry.ar : activeEntry.en}
            </Animated.Text>
          </Pressable>

          <View style={[styles.actionsRow, rowDir]}>
            <View style={[styles.actionsStart, rowDir]}>
              <TouchableOpacity
                activeOpacity={0.72}
                onPress={handlePlannerPress}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                accessibilityRole="button"
                accessibilityLabel={progressLabel}
                style={[styles.metaLink, rowDir]}
              >
                <Ionicons name="calendar-outline" size={13} color={COLOR_DARK_PURPLE} />
                <Text
                  numberOfLines={1}
                  style={[styles.progressText, { fontFamily: fontBold }]}
                >
                  {progressLabel}
                </Text>
              </TouchableOpacity>

              <Text style={styles.footerDot}>·</Text>

              <View style={[styles.streakItem, rowDir]}>
                <Ionicons name="flame" size={13} color={COLOR_VIOLET_ACCENT} />
                <Text
                  numberOfLines={1}
                  style={[styles.streakText, { fontFamily: fontBold }]}
                >
                  {`${Math.max(1, streakCount)}${isArabic ? ' ي' : 'd'}`}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.86}
              onPress={handleFocusPress}
              accessibilityRole="button"
              accessibilityLabel={focusLabel}
              style={[styles.focusPill, rowDir]}
            >
              <Ionicons
                name={hasRunningTask ? 'radio-button-on' : 'timer-outline'}
                size={13}
                color={hasRunningTask ? '#E5F19D' : '#C084FC'}
              />
              <Text
                numberOfLines={1}
                style={[styles.focusText, { fontFamily: fontExtraBold }]}
              >
                {focusLabel}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {settingsOpen && (
        <WisdomSettingsSheet
          visible
          onClose={() => setSettingsOpen(false)}
          isArabic={isArabic}
          prefs={prefs}
          activeEntry={activeEntry}
          isPinned={isPinned}
          onUpdatePrefs={handleUpdatePrefs}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  shadowWrapper: {
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    shadowColor: '#3B0E4C',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 8,
    backgroundColor: 'transparent',
  },
  container: {
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    paddingBottom: 14,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: BAR_WIDGET_COLOR,
  },
  depthOrb: {
    position: 'absolute',
    top: -48,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  depthOrbRight: {
    right: -40,
  },
  depthOrbLeft: {
    left: -40,
  },
  bottomHairline: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 1,
    backgroundColor: 'rgba(24, 4, 43, 0.12)',
  },
  innerContent: {
    paddingHorizontal: 20,
  },
  topRow: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  circleBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(24, 4, 43, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  profileAvatar: {
    width: '100%',
    height: '100%',
  },
  anchorRow: {
    height: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  anchorText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    color: 'rgba(24, 4, 43, 0.68)',
    includeFontPadding: false,
  },
  wisdomSlot: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  wisdomBar: {
    width: 2.5,
    height: 38,
    borderRadius: 2,
    backgroundColor: 'rgba(91, 20, 151, 0.55)',
  },
  wisdomText: {
    flex: 1,
    color: COLOR_DARK_PURPLE,
    includeFontPadding: false,
  },
  actionsRow: {
    height: 42,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(24, 4, 43, 0.10)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  actionsStart: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  metaLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  footerDot: {
    fontSize: 13,
    lineHeight: 16,
    color: 'rgba(24, 4, 43, 0.35)',
    includeFontPadding: false,
  },
  streakItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  progressText: {
    fontSize: 12,
    lineHeight: 16,
    color: COLOR_DARK_PURPLE,
    includeFontPadding: false,
  },
  focusPill: {
    height: 30,
    flexShrink: 0,
    borderRadius: 15,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLOR_DARK_PURPLE,
  },
  focusText: {
    fontSize: 12,
    lineHeight: 16,
    color: '#F5F3FF',
    includeFontPadding: false,
  },
  streakText: {
    fontSize: 12,
    lineHeight: 16,
    color: 'rgba(24, 4, 43, 0.80)',
    includeFontPadding: false,
  },
});

export default HomeTopWidget;
