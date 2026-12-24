import React, { useMemo, useRef, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, {
  FadeInDown,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import useTheme from '@/hooks/useTheme';
import { getAppFont } from '@/utils/globalFont';
import { getServerNow } from '@/utils/offlineStorage';
import { DayWindow, formatClock, formatTimeOfDay } from '@/utils/dayWindow';
import {
  BentoNode,
  POINT_TO_BLOCK_MIN,
  computeBentoLayout,
  computeRailMarks,
} from '@/utils/bentoLayout';
import { BentoSwatch, pickKindSwatch } from '@/components/timeline/bentoPalette';
import {
  computeAnytimeTileState,
  computeBentoCardState,
} from '@/components/timeline/bentoCardState';
import {
  BentoCheckButton,
  BentoStateCue,
  BentoTimeBar,
} from '@/components/timeline/BentoTimeBar';
import {
  TaskBlockParticles,
  TaskBlockTimer,
  TimelineBlockParticles,
  useTimelineTimer,
} from '@/components/TimelineTaskTimer';

const RAIL_WIDTH = 56;
const LONG_PRESS_MS = 380;

/** Ionicons per prayer (the prayerTimes icons are a different icon set). */
const PRAYER_ICONS: Record<string, string> = {
  fajr: 'moon-outline',
  dhuhr: 'sunny-outline',
  asr: 'partly-sunny-outline',
  maghrib: 'cloudy-night-outline',
  isha: 'moon',
};

export interface BentoItem {
  id: string;
  source: 'todo' | 'plannerItem' | 'prayer' | 'activityLog';
  rawItem?: any;
  title: string;
  subtitle?: string;
  kind: string;
  timeHour: number;
  timeMinute: number;
  durationMinutes: number;
  startOffsetMin: number;
  isCompleted: boolean;
  startTimeMs?: number;
  endTimeMs?: number;
  hasDuration?: boolean;
  isPoint?: boolean;
  isCountUp?: boolean;
  location?: string;
  meetingLink?: string;
}

export interface BentoUnscheduled {
  id: string;
  source: 'todo' | 'plannerItem';
  rawItem: any;
  title: string;
  done: boolean;
  kind: string;
}

interface KindConfig {
  labelEn: string;
  labelAr: string;
  icon: string;
}

interface BentoTimelineProps {
  items: BentoItem[];
  unscheduled: BentoUnscheduled[];
  dayWindow: DayWindow;
  nowOffsetMin: number | null;
  pxPerHour: number;
  isArabic: boolean;
  kindConfig: Record<string, KindConfig>;
  onOpen: (item: BentoItem) => void;
  onToggle: (item: BentoItem) => void;
  onItemLongPress: (item: BentoItem) => void;
  onLongPressAt: (minuteOfDay: number) => void;
  onOpenUnscheduled: (entry: BentoUnscheduled) => void;
  onToggleUnscheduled: (entry: BentoUnscheduled) => void;
  onRunTask?: (task: any) => void;
  onPauseTask?: (task: any) => void;
  /** Reports the y of the NOW line, relative to this component's top. */
  onNowY?: (y: number) => void;
}

type Variant = 'xs' | 's' | 'm' | 'l';

const variantFor = (height: number, lanes: number): Variant => {
  if (lanes >= 3) return height < 86 ? 'xs' : 's';
  if (lanes === 2) {
    if (height < 78) return 'xs';
    if (height < 128) return 's';
    return 'm';
  }
  if (height < 74) return 'xs';
  if (height < 120) return 's';
  if (height < 168) return 'm';
  return 'l';
};

interface CardProps {
  node: BentoNode<BentoItem>;
  swatch: BentoSwatch;
  nowMs: number;
  isArabic: boolean;
  kindConfig: Record<string, KindConfig>;
  index: number;
  onOpen: (item: BentoItem) => void;
  onToggle: (item: BentoItem) => void;
  onLongPress: (item: BentoItem) => void;
  onRunTask?: (task: any) => void;
  onPauseTask?: (task: any) => void;
}

const BentoCard: React.FC<CardProps> = ({
  node,
  swatch,
  nowMs,
  isArabic,
  kindConfig,
  index,
  onOpen,
  onToggle,
  onLongPress,
  onRunTask,
  onPauseTask,
}) => {
  const { item } = node;
  const [optimisticDone, setOptimisticDone] = useState(item.isCompleted);

  useEffect(() => {
    setOptimisticDone(item.isCompleted);
  }, [item.isCompleted]);

  const liveTimer = useTimelineTimer(item.source === 'todo' ? item.rawItem : null);
  const variant = variantFor(node.height, node.lanes);
  const kind = kindConfig[item.kind] ?? kindConfig.task;
  const done = optimisticDone;
  const contentOpacity = done ? 0.72 : 1;
  const startAbs = item.timeHour * 60 + item.timeMinute;
  const isUntimedTask =
    item.source === 'todo' && item.kind === 'task' && item.hasDuration === false;
  const isLiveCountUp =
    Boolean(item.isCountUp) &&
    item.source === 'todo' &&
    item.rawItem?.status === 'in_progress';
  const range = isLiveCountUp
    ? `${formatTimeOfDay(startAbs, isArabic)} → ${isArabic ? 'الآن' : 'Live'}`
    : isUntimedTask && !item.isCountUp
    ? formatTimeOfDay(startAbs, isArabic)
    : `${formatTimeOfDay(startAbs, isArabic)} – ${formatTimeOfDay(startAbs + Math.max(1, Math.round(item.durationMinutes)), isArabic)}`;
  const isNarrowLane = node.lanes >= 2;
  const isVeryNarrowLane = node.lanes >= 3;
  const pct = 100 / node.lanes;
  const laneGapPct = node.lanes > 1 ? 2 : 0;
  const font = (w: 'black' | 'bold') => getAppFont(w, isArabic);
  const rowDir = isArabic ? 'row-reverse' : 'row';
  const textAlign = isArabic ? 'right' : 'left';
  const isRunnableTask = item.source === 'todo' && item.kind === 'task' && !done && !!onRunTask && !!onPauseTask;
  const isPausedTask = item.source === 'todo' && item.rawItem?.status === 'paused';
  const compact = variant === 'xs' || variant === 's' || isNarrowLane;
  const meta = item.location || (item.meetingLink ? (isArabic ? 'رابط اجتماع' : 'Meeting link') : item.subtitle);

  // Each schedule kind gets its own visual identity on the board.
  const isPrayer = item.kind === 'prayer';
  const isMeeting = item.kind === 'meeting';
  const isAppointment = item.kind === 'appointment';
  const isChecklist = item.kind === 'checklist';
  const isBullet = item.kind === 'bullet';
  const showsCheck = !isBullet;
  const showsMedallion = isMeeting || isAppointment || isChecklist || isBullet;
  const prayerIcon = isPrayer
    ? PRAYER_ICONS[String(item.rawItem?.key || '')] || 'sparkles-outline'
    : kind.icon;
  const kindMeta =
    isMeeting
      ? item.subtitle || (isArabic ? 'اجتماع' : 'Meeting')
      : isAppointment
      ? item.subtitle || item.location || (isArabic ? 'موعد' : 'Appointment')
      : isChecklist
      ? item.subtitle || (isArabic ? 'قائمة' : 'Checklist')
      : isBullet
      ? item.subtitle || (isArabic ? 'ملاحظة' : 'Note')
      : meta;
  const kindMetaIcon = isMeeting
    ? 'videocam-outline'
    : isAppointment
    ? 'location-outline'
    : isChecklist
    ? 'list-outline'
    : isBullet
    ? 'document-text-outline'
    : undefined;
  const timeLabel = isPrayer
    ? formatTimeOfDay(startAbs, isArabic)
    : isPausedTask
    ? isArabic
      ? 'متوقف'
      : 'Paused'
    : isVeryNarrowLane
    ? formatTimeOfDay(startAbs, isArabic)
    : range;
  const medallion = showsMedallion ? (
    <View
      style={[
        styles.kindMedallion,
        {
          backgroundColor: swatch.ink + '22',
          width: compact ? 20 : 26,
          height: compact ? 20 : 26,
          borderRadius: compact ? 7 : 9,
        },
      ]}
    >
      <Ionicons name={kind.icon as any} size={compact ? 11 : 14} color={swatch.ink} />
    </View>
  ) : null;

  const timeState = computeBentoCardState({
    done,
    source: item.source,
    kind: item.kind,
    rawStatus: item.rawItem?.status,
    rawType: item.rawItem?.type,
    hasDuration: item.hasDuration,
    startTimeMs: item.startTimeMs,
    endTimeMs: item.endTimeMs,
    nowMs,
    isArabic,
    timer: item.source === 'todo' ? liveTimer : null,
  });

  const handleToggle = () => {
    setOptimisticDone((prev) => !prev);
    onToggle(item);
  };

  const check = (
    <BentoCheckButton
      done={done}
      isTimeUp={timeState.kind === 'time_up'}
      swatch={swatch}
      compact={compact}
      isArabic={isArabic}
      onPress={handleToggle}
    />
  );

  const timer = isRunnableTask ? (
    <TaskBlockTimer
      task={item.rawItem}
      color={swatch.ink}
      buttonIconColor={swatch.fill}
      compact={compact}
      isArabic={isArabic}
      onRun={() => onRunTask!(item.rawItem)}
      onPause={() => onPauseTask!(item.rawItem)}
    />
  ) : null;

  return (
    <Reanimated.View
      entering={FadeInDown.duration(300).delay(Math.min(index * 30, 300))}
      style={[
        styles.card,
        {
          top: node.top,
          height: node.height,
          backgroundColor: swatch.fill,
          width: `${pct - laneGapPct}%`,
          borderRadius: isPrayer
            ? variant === 'xs' || isVeryNarrowLane
              ? 16
              : isNarrowLane
              ? 20
              : 24
            : variant === 'xs' || isVeryNarrowLane
            ? 14
            : isNarrowLane
            ? 18
            : 22,
        },
        isPrayer && { borderWidth: 1.5, borderColor: swatch.ink + '55' },
        (isMeeting || isAppointment) && { borderWidth: 1, borderColor: swatch.ink + '33' },
        isArabic ? { right: `${node.lane * pct}%` } : { left: `${node.lane * pct}%` },
      ]}
    >
      {item.source === 'todo' && item.kind === 'task' && item.rawItem ? (
        <TaskBlockParticles task={item.rawItem} />
      ) : null}

      {(isMeeting || isAppointment) && !isNarrowLane ? (
        <View
          pointerEvents="none"
          style={[
            styles.kindStripe,
            { backgroundColor: swatch.ink + '66' },
            isArabic ? { right: 0 } : { left: 0 },
          ]}
        />
      ) : null}

      {variant === 'l' && !isNarrowLane ? (
        <Ionicons
          name={(isPrayer ? prayerIcon : kind.icon) as any}
          size={Math.min(110, node.height * 0.7)}
          color={swatch.ink}
          style={[
            styles.watermark,
            { opacity: done ? 0.08 : isPrayer ? 0.1 : 0.13 },
            isArabic ? { left: -10 } : { right: -10 },
          ]}
        />
      ) : null}

      {isPrayer && !isNarrowLane ? (
        <View
          pointerEvents="none"
          style={[styles.prayerOrnament, isArabic ? { left: 12 } : { right: 12 }]}
        >
          <Ionicons name="star" size={9} color={swatch.ink} style={{ opacity: 0.5 }} />
        </View>
      ) : null}

      <Pressable
        style={[
          styles.cardBody,
          variant === 'xs'
            ? styles.padXs
            : variant === 's'
            ? styles.padS
            : variant === 'm'
            ? isNarrowLane
              ? styles.padNarrow
              : styles.padM
            : isNarrowLane
            ? styles.padNarrow
            : styles.pad,
        ]}
        onPress={() => onOpen(item)}
        onLongPress={() => onLongPress(item)}
        delayLongPress={LONG_PRESS_MS}
      >
        {variant === 'xs' ? (
          <View style={[styles.rowCenter, { flexDirection: rowDir, gap: isVeryNarrowLane ? 4 : 6 }]}>
            {isPrayer ? (
              <View
                style={[styles.kindMedallion, { backgroundColor: swatch.ink + '22', width: 20, height: 20, borderRadius: 10 }]}
              >
                <Ionicons name={prayerIcon as any} size={11} color={swatch.ink} />
              </View>
            ) : (
              medallion
            )}
            <Text
              numberOfLines={1}
              style={[
                styles.titleXs,
                {
                  color: swatch.ink,
                  opacity: contentOpacity,
                  textDecorationLine: done ? 'line-through' : 'none',
                  textAlign,
                  fontFamily: font('black'),
                  flex: 1,
                  minWidth: 0,
                  fontSize: isVeryNarrowLane ? 11 : 12.5,
                  fontStyle: isBullet ? 'italic' : 'normal',
                },
              ]}
            >
              {item.title}
            </Text>
            {!isVeryNarrowLane && !isPrayer && node.height >= 44 && !liveTimer.isRunning && !liveTimer.isPaused ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.time,
                  { color: swatch.inkSoft, opacity: contentOpacity, fontFamily: font('bold'), fontSize: 10.5, flexShrink: 0 },
                ]}
              >
                {item.durationMinutes > 0
                  ? `${Math.max(1, Math.round(item.durationMinutes))}m`
                  : formatTimeOfDay(startAbs, isArabic)}
              </Text>
            ) : null}
            {isPrayer ? (
              <Text
                numberOfLines={1}
                style={[
                  styles.time,
                  { color: swatch.inkSoft, fontFamily: font('bold'), fontSize: 10, flexShrink: 0 },
                ]}
              >
                {formatTimeOfDay(startAbs, isArabic)}
              </Text>
            ) : (
              timer
            )}
            {showsCheck ? <View style={{ flexShrink: 0 }}>{check}</View> : null}
          </View>
        ) : variant === 's' ? (
          <>
            <View style={[styles.rowCenter, { flexDirection: rowDir, gap: isNarrowLane ? 5 : 8, alignItems: 'flex-start' }]}>
              {isPrayer ? (
                <View
                  style={[styles.kindMedallion, { backgroundColor: swatch.ink + '22', width: 20, height: 20, borderRadius: 10, marginTop: 1 }]}
                >
                  <Ionicons name={prayerIcon as any} size={11} color={swatch.ink} />
                </View>
              ) : (
                medallion
              )}
              <Text
                numberOfLines={isNarrowLane ? 2 : 1}
                style={[
                  styles.titleS,
                  {
                    color: swatch.ink,
                    opacity: contentOpacity,
                    textDecorationLine: done ? 'line-through' : 'none',
                    textAlign,
                    fontFamily: font('black'),
                    flex: 1,
                    minWidth: 0,
                    fontSize: isVeryNarrowLane ? 11.5 : isNarrowLane ? 13 : 14.5,
                    lineHeight: isVeryNarrowLane ? 15 : isNarrowLane ? 17 : 19,
                    fontStyle: isBullet ? 'italic' : 'normal',
                  },
                ]}
              >
                {item.title}
              </Text>
              {showsCheck ? <View style={{ flexShrink: 0 }}>{check}</View> : null}
            </View>
            <View style={{ flex: 1 }} />
            <View style={[styles.rowCenter, { flexDirection: rowDir, justifyContent: 'space-between', gap: 4 }]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.time,
                  {
                    color: swatch.inkSoft,
                    opacity: contentOpacity,
                    textAlign,
                    fontFamily: font('bold'),
                    fontSize: isNarrowLane ? 10 : 11.5,
                    flexShrink: 1,
                  },
                ]}
              >
                {timeLabel}
              </Text>
              <View style={[styles.rowCenter, { flexDirection: rowDir, gap: 6, flexShrink: 0 }]}>
                {!isVeryNarrowLane || !timer ? (
                  <BentoStateCue
                    state={timeState}
                    swatch={swatch}
                    isArabic={isArabic}
                    compact
                    fontFamily={font('bold')}
                  />
                ) : null}
                {timer}
              </View>
            </View>
            {!isPrayer ? (
              <View style={{ marginTop: 1 }}>
                <BentoTimeBar
                  state={timeState}
                  swatch={swatch}
                  isArabic={isArabic}
                  compact
                />
              </View>
            ) : null}
          </>
        ) : (
          <>
            <View style={[styles.rowCenter, { flexDirection: rowDir, justifyContent: 'space-between' }]}>
              {!isNarrowLane ? (
                <View style={[styles.tag, { backgroundColor: swatch.ink + '1F', flexDirection: rowDir, opacity: contentOpacity }]}>
                  <Ionicons name={(isPausedTask ? 'pause-circle-outline' : isPrayer ? prayerIcon : kind.icon) as any} size={11} color={swatch.ink} />
                  <Text style={[styles.tagText, { color: swatch.ink, fontFamily: font('bold') }]}>
                    {isPausedTask
                      ? isArabic
                        ? 'متوقف مؤقتاً'
                        : 'PAUSED'
                      : isArabic
                      ? kind.labelAr
                      : kind.labelEn}
                  </Text>
                </View>
              ) : (
                <View style={[styles.tag, { backgroundColor: swatch.ink + '1F', paddingHorizontal: 6, paddingVertical: 3, opacity: contentOpacity }]}>
                  <Ionicons name={(isPausedTask ? 'pause-circle-outline' : isPrayer ? prayerIcon : kind.icon) as any} size={11} color={swatch.ink} />
                </View>
              )}
              <View style={[styles.rowCenter, { flexDirection: rowDir, gap: 6, flexShrink: 0 }]}>
                {timer}
                {showsCheck ? check : null}
              </View>
            </View>

            <Text
              numberOfLines={variant === 'l' ? 3 : 2}
              style={[
                variant === 'l' ? styles.titleL : styles.titleM,
                {
                  color: swatch.ink,
                  opacity: contentOpacity,
                  textDecorationLine: done ? 'line-through' : 'none',
                  textAlign,
                  fontFamily: font('black'),
                  ...(isNarrowLane ? { fontSize: 14.5, lineHeight: 19 } : {}),
                  fontStyle: isBullet ? 'italic' : 'normal',
                },
              ]}
            >
              {item.title}
            </Text>

            <View style={{ flex: 1 }} />

            {variant === 'l' && kindMeta ? (
              <View style={[styles.rowCenter, { flexDirection: rowDir, gap: 4 }]}>
                {kindMetaIcon ? (
                  <Ionicons name={kindMetaIcon as any} size={11} color={swatch.inkSoft} />
                ) : null}
                <Text
                  numberOfLines={1}
                  style={[
                    styles.meta,
                    {
                      color: swatch.inkSoft,
                      opacity: contentOpacity,
                      textAlign,
                      fontFamily: font('bold'),
                    },
                  ]}
                >
                  {kindMeta}
                </Text>
              </View>
            ) : null}
            <View style={[styles.rowCenter, { flexDirection: rowDir, gap: 8 }]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.time,
                  {
                    color: swatch.inkSoft,
                    opacity: contentOpacity,
                    fontFamily: font('bold'),
                    fontSize: isNarrowLane ? 10.5 : 11.5,
                    flexShrink: 1,
                  },
                ]}
              >
                {isNarrowLane && !isPrayer ? formatTimeOfDay(startAbs, isArabic) : timeLabel}
              </Text>
              {variant === 'l' && !isUntimedTask && !isPrayer ? (
                <View style={[styles.durationPill, { backgroundColor: swatch.ink + '1F', opacity: contentOpacity }]}>
                  <Text style={[styles.tagText, { color: swatch.ink, fontFamily: font('bold') }]}>
                    {item.durationMinutes >= 60
                      ? `${Math.floor(item.durationMinutes / 60)}h${item.durationMinutes % 60 ? ` ${item.durationMinutes % 60}m` : ''}`
                      : `${item.durationMinutes}m`}
                  </Text>
                </View>
              ) : null}
              <View style={{ flex: 1 }} />
              <BentoStateCue
                state={timeState}
                swatch={swatch}
                isArabic={isArabic}
                compact={isNarrowLane}
                fontFamily={font('bold')}
              />
            </View>
            {!isPrayer ? (
              <View style={{ marginTop: variant === 'l' ? 4 : 3 }}>
                <BentoTimeBar
                  state={timeState}
                  swatch={swatch}
                  isArabic={isArabic}
                  compact={isNarrowLane}
                />
              </View>
            ) : null}
          </>
        )}
      </Pressable>

      {variant === 'xs' && !isPrayer ? (
        <View style={styles.barXs} pointerEvents="none">
          <BentoTimeBar
            state={timeState}
            swatch={swatch}
            isArabic={isArabic}
            compact
          />
        </View>
      ) : null}
    </Reanimated.View>
  );
};

