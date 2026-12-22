import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type {
  SpongyActivityLog,
  SpongyDaySession,
} from '@/hooks/useSpongyOrchestrator';
import {
  MONO_FONT,
  bucketColor,
  bucketInkColor,
  format24hTime,
  formatDurationCompact,
  formatMinutes24h,
  getSpongyPalette,
} from './spongyTheme';

interface DayRiverProps {
  session: SpongyDaySession | null | undefined;
  logs: SpongyActivityLog[];
  isToday: boolean;
  isArabic: boolean;
  runningTodo: any | null;
  onPressLog: (log: SpongyActivityLog) => void;
  onPressGap: () => void;
  onPressEmpty: () => void;
}

type RiverSlot =
  | {
      kind: 'parallel';
      key: string;
      logs: SpongyActivityLog[];
      flex: number;
    }
  | {
      kind: 'envelope';
      key: string;
      log: SpongyActivityLog;
      carveOuts: SpongyActivityLog[];
      flex: number;
    }
  | {
      kind: 'single';
      key: string;
      log: SpongyActivityLog;
      flex: number;
    };

export const DayRiver: React.FC<DayRiverProps> = ({
  session,
  logs,
  isToday,
  isArabic,
  runningTodo,
  onPressLog,
  onPressGap,
  onPressEmpty,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const [liveTime, setLiveTime] = useState(() => format24hTime(Date.now()));

  useEffect(() => {
    if (!isToday) return;
    const id = setInterval(() => setLiveTime(format24hTime(Date.now())), 30000);
    return () => clearInterval(id);
  }, [isToday]);

  const hasPendingGap = session?.morningGapStatus === 'pending';
  const gapHrs =
    hasPendingGap && session?.morningGapFromMs && session?.morningGapToMs
      ? Math.max(
          1,
          Math.round((session.morningGapToMs - session.morningGapFromMs) / 3600000)
        )
      : 0;

  const wakeMins = session?.wakeBaselineMins ?? 8 * 60 + 30;
  const sleepMins = session?.sleepCutoffMins ?? 23 * 60;

  const axisLabels = useMemo(() => {
    const start = wakeMins;
    const end = sleepMins <= wakeMins ? wakeMins + 14 * 60 + 30 : sleepMins;
    const span = end - start;
    return [
      formatMinutes24h(start),
      formatMinutes24h(start + span * 0.33),
      formatMinutes24h(start + span * 0.66),
      formatMinutes24h(end),
    ];
  }, [sleepMins, wakeMins]);

  const slots = useMemo<RiverSlot[]>(() => {
    const childrenByEnvelope = new Map<string, SpongyActivityLog[]>();
    const topLevel: SpongyActivityLog[] = [];

    for (const log of logs) {
      if (log.isDeleted) continue;
      if (log.parentEnvelopeId) {
        const list = childrenByEnvelope.get(log.parentEnvelopeId) || [];
        list.push(log);
        childrenByEnvelope.set(log.parentEnvelopeId, list);
      } else {
        topLevel.push(log);
      }
    }

    topLevel.sort(
      (a, b) =>
        (a.startTime ?? a._creationTime ?? 0) -
        (b.startTime ?? b._creationTime ?? 0)
    );

    const usedParallel = new Set<string>();
    const built: RiverSlot[] = [];

    for (const log of topLevel) {
      if (log.parallelLaneGroupId) {
        if (usedParallel.has(log.parallelLaneGroupId)) continue;
        usedParallel.add(log.parallelLaneGroupId);
        const group = topLevel.filter(
          (item) => item.parallelLaneGroupId === log.parallelLaneGroupId
        );
        const maxDur = group.reduce((m, item) => Math.max(m, item.durationMs || 0), 0);
        built.push({
          kind: 'parallel',
          key: `par_${log.parallelLaneGroupId}`,
          logs: group,
          flex: Math.max(0.72, Math.min(1.8, maxDur / 3600000)),
        });
        continue;
      }

      const carveOuts = childrenByEnvelope.get(log._id) || [];
      if (log.bucket === 'planned_focus' && carveOuts.length > 0) {
        built.push({
          kind: 'envelope',
          key: `env_${log._id}`,
          log,
          carveOuts,
          flex: Math.max(1.05, Math.min(2.2, (log.durationMs || 0) / 3600000)),
        });
        continue;
      }

      built.push({
        kind: 'single',
        key: `log_${log._id}`,
        log,
        flex: Math.max(0.65, Math.min(1.9, (log.durationMs || 0) / 3600000)),
      });
    }

    return built.slice(-5);
  }, [logs]);

  const showNowBlock = isToday && (Boolean(runningTodo) || Boolean(session?.startedAt));
  const isEmpty = !hasPendingGap && slots.length === 0 && !showNowBlock;

  return (
    <View style={styles.wrapper}>
      {/* Meta Row */}
      <View style={[styles.metaRow, isArabic && styles.rowRtl]}>
        <Text style={[styles.metaLabel, { color: palette.inkMuted }]} numberOfLines={1}>
          {isArabic
            ? 'نهر اليوم النسبي · اضغط أي كتلة'
            : 'PROPORTIONAL DAY RIVER · TAP ANY BLOCK'}
        </Text>
        <Text style={[styles.metaLive, { color: palette.lavender }]}>
          {isToday
            ? isArabic
              ? `حي ${liveTime}`
              : `LIVE ${liveTime}`
            : isArabic
            ? 'أرشيف'
            : 'ARCHIVE'}
        </Text>
      </View>

      {/* River Track */}
      <View
        style={[
          styles.track,
          { backgroundColor: palette.surface, borderColor: palette.border },
          isArabic && styles.rowRtl,
        ]}
      >
        {hasPendingGap && (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              Haptics.selectionAsync();
              onPressGap();
            }}
            style={[
              styles.block,
              styles.voidBlock,
              {
                flex: Math.max(0.95, Math.min(1.45, gapHrs * 0.3)),
                borderColor: palette.rose,
                backgroundColor: palette.roseTint,
              },
            ]}
          >
            <Text style={[styles.rvTitle, { color: palette.rose }]} numberOfLines={1}>
              {isArabic ? `? ${gapHrs}س فجوة` : `? ${gapHrs}h Gap`}
            </Text>
            <Text style={[styles.rvDur, { color: palette.rose }]} numberOfLines={1}>
              {formatMinutes24h(wakeMins)}
            </Text>
          </TouchableOpacity>
        )}

        {slots.map((slot) => {
          if (slot.kind === 'parallel') {
            const topLog = slot.logs[0];
            const botLog = slot.logs[1];
            return (
              <View key={slot.key} style={[styles.parallelCol, { flex: slot.flex }]}>
                {topLog && (
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => {
                      Haptics.selectionAsync();
                      onPressLog(topLog);
                    }}
                    style={[
                      styles.lanePill,
                      {
                        backgroundColor: palette.surfaceHigh,
                        borderColor: palette.border,
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.laneText, { color: palette.ink }]}
                      numberOfLines={1}
                    >
                      {topLog.title}
                    </Text>
                  </TouchableOpacity>
                )}
                {botLog && (
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => {
                      Haptics.selectionAsync();
                      onPressLog(botLog);
                    }}
                    style={[styles.lanePill, { backgroundColor: palette.lime }]}
                  >
                    <Text
                      style={[styles.laneText, { color: palette.onLime }]}
                      numberOfLines={1}
                    >
                      {`+${formatDurationCompact(botLog.durationMs || 0, isArabic)} ${botLog.title}`}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          }

          if (slot.kind === 'envelope') {
            return (
              <TouchableOpacity
                key={slot.key}
                activeOpacity={0.84}
                onPress={() => {
                  Haptics.selectionAsync();
                  onPressLog(slot.log);
                }}
                style={[
                  styles.block,
                  {
                    flex: slot.flex,
                    backgroundColor: palette.lavender,
                  },
                ]}
              >
                <View>
                  <Text
                    style={[styles.rvTitle, { color: palette.onLavender }]}
                    numberOfLines={1}
                  >
                    {slot.log.title}
                  </Text>
                  <Text
                    style={[
                      styles.rvDur,
                      { color: palette.onLavender, opacity: 0.85 },
                    ]}
                    numberOfLines={1}
                  >
                    {isArabic
                      ? `${formatDurationCompact(slot.log.durationMs || 0, true)} صافي`
                      : `${formatDurationCompact(slot.log.durationMs || 0, false)} net`}
                  </Text>
                </View>
                <View style={[styles.notches, isArabic && styles.rowRtl]}>
                  {slot.carveOuts.slice(0, 4).map((child) => (
                    <View
                      key={child._id}
                      style={[
                        styles.notch,
                        {
                          flex: Math.max(0.5, (child.durationMs || 600000) / 600000),
                          backgroundColor: bucketColor(child.bucket, isDarkMode),
                        },
                      ]}
                    />
                  ))}
                </View>
              </TouchableOpacity>
            );
          }

          const bg = bucketColor(slot.log.bucket, isDarkMode);
          const ink = bucketInkColor(slot.log.bucket, isDarkMode);
          return (
            <TouchableOpacity
              key={slot.key}
              activeOpacity={0.84}
              onPress={() => {
                Haptics.selectionAsync();
                onPressLog(slot.log);
              }}
              style={[
                styles.block,
                {
                  flex: slot.flex,
                  backgroundColor: bg,
                },
              ]}
            >
              <Text style={[styles.rvTitle, { color: ink }]} numberOfLines={1}>
                {slot.log.title}
              </Text>
              <Text
                style={[styles.rvDur, { color: ink, opacity: 0.82 }]}
                numberOfLines={1}
              >
                {formatDurationCompact(slot.log.durationMs || 0, isArabic)}
              </Text>
            </TouchableOpacity>
          );
        })}

        {showNowBlock && (
          <View style={styles.nowWrap}>
            <View
              pointerEvents="none"
              style={[
                styles.playhead,
                isArabic ? { right: -3 } : { left: -3 },
                { backgroundColor: palette.accent, shadowColor: palette.accent },
              ]}
            >
              <View
                style={[styles.playheadDot, { backgroundColor: palette.accent }]}
              />
            </View>
            <View
              style={[
                styles.block,
                styles.nowBlock,
                {
                  backgroundColor: palette.accentTint,
                  borderColor: palette.accent,
                },
              ]}
            >
              <Text
                style={[styles.rvTitle, { color: palette.ink }]}
                numberOfLines={1}
              >
                {runningTodo?.text || (isArabic ? 'تدفق حي' : 'Live Flow')}
              </Text>
              <Text style={[styles.rvDur, { color: palette.accent }]}>
                {isArabic ? 'الآن' : 'NOW'}
              </Text>
            </View>
          </View>
        )}

        {isEmpty && (
          <TouchableOpacity
            activeOpacity={0.82}
            onPress={() => {
              Haptics.selectionAsync();
              onPressEmpty();
            }}
            style={[
              styles.block,
              styles.emptyBlock,
              { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
            ]}
          >
            <Text
              style={[styles.emptyText, { color: palette.inkMuted }]}
              numberOfLines={1}
            >
              {isArabic
                ? 'اضغط على سبونجي لبدء يومك أو تسجيل نشاط'
                : 'Tap Spongy to start or log your day'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Bottom Axis */}
        <View
          pointerEvents="none"
          style={[styles.axis, isArabic && styles.rowRtl]}
        >
          {axisLabels.map((lbl, idx) => (
            <Text key={`${lbl}_${idx}`} style={[styles.axisText, { color: palette.inkMuted }]}>
              {lbl}
            </Text>
          ))}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    gap: 5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  metaLabel: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '600',
    letterSpacing: 0.45,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  metaLive: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.45,
    textTransform: 'uppercase',
  },
  track: {
    position: 'relative',
    height: 82,
    borderRadius: 16,
    borderWidth: 1,
    paddingTop: 8,
    paddingHorizontal: 7,
    paddingBottom: 18,
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 4,
    overflow: 'hidden',
  },
  block: {
    borderRadius: 9,
    paddingVertical: 5,
    paddingHorizontal: 6,
    justifyContent: 'space-between',
    minWidth: 0,
    overflow: 'hidden',
  },
  voidBlock: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  parallelCol: {
    gap: 3,
    minWidth: 0,
  },
  lanePill: {
    flex: 1,
    borderRadius: 6,
    paddingHorizontal: 5,
    justifyContent: 'center',
    minWidth: 0,
  },
  laneText: {
    fontSize: 8,
    fontWeight: '700',
  },
  notches: {
    flexDirection: 'row',
    gap: 2,
    height: 9,
    marginTop: 2,
  },
  notch: {
    borderRadius: 3,
  },
  nowWrap: {
    position: 'relative',
    flex: 0.88,
    minWidth: 56,
  },
  nowBlock: {
    flex: 1,
    borderWidth: 1.5,
  },
  playhead: {
    position: 'absolute',
    top: -4,
    bottom: -4,
    width: 2,
    zIndex: 4,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 5,
    elevation: 4,
  },
  playheadDot: {
    position: 'absolute',
    top: -2,
    left: -3,
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  emptyBlock: {
    flex: 1,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '600',
  },
  rvTitle: {
    fontSize: 8.5,
    fontWeight: '700',
    lineHeight: 10.5,
  },
  rvDur: {
    fontFamily: MONO_FONT,
    fontSize: 7.5,
    fontWeight: '600',
  },
  axis: {
    position: 'absolute',
    bottom: 3,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  axisText: {
    fontFamily: MONO_FONT,
    fontSize: 7.5,
    fontVariant: ['tabular-nums'],
  },
});
