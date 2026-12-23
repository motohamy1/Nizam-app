import React, { useMemo, useRef, useEffect } from 'react';
import { Alert, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, { FadeInDown } from 'react-native-reanimated';
import useTheme from '@/hooks/useTheme';
import { getAppFont } from '@/utils/globalFont';
import { DayWindow, formatClock, formatTimeOfDay } from '@/utils/dayWindow';
import { BentoNode, computeBentoLayout } from '@/utils/bentoLayout';
import { BentoSwatch, pickSwatch } from '@/components/timeline/bentoPalette';
import { TaskBlockParticles, TaskBlockTimer } from '@/components/TimelineTaskTimer';

const RAIL_WIDTH = 46;
const LONG_PRESS_MS = 380;

export interface BentoItem {
  id: string;
  source: 'todo' | 'plannerItem' | 'prayer';
  rawItem?: any;
  title: string;
  subtitle?: string;
  kind: string;
  timeHour: number;
  timeMinute: number;
  durationMinutes: number;
  startOffsetMin: number;
  isCompleted: boolean;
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
  if (lanes >= 3) return height < 76 ? 'xs' : 's';
  if (lanes === 2) {
    if (height < 52) return 'xs';
    if (height < 110) return 's';
    return 'm';
  }
  if (height < 52) return 'xs';
  if (height < 88) return 's';
  if (height < 150) return 'm';
  return 'l';
};

interface CardProps {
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

const BentoCard: React.FC<CardProps> = ({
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
  const { item } = node;
  const variant = variantFor(node.height, node.lanes);
  const kind = kindConfig[item.kind] ?? kindConfig.task;
  const done = item.isCompleted;
  const startAbs = item.timeHour * 60 + item.timeMinute;
  const range = `${formatTimeOfDay(startAbs, isArabic)} – ${formatTimeOfDay(startAbs + item.durationMinutes, isArabic)}`;
  const isNarrowLane = node.lanes >= 2;
  const isVeryNarrowLane = node.lanes >= 3;
  const pct = 100 / node.lanes;
  const laneGapPct = node.lanes > 1 ? 2 : 0;
  const font = (w: 'black' | 'bold') => getAppFont(w, isArabic);
  const rowDir = isArabic ? 'row-reverse' : 'row';
  const textAlign = isArabic ? 'right' : 'left';
  const isRunnableTask = item.source === 'todo' && item.kind === 'task' && !done && !!onRunTask && !!onPauseTask;
  const compact = variant === 'xs' || variant === 's' || isNarrowLane;
  const meta = item.location || (item.meetingLink ? (isArabic ? 'رابط اجتماع' : 'Meeting link') : item.subtitle);

  const check = (
    <TouchableOpacity
      onPress={() => onToggle(item)}
      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      style={[
        styles.check,
        {
          borderColor: swatch.ink,
          backgroundColor: done ? swatch.ink : 'transparent',
          width: compact ? 20 : 24,
          height: compact ? 20 : 24,
          borderRadius: compact ? 10 : 12,
        },
      ]}
    >
      {done ? <Ionicons name="checkmark" size={compact ? 12 : 15} color={swatch.fill} /> : null}
    </TouchableOpacity>
  );

  const timer = isRunnableTask ? (
    <TaskBlockTimer
      task={item.rawItem}
      color={swatch.ink}
      compact={compact}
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
          opacity: done ? 0.55 : 1,
          width: `${pct - laneGapPct}%`,
          borderRadius: variant === 'xs' || isVeryNarrowLane ? 14 : isNarrowLane ? 18 : 22,
        },
        isArabic ? { right: `${node.lane * pct}%` } : { left: `${node.lane * pct}%` },
      ]}
    >
      {item.source === 'todo' && item.kind === 'task' && item.rawItem ? (
        <TaskBlockParticles task={item.rawItem} />
      ) : null}

      {variant === 'l' && !isNarrowLane ? (
        <Ionicons
          name={kind.icon as any}
          size={Math.min(110, node.height * 0.7)}
          color={swatch.ink}
          style={[styles.watermark, isArabic ? { left: -10 } : { right: -10 }]}
        />
      ) : null}

      <Pressable
        style={[
          styles.cardBody,
          variant === 'xs'
            ? styles.padXs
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
            <Text
              numberOfLines={1}
              style={[
                styles.titleXs,
                {
                  color: swatch.ink,
                  textAlign,
                  fontFamily: font('black'),
                  flex: 1,
                  minWidth: 0,
                  fontSize: isVeryNarrowLane ? 11 : 12.5,
                },
              ]}
            >
              {item.title}
            </Text>
            {!isVeryNarrowLane ? timer : null}
            <View style={{ flexShrink: 0 }}>{check}</View>
          </View>
        ) : variant === 's' ? (
          <>
            <View style={[styles.rowCenter, { flexDirection: rowDir, gap: isNarrowLane ? 5 : 8, alignItems: 'flex-start' }]}>
              <Text
                numberOfLines={isNarrowLane ? 2 : 1}
                style={[
                  styles.titleS,
                  {
                    color: swatch.ink,
                    textAlign,
                    fontFamily: font('black'),
                    flex: 1,
                    minWidth: 0,
                    fontSize: isVeryNarrowLane ? 11.5 : isNarrowLane ? 13 : 14.5,
                    lineHeight: isVeryNarrowLane ? 15 : isNarrowLane ? 17 : 19,
                  },
                ]}
              >
                {item.title}
              </Text>
              <View style={{ flexShrink: 0 }}>{check}</View>
            </View>
            <View style={{ flex: 1 }} />
            <View style={[styles.rowCenter, { flexDirection: rowDir, justifyContent: 'space-between', gap: 4 }]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.time,
                  {
                    color: swatch.inkSoft,
                    textAlign,
                    fontFamily: font('bold'),
                    fontSize: isNarrowLane ? 10 : 11.5,
                    flexShrink: 1,
                  },
                ]}
              >
                {isVeryNarrowLane ? formatTimeOfDay(startAbs, isArabic) : range}
              </Text>
              {!isVeryNarrowLane ? timer : null}
            </View>
          </>
        ) : (
          <>
            <View style={[styles.rowCenter, { flexDirection: rowDir, justifyContent: 'space-between' }]}>
              {!isNarrowLane ? (
                <View style={[styles.tag, { backgroundColor: swatch.ink + '1F', flexDirection: rowDir }]}>
                  <Ionicons name={kind.icon as any} size={11} color={swatch.ink} />
                  <Text style={[styles.tagText, { color: swatch.ink, fontFamily: font('bold') }]}>
                    {isArabic ? kind.labelAr : kind.labelEn}
                  </Text>
                </View>
              ) : (
                <View style={[styles.tag, { backgroundColor: swatch.ink + '1F', paddingHorizontal: 6, paddingVertical: 3 }]}>
                  <Ionicons name={kind.icon as any} size={11} color={swatch.ink} />
                </View>
              )}
              <View style={[styles.rowCenter, { flexDirection: rowDir, gap: 6, flexShrink: 0 }]}>
                {timer}
                {check}
              </View>
            </View>

            <Text
              numberOfLines={variant === 'l' ? 3 : 2}
              style={[
                variant === 'l' ? styles.titleL : styles.titleM,
                {
                  color: swatch.ink,
                  textAlign,
                  fontFamily: font('black'),
                  ...(isNarrowLane ? { fontSize: 14.5, lineHeight: 19 } : {}),
                },
              ]}
            >
              {item.title}
            </Text>

            <View style={{ flex: 1 }} />

            {variant === 'l' && meta ? (
              <Text numberOfLines={1} style={[styles.meta, { color: swatch.inkSoft, textAlign, fontFamily: font('bold') }]}>
                {meta}
              </Text>
            ) : null}
            <View style={[styles.rowCenter, { flexDirection: rowDir, gap: 8 }]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.time,
                  {
                    color: swatch.inkSoft,
                    fontFamily: font('bold'),
                    fontSize: isNarrowLane ? 10.5 : 11.5,
                    flexShrink: 1,
                  },
                ]}
              >
                {range}
              </Text>
              {variant === 'l' ? (
                <View style={[styles.durationPill, { backgroundColor: swatch.ink + '1F' }]}>
                  <Text style={[styles.tagText, { color: swatch.ink, fontFamily: font('bold') }]}>
                    {item.durationMinutes >= 60
                      ? `${Math.floor(item.durationMinutes / 60)}h${item.durationMinutes % 60 ? ` ${item.durationMinutes % 60}m` : ''}`
                      : `${item.durationMinutes}m`}
                  </Text>
                </View>
              ) : null}
            </View>
          </>
        )}
      </Pressable>
    </Reanimated.View>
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
  const layout = useMemo(
    () => computeBentoLayout(items, dayWindow.lengthMinutes, pxPerHour),
    [items, dayWindow.lengthMinutes, pxPerHour]
  );

  // Colours: stable per id, skipping the two previous neighbours so cards beside each other differ.
  const swatches = useMemo(() => {
    const recent: string[] = [];
    const map = new Map<string, BentoSwatch>();
    [...layout.nodes]
      .sort((a, b) => a.top - b.top || a.lane - b.lane)
      .forEach((node) => {
        const swatch = pickSwatch(node.item.id, isDarkMode, recent.slice(-2));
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

  const hourMarks = useMemo(() => {
    const marks: { y: number; label: string }[] = [];
    for (let m = 0; m <= dayWindow.lengthMinutes; m += 60) {
      const seg = layout.segments.find((s) => m >= s.startMin && m <= s.endMin);
      if (!seg || seg.quiet) continue;
      marks.push({ y: layout.yForMinute(m), label: formatClock(dayWindow.startMinutes + m, isArabic) });
    }
    return marks;
  }, [layout, dayWindow, isArabic]);

  const trayTiles = useMemo(() => {
    const recent: string[] = [];
    return unscheduled.map((entry) => {
      const swatch = pickSwatch(entry.id, isDarkMode, recent.slice(-2));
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
                <Pressable
                  key={entry.id}
                  onPress={() => onOpenUnscheduled(entry)}
                  style={[styles.tile, { backgroundColor: swatch.fill, opacity: entry.done ? 0.55 : 1 }]}
                >
                  <View style={[styles.rowCenter, { flexDirection: rowDir, justifyContent: 'space-between' }]}>
                    <View style={[styles.tileIcon, { backgroundColor: swatch.ink + '1F' }]}>
                      <Ionicons name={icon as any} size={15} color={swatch.ink} />
                    </View>
                    <TouchableOpacity
                      onPress={() => onToggleUnscheduled(entry)}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      style={[
                        styles.check,
                        {
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          borderColor: swatch.ink,
                          backgroundColor: entry.done ? swatch.ink : 'transparent',
                        },
                      ]}
                    >
                      {entry.done ? <Ionicons name="checkmark" size={14} color={swatch.fill} /> : null}
                    </TouchableOpacity>
                  </View>
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.tileTitle,
                      {
                        color: swatch.ink,
                        textAlign: isArabic ? 'right' : 'left',
                        fontFamily: font('black'),
                        textDecorationLine: entry.done ? 'line-through' : 'none',
                      },
                    ]}
                  >
                    {entry.title}
                  </Text>
                </Pressable>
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

        {hourMarks.map((mark) => (
          <Text
            key={`hour-${mark.y}`}
            pointerEvents="none"
            style={[
              styles.hourLabel,
              railSide,
              { top: mark.y - 7, color: colors.textMuted, textAlign: isArabic ? 'right' : 'left' },
            ]}
          >
            {mark.label}
          </Text>
        ))}

        <View style={[styles.cardArea, areaSide]} pointerEvents="box-none">
          {layout.nodes.map((node, i) => (
            <BentoCard
              key={node.item.id}
              node={node}
              swatch={swatches.get(node.item.id) ?? pickSwatch(node.item.id, isDarkMode)}
              isArabic={isArabic}
              kindConfig={kindConfig}
              index={i}
              onOpen={onOpen}
              onToggle={onToggle}
              onLongPress={onItemLongPress}
              onRunTask={onRunTask}
              onPauseTask={onPauseTask}
            />
          ))}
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
  tile: { width: '48.5%', minHeight: 92, borderRadius: 20, padding: 12, justifyContent: 'space-between', gap: 10 },
  tileIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { fontSize: 14, fontWeight: '800', lineHeight: 18 },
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
  hourLabel: { position: 'absolute', width: RAIL_WIDTH - 6, fontSize: 10.5, fontWeight: '700' },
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
  cardBody: { flex: 1 },
  pad: { padding: 13, gap: 6 },
  padNarrow: { padding: 9, gap: 4 },
  padXs: { paddingHorizontal: 10, justifyContent: 'center' },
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