interface PointNodeProps {
  node: BentoNode<BentoItem>;
  swatch: BentoSwatch;
  isArabic: boolean;
  kindConfig: Record<string, KindConfig>;
  index: number;
  onOpen: (item: BentoItem) => void;
  onToggle: (item: BentoItem) => void;
  onLongPress: (item: BentoItem) => void;
  onRunTask?: (task: any) => void;
  onPauseTask?: (task: any) => void;
}

/**
 * Clock-anchored point node for untimed tasks/notes (including formerly
 * Anytime items) and early-stage count-up tasks (< POINT_TO_BLOCK_MIN).
 * Shows a circular icon with the title positioned right beside it, time / live
 * stopwatch readout, and inline play/pause + complete actions.
 */
const BentoPointNode: React.FC<PointNodeProps> = ({
  node,
  swatch,
  isArabic,
  kindConfig,
  index,
  onOpen,
  onToggle,
  onLongPress,
  onRunTask,
  onPauseTask,
}) => {
  const { colors, isDarkMode } = useTheme();
  const { item } = node;
  const [optimisticDone, setOptimisticDone] = useState(item.isCompleted);
  useEffect(() => {
    setOptimisticDone(item.isCompleted);
  }, [item.isCompleted]);

  const liveTimer = useTimelineTimer(item.source === 'todo' ? item.rawItem : null);
  const pulse = useSharedValue(1);
  useEffect(() => {
    if (liveTimer.isRunning) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.28, { duration: 750 }),
          withTiming(1, { duration: 750 })
        ),
        -1,
        false
      );
      return () => cancelAnimation(pulse);
    }
    cancelAnimation(pulse);
    pulse.value = 1;
  }, [liveTimer.isRunning, pulse]);

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
    opacity: liveTimer.isRunning ? 0.35 : 0,
  }));

  const kind = kindConfig[item.kind] ?? kindConfig.task;
  const done = optimisticDone;
  const startAbs = item.timeHour * 60 + item.timeMinute;
  const isBullet = item.kind === 'bullet';
  const showsCheck = !isBullet;
  const isRunnableTask =
    item.source === 'todo' && item.kind === 'task' && !done && !!onRunTask && !!onPauseTask;
  const pct = 100 / node.lanes;
  const laneGapPct = node.lanes > 1 ? 2 : 0;
  const rowDir = isArabic ? 'row-reverse' : 'row';
  const textAlign = isArabic ? 'right' : 'left';
  const font = (w: 'black' | 'bold') => getAppFont(w, isArabic);
  const iconColor = liveTimer.isRunning ? swatch.ink : swatch.ink;
  const timerColor = isDarkMode ? swatch.fill : swatch.ink;
  const buttonIconColor = isDarkMode ? '#141311' : '#FFFFFF';
  const checkBg = done ? '#22C55E' : 'transparent';
  const checkBorder = done ? '#22C55E' : isDarkMode ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.28)';

  const handleToggle = (e: any) => {
    e?.stopPropagation?.();
    Haptics.selectionAsync().catch(() => {});
    setOptimisticDone((prev) => !prev);
    onToggle(item);
  };

  const secondaryLabel = liveTimer.isRunning
    ? null
    : liveTimer.isPaused
    ? `${isArabic ? 'متوقف' : 'Paused'}${liveTimer.label ? ` · ${liveTimer.label}` : ''}`
    : formatTimeOfDay(startAbs, isArabic);

  return (
    <Reanimated.View
      entering={FadeInDown.duration(260).delay(Math.min(index * 25, 250))}
      style={[
        styles.pointNode,
        {
          top: node.top,
          height: node.height,
          width: `${pct - laneGapPct}%`,
        },
        isArabic ? { right: `${node.lane * pct}%` } : { left: `${node.lane * pct}%` },
      ]}
    >
      <Pressable
        style={[styles.pointBody, { flexDirection: rowDir }]}
        onPress={() => onOpen(item)}
        onLongPress={() => onLongPress(item)}
        delayLongPress={LONG_PRESS_MS}
      >
        <View style={styles.pointIconWrap}>
          <Reanimated.View
            pointerEvents="none"
            style={[
              styles.pointHalo,
              { backgroundColor: swatch.fill },
              haloStyle,
            ]}
          />
          <View
            style={[
              styles.pointCircle,
              {
                backgroundColor: done ? '#22C55E22' : swatch.fill,
                borderColor: done ? '#22C55E' : swatch.ink + '44',
              },
            ]}
          >
            <Ionicons
              name={(done ? 'checkmark' : liveTimer.isRunning ? 'stopwatch' : kind.icon) as any}
              size={14}
              color={done ? '#22C55E' : iconColor}
            />
          </View>
        </View>

        <View style={[styles.pointTextCol, { alignItems: isArabic ? 'flex-end' : 'flex-start' }]}>
          <Text
            numberOfLines={1}
            style={[
              styles.pointTitle,
              {
                color: done ? colors.textMuted : colors.text,
                textDecorationLine: done ? 'line-through' : 'none',
                textAlign,
                fontFamily: font('bold'),
                fontStyle: isBullet ? 'italic' : 'normal',
              },
            ]}
          >
            {item.title}
          </Text>
          {secondaryLabel ? (
            <Text
              numberOfLines={1}
              style={[
                styles.pointMeta,
                {
                  color: liveTimer.isPaused ? timerColor : colors.textMuted,
                  fontFamily: font('bold'),
                },
              ]}
            >
              {secondaryLabel}
            </Text>
          ) : null}
        </View>

        <View style={[styles.rowCenter, { flexDirection: rowDir, gap: 6, flexShrink: 0 }]}>
          {isRunnableTask ? (
            <TaskBlockTimer
              task={item.rawItem}
              color={timerColor}
              buttonIconColor={buttonIconColor}
              compact
              isArabic={isArabic}
              onRun={() => onRunTask!(item.rawItem)}
              onPause={() => onPauseTask!(item.rawItem)}
            />
          ) : null}
          {showsCheck ? (
            <TouchableOpacity
              onPress={handleToggle}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done }}
              style={[
                styles.pointCheck,
                {
                  borderColor: checkBorder,
                  backgroundColor: checkBg,
                },
              ]}
            >
              {done ? <Ionicons name="checkmark" size={12} color="#FFFFFF" /> : null}
            </TouchableOpacity>
          ) : null}
        </View>
      </Pressable>
    </Reanimated.View>
  );
};

