import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import useTheme from '@/hooks/useTheme';
import {
  BUCKET_META,
  BucketKey,
  bucketColor,
  formatDurationCompact,
} from './spongyTheme';

interface BucketTotals {
  planned_focus: number;
  reactive_work: number;
  rest: number;
  drift: number;
  effortTotalMs: number;
  wallClockMs: number;
}

interface FourBucketBarProps {
  totals: BucketTotals;
  isArabic: boolean;
}

const BUCKET_ORDER: BucketKey[] = ['planned_focus', 'reactive_work', 'rest', 'drift'];

export const FourBucketBar: React.FC<FourBucketBarProps> = ({ totals, isArabic }) => {
  const { colors, isDarkMode } = useTheme();
  const totalEffort = Math.max(0, totals.effortTotalMs);
  const wallClock = Math.max(0, totals.wallClockMs);
  const hasParallelDelta = totalEffort - wallClock > 60000;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={[styles.header, isArabic && styles.rowRtl]}>
        <Text style={[styles.title, { color: colors.text }]}>
          {isArabic ? 'توازن اليوم' : 'Day Record'}
        </Text>
        <View style={[styles.totalsWrap, isArabic && styles.rowRtl]}>
          <Text style={[styles.wallText, { color: colors.textMuted }]}>
            {isArabic
              ? `${formatDurationCompact(wallClock, true)} فعلي`
              : `${formatDurationCompact(wallClock, false)} elapsed`}
          </Text>
          {hasParallelDelta && (
            <Text style={[styles.effortText, { color: bucketColor('planned_focus', isDarkMode) }]}>
              {isArabic
                ? `(${formatDurationCompact(totalEffort, true)} جهد)`
                : `(${formatDurationCompact(totalEffort, false)} credit)`}
            </Text>
          )}
        </View>
      </View>

      <View
        style={[
          styles.track,
          { backgroundColor: colors.surfaceHigh, flexDirection: isArabic ? 'row-reverse' : 'row' },
        ]}
      >
        {totalEffort === 0 ? (
          <View style={[styles.emptySeg, { backgroundColor: colors.border }]} />
        ) : (
          BUCKET_ORDER.map((key) => {
            const val = totals[key] || 0;
            if (val <= 0) return null;
            return (
              <View
                key={key}
                style={{
                  flex: val,
                  height: '100%',
                  backgroundColor: bucketColor(key, isDarkMode),
                }}
              />
            );
          })
        )}
      </View>

      <View style={[styles.legendGrid, isArabic && styles.rowRtl]}>
        {BUCKET_ORDER.map((key) => {
          const meta = BUCKET_META[key];
          const color = bucketColor(key, isDarkMode);
          return (
            <View
              key={key}
              style={[
                styles.legendChip,
                {
                  backgroundColor: colors.surfaceHigh,
                  borderColor: colors.border,
                  flexDirection: isArabic ? 'row-reverse' : 'row',
                },
              ]}
            >
              <View style={[styles.swatch, { backgroundColor: color }]} />
              <Text style={[styles.legendLabel, { color: colors.textMuted }]} numberOfLines={1}>
                {isArabic ? meta.labelAr : meta.labelEn}
              </Text>
              <Text style={[styles.legendVal, { color: colors.text }]}>
                {formatDurationCompact(totals[key] || 0, isArabic)}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  totalsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  wallText: {
    fontSize: 12,
    fontWeight: '600',
  },
  effortText: {
    fontSize: 12,
    fontWeight: '700',
  },
  track: {
    height: 10,
    borderRadius: 6,
    overflow: 'hidden',
    gap: 2,
  },
  emptySeg: {
    flex: 1,
    opacity: 0.35,
  },
  legendGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  legendChip: {
    width: '48%',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  swatch: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendLabel: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  legendVal: {
    fontSize: 12,
    fontWeight: '800',
  },
});
