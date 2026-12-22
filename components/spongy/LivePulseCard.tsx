import React, { useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type {
  SpongyBucketTotals,
  SpongyDaySession,
} from '@/hooks/useSpongyOrchestrator';
import {
  MONO_FONT,
  formatClockHHMMSS,
  formatDurationCompact,
  getSpongyPalette,
} from './spongyTheme';
import { LiquidSwipePanel } from './LiquidDrag';

interface LivePulseCardProps {
  session: SpongyDaySession | null | undefined;
  bucketTotals: SpongyBucketTotals | undefined;
  isToday: boolean;
  isArabic: boolean;
  runningTodo: any | null;
  onPressMemory: () => void;
}

type BucketKey = 'focus' | 'reactive' | 'rest' | 'drift';

function formatClock12(ts: number, isArabic: boolean): string {
  const dt = new Date(ts);
  const h = dt.getHours();
  const m = String(dt.getMinutes()).padStart(2, '0');
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h >= 12 ? (isArabic ? 'م' : 'PM') : isArabic ? 'ص' : 'AM';
  return `${h12}:${m} ${suffix}`;
}

export const LivePulseCard: React.FC<LivePulseCardProps> = ({
  session,
  bucketTotals,
  isToday,
  isArabic,
  runningTodo,
  onPressMemory,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reduceMotion, setReduceMotion] = useState(true);
  const [selectedBucket, setSelectedBucket] = useState<BucketKey | null>(null);
  const [rotation] = useState(() => new Animated.Value(0));

  const hasPendingGap = session?.morningGapStatus === 'pending';
  const hasRunning = Boolean(runningTodo && runningTodo.timerStartTime);
  const hasDayStarted = Boolean(session?.startedAt);

  useEffect(() => {
    if (!isToday) return;
    if (!hasRunning && !hasDayStarted) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isToday, hasRunning, hasDayStarted]);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduceMotion(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReduceMotion
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  const focusMs = bucketTotals?.planned_focus ?? 0;
  const reactiveMs = bucketTotals?.reactive_work ?? 0;
  const restMs = bucketTotals?.rest ?? 0;
  const driftMs = bucketTotals?.drift ?? 0;
  const totalLoggedMs = focusMs + reactiveMs + restMs + driftMs;
  const isLive = isToday && (hasRunning || hasDayStarted);

  const statusInfo = useMemo(() => {
    if (hasRunning && runningTodo?.text) {
      return {
        title: isArabic ? 'مؤقت نشط الآن' : 'Active Timer',
        sub: runningTodo.text,
        color: palette.lime,
      };
    }
    if (hasPendingGap) {
      return {
        title: isArabic ? 'فجوة صباحية تحتاج توضيح' : 'Morning Gap Check',
        sub: isArabic ? 'أخبر سبونجي ماذا حدث صباحاً' : 'Tell Spongy what happened earlier',
        color: palette.rose,
      };
    }
    if (isToday && hasDayStarted && session?.startedAt) {
      return {
        title: isArabic ? 'توازن وقت اليوم' : "Today's Time Balance",
        sub: isArabic
          ? `بدأ اليوم ${formatClock12(session.startedAt, true)}`
          : `Started at ${formatClock12(session.startedAt, false)}`,
        color: palette.lavender,
      };
    }
    if (isToday) {
      return {
        title: isArabic ? 'اليوم لم يبدأ بعد' : 'Day Ready to Start',
        sub: isArabic ? 'اضغط ابدأ اليوم أو تحدث مع سبونجي' : 'Tap Start Day or speak to Spongy',
        color: palette.lavender,
      };
    }
    return {
      title: isArabic ? 'ملخص هذا اليوم' : 'Day Time Summary',
      sub: isArabic ? 'اضغط أي تصنيف للتفاصيل' : 'Tap any bucket to inspect',
      color: palette.inkMuted,
    };
  }, [hasPendingGap, hasRunning, hasDayStarted, isArabic, isToday, palette, runningTodo, session?.startedAt]);

  const centerDisplay = useMemo(() => {
    if (hasRunning && runningTodo?.timerStartTime) {
      return {
        value: formatClockHHMMSS(Math.max(0, nowMs - runningTodo.timerStartTime)),
        label: isArabic ? 'وقت الجلسة' : 'SESSION',
      };
    }
    if (totalLoggedMs > 0) {
      return {
        value: formatDurationCompact(totalLoggedMs, isArabic),
        label: isArabic ? 'إجمالي المسجّل' : 'LOGGED TODAY',
      };
    }
    if (isToday && session?.startedAt) {
      return {
        value: formatDurationCompact(Math.max(0, nowMs - session.startedAt), isArabic),
        label: isArabic ? 'منذ بداية اليوم' : 'AWAKE SO FAR',
      };
    }
    return {
      value: isArabic ? '0 د' : '0m',
      label: isArabic ? 'لم يُسجّل وقت' : 'NO LOGS YET',
    };
  }, [hasRunning, isArabic, isToday, nowMs, runningTodo, session?.startedAt, totalLoggedMs]);

  useEffect(() => {
    if (!isLive || reduceMotion) {
      rotation.setValue(0);
      return;
    }
    const animation = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: 9000,
        easing: Easing.linear,
        isInteraction: false,
        useNativeDriver: true,
      })
    );
    animation.start();
    return () => animation.stop();
  }, [isLive, reduceMotion, rotation]);

  const buckets: Array<{
    key: BucketKey;
    label: string;
    shortHint: string;
    fullDesc: string;
    icon: any;
    dot: string;
    ms: number;
  }> = [
    {
      key: 'focus',
      label: isArabic ? 'تركيز' : 'Focus',
      shortHint: isArabic ? 'عمل مخطط' : 'Planned work',
      fullDesc: isArabic
        ? 'العمل العميق والمخطط على مهامك ومشاريعك وأهدافك.'
        : 'Deep, deliberate work on your tasks, projects, or goals.',
      icon: 'flash',
      dot: palette.lime,
      ms: focusMs,
    },
    {
      key: 'reactive',
      label: isArabic ? 'تفاعلي' : 'Reactive',
      shortHint: isArabic ? 'طارئ / مفاجئ' : 'Urgent / ad-hoc',
      fullDesc: isArabic
        ? 'المهام غير المخططة والردود العاجلة أو مساعدة الآخرين (ليست تشتتاً).'
        : 'Unplanned urgent work, quick calls, errands, or helping others (never drift).',
      icon: 'call',
      dot: palette.cream,
      ms: reactiveMs,
    },
    {
      key: 'rest',
      label: isArabic ? 'راحة' : 'Rest',
      shortHint: isArabic ? 'استراحة وصلاة' : 'Breaks & meals',
      fullDesc: isArabic
        ? 'الاستراحات المقصودة، الوجبات، المشي، وأوقات الصلاة.'
        : 'Intentional recovery, meals, walks, or prayer windows.',
      icon: 'cafe',
      dot: palette.mint,
      ms: restMs,
    },
    {
      key: 'drift',
      label: isArabic ? 'تشتت' : 'Drift',
      shortHint: isArabic ? 'وقت ضائع' : 'Unplanned lost',
      fullDesc: isArabic
        ? 'التصفح العشوائي أو التشتت — يُعرض بصدق بدون خصم نقاط أو كسر استمرارية.'
        : 'Unintentional scrolling or lost time — tracked honestly with zero penalty.',
      icon: 'hourglass',
      dot: palette.rose,
      ms: driftMs,
    },
  ];

  const selectedBucketObj = buckets.find((b) => b.key === selectedBucket) || null;
  const selectedPct =
    selectedBucketObj && totalLoggedMs > 0
      ? Math.round((selectedBucketObj.ms / totalLoggedMs) * 100)
      : 0;

  const ringSize = 112;
  const ringCenter = ringSize / 2;
  const ringRadius = 44;
  const ringStroke = 9;
  const circumference = 2 * Math.PI * ringRadius;
  let segmentOffset = 0;
  const rotationDegrees = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <LiquidSwipePanel
      activeKey={selectedBucket ?? 'all'}
      order={['all', 'focus', 'reactive', 'rest', 'drift']}
      variant="droplet"
      rtl={isArabic}
      onSwipeIndex={(next) => {
        setSelectedBucket(next === 'all' ? null : (next as BucketKey));
      }}
      lockPageId="live-pulse-card"
    >
    <View
      style={[
        styles.card,
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      {/* Clear Header Row: What this card is + Memory button */}
      <View style={[styles.topRow, isArabic && styles.rowRtl]}>
        <View style={[styles.statusCol, isArabic && { alignItems: 'flex-end' }]}>
          <View style={[styles.badgeRow, isArabic && styles.rowRtl]}>
            <View style={[styles.dot, { backgroundColor: statusInfo.color }]} />
            <Text
              style={[styles.statusTitle, { color: palette.ink }]}
              numberOfLines={1}
            >
              {statusInfo.title}
            </Text>
          </View>
          <Text
            style={[
              styles.statusSub,
              { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
            ]}
            numberOfLines={1}
          >
            {statusInfo.sub}
          </Text>
        </View>

        <TouchableOpacity
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={() => {
            Haptics.selectionAsync();
            onPressMemory();
          }}
          accessibilityLabel={isArabic ? 'ذاكرة سبونجي' : 'Spongy Memory'}
          style={[
            styles.memBtn,
            { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            isArabic && styles.rowRtl,
          ]}
        >
          <Ionicons name="hardware-chip-outline" size={12} color={palette.lavender} />
          <Text style={[styles.memText, { color: palette.lavender }]}>
            {isArabic ? 'الذاكرة' : 'Memory'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Proportional Ring */}
      <View style={[styles.ringWrap, { width: ringSize, height: ringSize }]}>
        <Svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`}>
          <Circle
            cx={ringCenter}
            cy={ringCenter}
            r={ringRadius}
            fill="none"
            stroke={palette.surfaceHigh}
            strokeWidth={ringStroke}
          />
          {totalLoggedMs > 0 &&
            buckets.map((segment) => {
              const fraction = segment.ms / totalLoggedMs;
              const segmentLength = circumference * fraction;
              const offset = segmentOffset;
              segmentOffset += segmentLength;
              if (segment.ms <= 0) return null;
              return (
                <Circle
                  key={segment.key}
                  cx={ringCenter}
                  cy={ringCenter}
                  r={ringRadius}
                  fill="none"
                  stroke={segment.dot}
                  strokeWidth={ringStroke}
                  strokeDasharray={`${Math.max(0, segmentLength - 1.5)} ${Math.max(
                    0,
                    circumference - segmentLength + 1.5
                  )}`}
                  strokeDashoffset={-offset}
                  rotation={-90}
                  origin={`${ringCenter}, ${ringCenter}`}
                />
              );
            })}
        </Svg>
        {isLive && !reduceMotion && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.liveMarker,
              {
                height: ringRadius * 2,
                transform: [{ rotate: rotationDegrees }],
              },
            ]}
          >
            <View style={[styles.liveMarkerHead, { backgroundColor: palette.accent }]} />
          </Animated.View>
        )}
        <View style={styles.clockCenter}>
          <Text style={[styles.clock, { color: palette.ink }]} numberOfLines={1}>
            {centerDisplay.value}
          </Text>
          <Text style={[styles.sub, { color: palette.inkMuted }]} numberOfLines={1}>
            {centerDisplay.label}
          </Text>
        </View>
      </View>

      {/* Expressive 4-Bucket Tiles (tappable for plain-English explanation) */}
      <View style={styles.chipGrid}>
        {buckets.map((b) => {
          const isSel = selectedBucket === b.key;
          return (
            <TouchableOpacity
              key={b.key}
              activeOpacity={0.82}
              onPress={() => {
                Haptics.selectionAsync();
                setSelectedBucket((prev) => (prev === b.key ? null : b.key));
              }}
              style={[
                styles.chip,
                {
                  backgroundColor: palette.surfaceHigh,
                  borderColor: isSel ? b.dot : palette.border,
                  borderWidth: isSel ? 1.5 : 1,
                },
              ]}
            >
              <View style={[styles.chipTopRow, isArabic && styles.rowRtl]}>
                <View style={[styles.chipTitleWrap, isArabic && styles.rowRtl]}>
                  <Ionicons name={b.icon} size={10} color={b.dot} />
                  <Text style={[styles.chipLabel, { color: palette.ink }]} numberOfLines={1}>
                    {b.label}
                  </Text>
                </View>
                <Text style={[styles.chipVal, { color: b.ms > 0 ? b.dot : palette.inkMuted }]} numberOfLines={1}>
                  {formatDurationCompact(b.ms, isArabic)}
                </Text>
              </View>
              <Text
                style={[
                  styles.chipHint,
                  { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
                ]}
                numberOfLines={1}
              >
                {b.shortHint}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Contextual Plain-Language Explanation when any bucket is tapped */}
      {selectedBucketObj && (
        <View
          style={[
            styles.explainBox,
            {
              backgroundColor: palette.ground,
              borderColor: selectedBucketObj.dot + '70',
            },
          ]}
        >
          <Text
            style={[
              styles.explainText,
              { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
            ]}
          >
            <Text style={{ fontWeight: '800', color: selectedBucketObj.dot }}>
              {selectedBucketObj.label}
              {totalLoggedMs > 0 ? ` (${selectedPct}%)` : ''}:{' '}
            </Text>
            {selectedBucketObj.fullDesc}
          </Text>
        </View>
      )}
    </View>
    </LiquidSwipePanel>
  );
};

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 8,
    alignItems: 'center',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
    width: '100%',
  },
  statusCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusTitle: {
    fontSize: 11,
    fontWeight: '800',
    flexShrink: 1,
  },
  statusSub: {
    fontSize: 9.5,
    fontWeight: '600',
  },
  memBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  memText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  ringWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveMarker: {
    position: 'absolute',
    top: 12,
    left: 55,
    width: 2,
    alignItems: 'center',
  },
  liveMarkerHead: {
    width: 5,
    height: 5,
    borderRadius: 3,
    marginTop: -1,
  },
  clockCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    width: 78,
  },
  clock: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  sub: {
    fontSize: 7.5,
    fontWeight: '700',
    letterSpacing: 0.4,
    marginTop: 2,
    textAlign: 'center',
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    width: '100%',
  },
  chip: {
    width: '48.4%',
    borderRadius: 9,
    paddingHorizontal: 7,
    paddingVertical: 5,
    gap: 2,
  },
  chipTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  chipTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  chipLabel: {
    fontSize: 10,
    fontWeight: '800',
    flexShrink: 1,
  },
  chipVal: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  chipHint: {
    fontSize: 8.5,
    fontWeight: '600',
  },
  explainBox: {
    width: '100%',
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  explainText: {
    fontSize: 10,
    lineHeight: 14,
  },
});