interface AnytimeTileProps {
  entry: BentoUnscheduled;
  swatch: BentoSwatch;
  icon: string;
  isArabic: boolean;
  onOpen: (entry: BentoUnscheduled) => void;
  onToggle: (entry: BentoUnscheduled) => void;
  onRunTask?: (task: any) => void;
  onPauseTask?: (task: any) => void;
}

const AnytimeTaskTile: React.FC<AnytimeTileProps> = ({
  entry,
  swatch,
  icon,
  isArabic,
  onOpen,
  onToggle,
  onRunTask,
  onPauseTask,
}) => {
  const [optimisticDone, setOptimisticDone] = useState(entry.done);

  useEffect(() => {
    setOptimisticDone(entry.done);
  }, [entry.done]);

  const timer = useTimelineTimer(entry.rawItem);
  const done = optimisticDone;
  const contentOpacity = done ? 0.72 : 1;
  const font = (w: 'black' | 'bold') => getAppFont(w, isArabic);
  const rowDir = isArabic ? 'row-reverse' : 'row';
  const isTask = entry.source === 'todo' && entry.kind === 'task';
  const showControls = isTask && !done && !!onRunTask && !!onPauseTask;

  const tileState = computeAnytimeTileState({
    done,
    rawStatus: entry.rawItem?.status,
    timer,
    isArabic,
  });

  const handleToggle = () => {
    setOptimisticDone((prev) => !prev);
    onToggle(entry);
  };

  const statusText = timer.isRunning
    ? `${isArabic ? 'نشط' : 'LIVE'}${timer.label ? ` ${timer.label}` : ''}`
    : timer.isPaused
    ? `${isArabic ? 'متوقف' : 'PAUSED'}${timer.label ? ` ${timer.label}` : ''}`
    : timer.plannedLabel;

  return (
    <Pressable
      onPress={() => onOpen(entry)}
      style={[
        styles.tile,
        {
          backgroundColor: swatch.fill,
          minHeight: showControls ? 116 : 92,
        },
        timer.isRunning && [
          isArabic
            ? { borderRightWidth: 3.5, borderRightColor: swatch.ink }
            : { borderLeftWidth: 3.5, borderLeftColor: swatch.ink },
        ],
      ]}
    >
      {isTask ? <TimelineBlockParticles timer={timer} /> : null}

      <View style={[styles.rowCenter, { flexDirection: rowDir, justifyContent: 'space-between', gap: 6 }]}>
        <View style={[styles.rowCenter, { flexDirection: rowDir, gap: 5, flexShrink: 1 }]}>
          <View style={[styles.tileIcon, { backgroundColor: swatch.ink + '1F', opacity: contentOpacity }]}>
            <Ionicons name={icon as any} size={14} color={swatch.ink} />
          </View>
          {statusText && !done ? (
            <View
              style={[
                styles.tileStatusPill,
                {
                  backgroundColor: timer.isRunning ? swatch.ink : swatch.ink + '1F',
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.tileStatusText,
                  {
                    color: timer.isRunning ? swatch.fill : swatch.ink,
                    fontFamily: font('bold'),
                  },
                ]}
              >
                {statusText}
              </Text>
            </View>
          ) : tileState.kind === 'no_time' ||
            tileState.kind === 'time_up' ||
            tileState.kind === 'done' ? (
            <BentoStateCue
              state={tileState}
              swatch={swatch}
              isArabic={isArabic}
              compact
              fontFamily={font('bold')}
            />
          ) : null}
        </View>

        <BentoCheckButton
          done={done}
          isTimeUp={tileState.kind === 'time_up'}
          swatch={swatch}
          compact
          isArabic={isArabic}
          onPress={handleToggle}
        />
      </View>

      <Text
        numberOfLines={2}
        style={[
          styles.tileTitle,
          {
            color: swatch.ink,
            opacity: contentOpacity,
            textAlign: isArabic ? 'right' : 'left',
            fontFamily: font('black'),
            textDecorationLine: done ? 'line-through' : 'none',
          },
        ]}
      >
        {entry.title}
      </Text>

      {showControls ? (
        <View style={[styles.tileActionsRow, { flexDirection: rowDir }]}>
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation?.();
              if (timer.isRunning) onPauseTask!(entry.rawItem);
              else onRunTask!(entry.rawItem);
            }}
            activeOpacity={0.82}
            style={[
              styles.tileActionBtn,
              {
                backgroundColor: timer.isPaused ? 'transparent' : swatch.ink,
                borderWidth: timer.isPaused ? 1.5 : 0,
                borderColor: swatch.ink,
                flexDirection: rowDir,
              },
            ]}
          >
            <Ionicons
              name={timer.isRunning ? 'pause' : 'play'}
              size={11}
              color={timer.isPaused ? swatch.ink : swatch.fill}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.tileActionText,
                {
                  color: timer.isPaused ? swatch.ink : swatch.fill,
                  fontFamily: font('bold'),
                },
              ]}
            >
              {timer.isRunning
                ? isArabic
                  ? 'إيقاف'
                  : 'Pause'
                : timer.isPaused
                ? isArabic
                  ? 'متابعة'
                  : 'Continue'
                : isArabic
                ? 'ابدأ'
                : 'Start'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation?.();
              handleToggle();
            }}
            activeOpacity={0.82}
            style={[
              styles.tileActionBtn,
              {
                backgroundColor: swatch.ink + '18',
                borderWidth: 1,
                borderColor: swatch.ink + '44',
                flexDirection: rowDir,
              },
            ]}
          >
            <Ionicons name="checkmark" size={12} color={swatch.ink} />
            <Text
              numberOfLines={1}
              style={[
                styles.tileActionText,
                { color: swatch.ink, fontFamily: font('bold') },
              ]}
            >
              {isArabic ? 'إنهاء' : 'Finish'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <BentoTimeBar
        state={tileState}
        swatch={swatch}
        isArabic={isArabic}
        compact
        dashCount={6}
      />
    </Pressable>
  );
};

