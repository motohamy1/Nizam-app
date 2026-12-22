import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type { SpongyActivityLog } from '@/hooks/useSpongyOrchestrator';
import {
  ActorKey,
  BUCKET_META,
  BucketKey,
  MONO_FONT,
  actorColor,
  format24hTime,
  formatDurationCompact,
  getSpongyPalette,
} from './spongyTheme';

interface OrchestrationLogsListProps {
  logs: SpongyActivityLog[];
  isArabic: boolean;
  onPressLog: (log: SpongyActivityLog) => void;
  lastDeletedLogId: string | null;
  onUndoDelete: () => void;
}

const FILTERS: Array<{ key: 'all' | ActorKey; en: string; ar: string }> = [
  { key: 'all', en: 'All', ar: 'الكل' },
  { key: 'spongy', en: 'Spongy', ar: 'سبونجي' },
  { key: 'goals', en: 'Goals', ar: 'الأهداف' },
  { key: 'spaces', en: 'Spaces', ar: 'المساحات' },
  { key: 'streak', en: 'Streak', ar: 'الاستمرار' },
];

export const OrchestrationLogsList: React.FC<OrchestrationLogsListProps> = ({
  logs,
  isArabic,
  onPressLog,
  lastDeletedLogId,
  onUndoDelete,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const [actorFilter, setActorFilter] = useState<'all' | ActorKey>('all');

  const filtered = useMemo(() => {
    const visible = logs.filter((l) => !l.isDeleted);
    if (actorFilter === 'all') return visible;
    return visible.filter((l) => (l.actor || 'spongy') === actorFilter);
  }, [actorFilter, logs]);

  const formatClock12 = (ts: number): string => {
    const dt = new Date(ts);
    const h = dt.getHours();
    const m = String(dt.getMinutes()).padStart(2, '0');
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const suffix = h >= 12 ? (isArabic ? 'م' : 'PM') : isArabic ? 'ص' : 'AM';
    return `${h12}:${m} ${suffix}`;
  };

  const buildSubtitle = (log: SpongyActivityLog): string => {
    const timeRange =
      !log.isFuzzyDuration && typeof log.startTime === 'number' && typeof log.endTime === 'number'
        ? `${formatClock12(log.startTime)} – ${formatClock12(log.endTime)}`
        : log.startTime
        ? formatClock12(log.startTime)
        : log._creationTime
        ? `${isArabic ? 'سُجّل' : 'Logged'} ${formatClock12(log._creationTime)}`
        : '';
    const bucketLabel = BUCKET_META[log.bucket as BucketKey]
      ? isArabic
        ? BUCKET_META[log.bucket as BucketKey].labelAr
        : BUCKET_META[log.bucket as BucketKey].labelEn
      : '';
    const parts: string[] = [];
    if (bucketLabel) parts.push(bucketLabel);
    if (timeRange) parts.push(timeRange);

    if (log.parallelLaneGroupId) {
      parts.push(
        isArabic
          ? `متوازي (+${formatDurationCompact(log.durationMs || 0, true)})`
          : `Parallel (+${formatDurationCompact(log.durationMs || 0, false)})`
      );
    } else if (log.parentEnvelopeId) {
      parts.push(isArabic ? 'مقتطع من كتلة تركيز' : 'Carved from focus block');
    } else if (log.linkStatus === 'suggested' && log.suggestedEntityName) {
      parts.push(
        isArabic
          ? `ربط مقترح → ${log.suggestedEntityName}`
          : `Link suggested → ${log.suggestedEntityName}`
      );
    } else if (log.source === 'voice') {
      parts.push(isArabic ? 'بالصوت' : 'Voice');
    } else if (log.source === 'timer') {
      parts.push(isArabic ? 'من المؤقت' : 'Timer');
    } else if (log.isFuzzyDuration) {
      parts.push(isArabic ? 'مدة مرنة' : 'Flexible');
    }

    return parts.join(' · ');
  };

  return (
    <View style={styles.container}>
      {/* Head Row */}
      <View style={[styles.headRow, isArabic && styles.rowRtl]}>
        <Text style={[styles.title, { color: palette.inkMuted }]}>
          {isArabic ? 'سجل التنظيم ' : 'ORCHESTRATION LOGS '}
          <Text style={{ color: palette.ink, fontWeight: '700' }}>
            ({filtered.length})
          </Text>
        </Text>
        <Text style={[styles.hint, { color: palette.inkMuted }]}>
          {isArabic ? 'اضغط أي سجل للتعديل' : 'Tap any log to edit'}
        </Text>
      </View>

      {/* Filter Pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.filterRow, isArabic && styles.rowRtl]}
      >
        {FILTERS.map((f) => {
          const active = actorFilter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              activeOpacity={0.82}
              onPress={() => {
                Haptics.selectionAsync();
                setActorFilter(f.key);
              }}
              style={[
                styles.filterPill,
                {
                  backgroundColor: active ? palette.surfaceHigh : palette.surface,
                  borderColor: active ? palette.lavender : palette.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  { color: active ? palette.ink : palette.inkMuted },
                ]}
              >
                {isArabic ? f.ar : f.en}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Undo Delete Banner */}
      {lastDeletedLogId && (
        <TouchableOpacity
          activeOpacity={0.86}
          onPress={() => {
            Haptics.selectionAsync();
            onUndoDelete();
          }}
          style={[
            styles.undoBanner,
            { backgroundColor: palette.surfaceHigh, borderColor: palette.lime },
          ]}
        >
          <Ionicons name="arrow-undo-outline" size={14} color={palette.lime} />
          <Text style={[styles.undoText, { color: palette.ink }]}>
            {isArabic ? 'تم حذف السجل · اضغط للتراجع' : 'Log removed · Tap to restore'}
          </Text>
        </TouchableOpacity>
      )}

      {/* Rows */}
      {filtered.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Ionicons name="mic-outline" size={18} color={palette.inkMuted} />
          <Text style={[styles.emptyText, { color: palette.inkMuted }]}>
            {isArabic
              ? 'لا توجد سجلات هنا بعد. اضغط على سبونجي للتسجيل.'
              : 'No logs here yet. Tap Spongy to record what happened.'}
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {filtered.map((log) => {
            const bKey = ((log.bucket as BucketKey) in BUCKET_META
              ? (log.bucket as BucketKey)
              : 'planned_focus') as BucketKey;
            const bMeta = BUCKET_META[bKey];
            const actor = actorColor(log.actor, isDarkMode);

            return (
              <TouchableOpacity
                key={log._id}
                activeOpacity={0.82}
                onPress={() => {
                  Haptics.selectionAsync();
                  onPressLog(log);
                }}
                style={[
                  styles.row,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                  isArabic
                    ? {
                        borderRightWidth: 3,
                        borderRightColor: actor.bg,
                        paddingRight: 14,
                        paddingLeft: 11,
                        flexDirection: 'row-reverse',
                      }
                    : {
                        borderLeftWidth: 3,
                        borderLeftColor: actor.bg,
                        paddingLeft: 14,
                        paddingRight: 11,
                        flexDirection: 'row',
                      },
                ]}
              >
                <View style={styles.left}>
                  <View style={[styles.topLine, isArabic && styles.rowRtl]}>
                    <View style={[styles.badge, { backgroundColor: actor.bg }]}>
                      <Text style={[styles.badgeText, { color: actor.fg }]}>
                        {isArabic ? actor.labelAr : actor.labelEn}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.rowTitle,
                        { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
                      ]}
                      numberOfLines={1}
                    >
                      {log.title}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.rowSub,
                      { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
                    ]}
                    numberOfLines={1}
                  >
                    {buildSubtitle(log)}
                  </Text>
                </View>

                <View
                  style={[
                    styles.right,
                    isArabic ? { alignItems: 'flex-start' } : { alignItems: 'flex-end' },
                  ]}
                >
                  <Text style={[styles.val, { color: palette.ink }]}>
                    {formatDurationCompact(log.durationMs || 0, isArabic)}
                  </Text>
                  <Text style={[styles.bucketLabel, { color: palette.inkMuted }]}>
                    {isArabic ? bMeta.labelAr : bMeta.labelEn.toUpperCase()}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: 7,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  title: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  hint: {
    fontFamily: MONO_FONT,
    fontSize: 8,
    fontWeight: '500',
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  filterPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
  },
  filterText: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '600',
  },
  undoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  undoText: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '700',
  },
  emptyCard: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 18,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 6,
  },
  emptyText: {
    fontSize: 11.5,
    textAlign: 'center',
    lineHeight: 16,
  },
  list: {
    gap: 6,
  },
  row: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    overflow: 'hidden',
  },
  left: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  badge: {
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    flexShrink: 0,
  },
  badgeText: {
    fontFamily: MONO_FONT,
    fontSize: 7.5,
    fontWeight: '700',
    letterSpacing: 0.35,
    textTransform: 'uppercase',
  },
  rowTitle: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
  },
  rowSub: {
    fontSize: 9.5,
    fontWeight: '500',
  },
  right: {
    gap: 2,
    flexShrink: 0,
  },
  val: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  bucketLabel: {
    fontFamily: MONO_FONT,
    fontSize: 7.5,
    fontWeight: '600',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
});