export const BentoTimeline: React.FC<BentoTimelineProps> = ({
  items,
  unscheduled,
  dayWindow,
  nowOffsetMin,
  pxPerHour,
  isArabic,
  kindConfig,
  onOpen,
  onToggle,
  onItemLongPress,
  onLongPressAt,
  onOpenUnscheduled,
  onToggleUnscheduled,
  onRunTask,
  onPauseTask,
  onNowY,
}) => {
  const { colors, isDarkMode } = useTheme();
  const [nowMs, setNowMs] = useState(() => getServerNow());

  useEffect(() => {
    setNowMs(getServerNow());
    const id = setInterval(() => setNowMs(getServerNow()), 15000);
    return () => clearInterval(id);
  }, []);

  // Resolve dynamic growth for count-up (time-up) tasks on the 15s tick:
  // 0..19m -> circular origin point node, 20m+ -> naturally growing BentoCard.
  const resolvedItems = useMemo(() => {
    return items.map((item) => {
      if (!item.isCountUp || item.source !== 'todo' || !item.rawItem) return item;
      const raw = item.rawItem;
      let elapsedMs = 0;
      if (raw.status === 'done' && typeof raw.actualDurationMs === 'number' && raw.actualDurationMs > 0) {
        elapsedMs = raw.actualDurationMs;
      } else if (raw.status === 'paused' && typeof raw.timeLeftAtPause === 'number' && raw.timeLeftAtPause > 0) {
        elapsedMs = raw.timeLeftAtPause;
      } else if (raw.status === 'in_progress' && typeof raw.timerStartTime === 'number') {
        elapsedMs = Math.max(0, nowMs - raw.timerStartTime);
      }
      const elapsedMin = elapsedMs / 60000;
      return {
        ...item,
        durationMinutes: elapsedMin,
        isPoint: elapsedMin < POINT_TO_BLOCK_MIN,
      };
    });
  }, [items, nowMs]);

  const layout = useMemo(
    () => computeBentoLayout(resolvedItems, dayWindow.lengthMinutes, pxPerHour, nowOffsetMin),
    [resolvedItems, dayWindow.lengthMinutes, pxPerHour, nowOffsetMin]
  );

  // Colours: stable per id, skipping the two previous neighbours so cards beside each other differ.
  const swatches = useMemo(() => {
    const recent: string[] = [];
    const map = new Map<string, BentoSwatch>();
    [...layout.nodes]
      .sort((a, b) => a.top - b.top || a.lane - b.lane)
      .forEach((node) => {
        const swatch = pickKindSwatch(node.item.kind, node.item.id, isDarkMode, recent.slice(-2));
        map.set(node.item.id, swatch);
        recent.push(swatch.key);
      });
    return map;
  }, [layout.nodes, isDarkMode]);

  const canvasY = useRef(0);
  const font = (w: 'black' | 'bold') => getAppFont(w, isArabic);
  const rowDir = isArabic ? 'row-reverse' : 'row';
  const railSide = isArabic ? { right: 0 } : { left: 0 };
  const areaSide = isArabic ? { right: RAIL_WIDTH, left: 0 } : { left: RAIL_WIDTH, right: 0 };

  const nowY = nowOffsetMin === null ? null : layout.yForMinute(nowOffsetMin);

  useEffect(() => {
    if (nowY !== null) onNowY?.(canvasY.current + nowY);
  }, [nowY, onNowY]);

  const railMarks = useMemo(
    () => computeRailMarks(layout, dayWindow.startMinutes, dayWindow.lengthMinutes, 18),
    [layout, dayWindow.startMinutes, dayWindow.lengthMinutes]
  );

  const trayTiles = useMemo(() => {
    const recent: string[] = [];
    return unscheduled.map((entry) => {
      const swatch = pickKindSwatch(entry.kind, entry.id, isDarkMode, recent.slice(-2));
      recent.push(swatch.key);
      return { entry, swatch };
    });
  }, [unscheduled, isDarkMode]);

  return (
    <View>
      {unscheduled.length > 0 ? (
        <View style={styles.tray}>
          <View style={[styles.trayHeader, { flexDirection: rowDir }]}>
            <Ionicons name="albums-outline" size={14} color={colors.primary} />
            <Text style={[styles.trayTitle, { color: colors.text, fontFamily: font('black') }]}>
              {isArabic ? 'في أي وقت' : 'Anytime'}
            </Text>
            <Text style={[styles.trayCount, { color: colors.textMuted }]}>{unscheduled.length}</Text>
          </View>
          <View style={[styles.trayGrid, { flexDirection: rowDir }]}>
            {trayTiles.map(({ entry, swatch }) => {
              const icon = (kindConfig[entry.kind] ?? kindConfig.task).icon;
              return (
                <AnytimeTaskTile
                  key={entry.id}
                  entry={entry}
                  swatch={swatch}
                  icon={icon}
                  isArabic={isArabic}
                  onOpen={onOpenUnscheduled}
                  onToggle={onToggleUnscheduled}
                  onRunTask={onRunTask}
                  onPauseTask={onPauseTask}
                />
              );
            })}
          </View>
        </View>
      ) : null}

      <View
        style={{ height: layout.totalHeight + 12 }}
        onLayout={(e) => {
          canvasY.current = e.nativeEvent.layout.y;
        }}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          delayLongPress={LONG_PRESS_MS}
          onLongPress={(e) => {
            const minute = dayWindow.startMinutes + layout.minuteForY(e.nativeEvent.locationY);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            onLongPressAt(Math.round(minute / 15) * 15);
          }}
        />

        {layout.segments.map((seg) => {
          if (!seg.quiet) return null;
          const label = layout.isEmpty
            ? isArabic
              ? 'لا شيء مخطط • اضغط مطولاً للإضافة'
              : 'Nothing planned yet • hold to add'
            : `${formatTimeOfDay(dayWindow.startMinutes + seg.startMin, isArabic)} → ${formatTimeOfDay(dayWindow.startMinutes + seg.endMin, isArabic)}`;
          return (
            <View
              key={`quiet-${seg.startMin}`}
              pointerEvents="none"
              style={[
                styles.quiet,
                { top: seg.top + 4, height: seg.height - 8, borderColor: colors.border, flexDirection: rowDir },
                isArabic ? { right: RAIL_WIDTH, left: 0 } : { left: RAIL_WIDTH, right: 0 },
              ]}
            >
              <Ionicons name={layout.isEmpty ? 'sparkles-outline' : 'moon-outline'} size={15} color={colors.textMuted} />
              <Text style={[styles.quietText, { color: colors.textMuted, fontFamily: font('bold') }]} numberOfLines={1}>
                {label}
              </Text>
            </View>
          );
        })}

        {railMarks.map((mark) => {
          const isAnchor = mark.kind === 'anchor';
          const label = isAnchor
            ? formatTimeOfDay(mark.minuteOfDay, isArabic)
            : formatClock(mark.minuteOfDay, isArabic);
          return (
            <View
              key={`rail-${mark.kind}-${Math.round(mark.y)}-${mark.minuteOfDay}`}
              pointerEvents="none"
              style={[
                styles.railMarkWrap,
                railSide,
                {
                  top: mark.y - 7,
                  flexDirection: isArabic ? 'row-reverse' : 'row',
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.hourLabel,
                  {
                    color: isAnchor ? colors.text : colors.textMuted,
                    opacity: isAnchor ? 0.85 : 1,
                    fontSize: isAnchor ? 9.5 : 10.5,
                    textAlign: isArabic ? 'left' : 'right',
                    fontVariant: ['tabular-nums'],
                  },
                ]}
              >
                {label}
              </Text>
              <View
                style={[
                  styles.railTick,
                  {
                    backgroundColor: isAnchor ? colors.primary : colors.border,
                    width: isAnchor ? 5 : 3,
                  },
                ]}
              />
            </View>
          );
        })}

        <View style={[styles.cardArea, areaSide]} pointerEvents="box-none">
          {layout.nodes.map((node, i) => {
            const swatch =
              swatches.get(node.item.id) ?? pickKindSwatch(node.item.kind, node.item.id, isDarkMode);
            if (node.isPoint) {
              return (
                <BentoPointNode
                  key={node.item.id}
                  node={node}
                  swatch={swatch}
                  isArabic={isArabic}
                  kindConfig={kindConfig}
                  index={i}
                  onOpen={onOpen}
                  onToggle={onToggle}
                  onLongPress={onItemLongPress}
                  onRunTask={onRunTask}
                  onPauseTask={onPauseTask}
                />
              );
            }
            return (
              <BentoCard
                key={node.item.id}
                node={node}
                swatch={swatch}
                nowMs={nowMs}
                isArabic={isArabic}
                kindConfig={kindConfig}
                index={i}
                onOpen={onOpen}
                onToggle={onToggle}
                onLongPress={onItemLongPress}
                onRunTask={onRunTask}
                onPauseTask={onPauseTask}
              />
            );
          })}
        </View>

        {nowY !== null ? (
          <View
            pointerEvents="none"
            style={[styles.now, { top: nowY - 1, flexDirection: rowDir }, isArabic ? { right: 0, left: 6 } : { left: 0, right: 6 }]}
          >
            <View style={styles.nowDot} />
            <View style={styles.nowLine} />
            <View style={styles.nowBadge}>
              <Text style={styles.nowBadgeText}>{isArabic ? 'الآن' : 'NOW'}</Text>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  tray: { marginBottom: 14 },
  trayHeader: { alignItems: 'center', gap: 6, marginBottom: 8, paddingHorizontal: 2 },
  trayTitle: { fontSize: 14, fontWeight: '800' },
  trayCount: { fontSize: 12, fontWeight: '700' },
  trayGrid: { flexWrap: 'wrap', gap: 8 },
  tile: {
    width: '48.5%',
    minHeight: 92,
    borderRadius: 20,
    padding: 12,
    justifyContent: 'space-between',
    gap: 8,
    overflow: 'hidden',
  },
  tileIcon: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  tileStatusPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    maxWidth: 92,
  },
  tileStatusText: {
    fontSize: 9.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  tileTitle: { fontSize: 13.5, fontWeight: '800', lineHeight: 17.5 },
  tileActionsRow: {
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  tileActionBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 10,
  },
  tileActionText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  quiet: {
    position: 'absolute',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  quietText: { fontSize: 12, fontWeight: '700' },
  railMarkWrap: {
    position: 'absolute',
    width: RAIL_WIDTH - 4,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
  },
  hourLabel: { fontSize: 10.5, fontWeight: '700', flexShrink: 1 },
  railTick: { height: 1.5, borderRadius: 1, flexShrink: 0 },
  pointNode: {
    position: 'absolute',
    justifyContent: 'center',
  },
  pointBody: {
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 2,
  },
  pointIconWrap: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pointHalo: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  pointCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointTextCol: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  pointTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    lineHeight: 17,
  },
  pointMeta: {
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  pointCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.75,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardArea: { position: 'absolute', top: 0, bottom: 0 },
  card: {
    position: 'absolute',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  watermark: { position: 'absolute', bottom: -14, opacity: 0.13 },
  kindStripe: { position: 'absolute', top: 0, bottom: 0, width: 4, opacity: 0.6 },
  kindMedallion: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  prayerOrnament: { position: 'absolute', top: 8 },
  barXs: { position: 'absolute', bottom: 3, left: 10, right: 10 },
  cardBody: { flex: 1 },
  pad: { padding: 13, gap: 6 },
  padM: { paddingHorizontal: 13, paddingVertical: 10, gap: 4 },
  padS: { paddingHorizontal: 11, paddingVertical: 8, gap: 3 },
  padNarrow: { padding: 9, gap: 4 },
  padXs: { paddingHorizontal: 10, paddingTop: 3, paddingBottom: 6, justifyContent: 'center' },
  rowCenter: { alignItems: 'center', gap: 8 },
  tag: { alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 12 },
  tagText: { fontSize: 10.5, fontWeight: '800' },
  titleXs: { fontSize: 12.5, fontWeight: '800' },
  titleS: { fontSize: 14.5, fontWeight: '800' },
  titleM: { fontSize: 17, fontWeight: '800', lineHeight: 21, letterSpacing: -0.3 },
  titleL: { fontSize: 22, fontWeight: '800', lineHeight: 26, letterSpacing: -0.4 },
  time: { fontSize: 11.5, fontWeight: '700' },
  meta: { fontSize: 12, fontWeight: '700' },
  durationPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  check: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  now: { position: 'absolute', alignItems: 'center', zIndex: 20 },
  nowDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#EF4444' },
  nowLine: { flex: 1, height: 2, backgroundColor: '#EF4444' },
  nowBadge: { backgroundColor: '#EF4444', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  nowBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
});

export default BentoTimeline;
