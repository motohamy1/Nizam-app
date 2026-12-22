import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type { SpongyDaySession } from '@/hooks/useSpongyOrchestrator';
import {
  MONO_FONT,
  format24hTime,
  formatMinutes24h,
  getSpongyPalette,
} from './spongyTheme';

interface PreStartAndMorningGapCardProps {
  session: SpongyDaySession | null | undefined;
  isToday: boolean;
  isArabic: boolean;
  onStartDay: () => void;
  onDayOff: () => void;
  onVoiceLog: () => void;
  onResolveGap: (choice: 'slept_in' | 'errands' | 'wasted') => void;
}

export const PreStartAndMorningGapCard: React.FC<PreStartAndMorningGapCardProps> = ({
  session,
  isToday,
  isArabic,
  onStartDay,
  onDayOff,
  onVoiceLog,
  onResolveGap,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);

  const traceStyle = (color: string) =>
    isArabic
      ? {
          borderRightWidth: 3,
          borderRightColor: color,
          paddingRight: 16,
          paddingLeft: 14,
        }
      : {
          borderLeftWidth: 3,
          borderLeftColor: color,
          paddingLeft: 16,
          paddingRight: 14,
        };

  // 1. Pending 3-Way Morning Gap Check
  if (session?.morningGapStatus === 'pending') {
    const baselineLabel = formatMinutes24h(session.wakeBaselineMins);
    const fromLabel = session.morningGapFromMs
      ? format24hTime(session.morningGapFromMs)
      : baselineLabel;
    const toLabel = session.morningGapToMs
      ? format24hTime(session.morningGapToMs)
      : format24hTime(Date.now());
    const gapHrs =
      session.morningGapFromMs && session.morningGapToMs
        ? Math.max(
            1,
            Math.round((session.morningGapToMs - session.morningGapFromMs) / 3600000)
          )
        : 1;

    return (
      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
          traceStyle(palette.rose),
        ]}
      >
        <View style={[styles.metaRow, isArabic && styles.rowRtl]}>
          <Text style={[styles.kicker, { color: palette.rose }]} numberOfLines={1}>
            {isArabic
              ? `فحص الصباح · أساس ${baselineLabel}`
              : `MORNING CHECK · ${baselineLabel} BASELINE`}
          </Text>
          <View style={[styles.gapPill, { backgroundColor: palette.surfaceHigh }]}>
            <Text style={[styles.gapPillText, { color: palette.rose }]}>
              {isArabic ? `فجوة ${gapHrs}س` : `${gapHrs}H GAP`}
            </Text>
          </View>
        </View>

        <Text
          style={[
            styles.title,
            { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
          ]}
        >
          {isArabic
            ? `أين ذهب الوقت من ${fromLabel} إلى ${toLabel}؟`
            : `Where did ${fromLabel} to ${toLabel} go?`}
        </Text>

        <Text
          style={[
            styles.desc,
            { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
          ]}
        >
          {isArabic
            ? 'ضغطة واحدة تحفظ صدق صباحك بدون عقوبة.'
            : 'One tap keeps your morning honest, no penalty.'}
        </Text>

        <View style={[styles.actions, isArabic && styles.rowRtl]}>
          <TouchableOpacity
            activeOpacity={0.82}
            style={[
              styles.chip,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            ]}
            onPress={() => {
              Haptics.selectionAsync();
              onResolveGap('slept_in');
            }}
          >
            <Text style={[styles.chipText, { color: palette.ink }]}>
              {isArabic ? 'نمت أكثر' : 'Slept in'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.82}
            style={[
              styles.chip,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            ]}
            onPress={() => {
              Haptics.selectionAsync();
              onResolveGap('errands');
            }}
          >
            <Text style={[styles.chipText, { color: palette.ink }]}>
              {isArabic ? 'عمل بالخارج' : 'Offline work'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.82}
            style={[
              styles.chip,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            ]}
            onPress={() => {
              Haptics.selectionAsync();
              onResolveGap('wasted');
            }}
          >
            <Text style={[styles.chipText, { color: palette.ink }]}>
              {isArabic ? 'وقت ضائع' : 'Wasted time'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // 2. Day Off Shielded State
  if (
    session?.mode === 'day_off_planned' ||
    session?.mode === 'day_off_unplanned'
  ) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
          traceStyle(palette.mint),
        ]}
      >
        <View style={[styles.metaRow, isArabic && styles.rowRtl]}>
          <Text style={[styles.kicker, { color: palette.mint }]}>
            {isArabic ? 'يوم راحة محمي' : 'DAY OFF · STREAK SHIELDED'}
          </Text>
          <View style={[styles.gapPill, { backgroundColor: palette.surfaceHigh }]}>
            <Text style={[styles.gapPillText, { color: palette.mint }]}>
              {isArabic ? 'راحة' : 'REST'}
            </Text>
          </View>
        </View>
        <Text
          style={[
            styles.title,
            { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
          ]}
        >
          {isArabic
            ? 'خذ راحتك — استمراريتك محمية اليوم.'
            : 'Take it easy — your streak is protected today.'}
        </Text>
        <View style={[styles.actions, isArabic && styles.rowRtl]}>
          <TouchableOpacity
            activeOpacity={0.82}
            style={[
              styles.chip,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            ]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onVoiceLog();
            }}
          >
            <Text style={[styles.chipText, { color: palette.ink }]}>
              {isArabic ? 'تسجيل اختياري' : 'Optional log'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // 3. Calm Pre-Start State
  if (isToday && !session?.startedAt) {
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
          traceStyle(palette.lavender),
        ]}
      >
        <View style={[styles.metaRow, isArabic && styles.rowRtl]}>
          <Text style={[styles.kicker, { color: palette.lavender }]}>
            {isArabic ? 'بداية هادئة · بدون عقوبة' : 'CALM START · NO PENALTY'}
          </Text>
          <View style={[styles.gapPill, { backgroundColor: palette.surfaceHigh }]}>
            <Text style={[styles.gapPillText, { color: palette.lavender }]}>
              {formatMinutes24h(session?.wakeBaselineMins)}
            </Text>
          </View>
        </View>

        <Text
          style={[
            styles.title,
            { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
          ]}
        >
          {isArabic ? 'في انتظارك — بدون استعجال.' : 'Waiting for you — no rush.'}
        </Text>

        <Text
          style={[
            styles.desc,
            { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
          ]}
        >
          {isArabic
            ? 'ابدأ يومك، سجّل بصوتك، أو خذ يوم راحة محمي.'
            : 'Start your day, log by voice, or take a shielded Day Off.'}
        </Text>

        <View style={[styles.actions, isArabic && styles.rowRtl]}>
          <TouchableOpacity
            activeOpacity={0.85}
            style={[
              styles.chip,
              {
                backgroundColor: palette.lavender,
                borderColor: palette.lavender,
              },
            ]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              onStartDay();
            }}
          >
            <Text style={[styles.chipText, { color: palette.onLavender }]}>
              {isArabic ? 'ابدأ اليوم' : 'Start Day'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.82}
            style={[
              styles.chip,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            ]}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onVoiceLog();
            }}
          >
            <Text style={[styles.chipText, { color: palette.ink }]}>
              {isArabic ? 'تسجيل صوتي' : 'Voice log'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.82}
            style={[
              styles.chip,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            ]}
            onPress={() => {
              Haptics.selectionAsync();
              onDayOff();
            }}
          >
            <Text style={[styles.chipText, { color: palette.ink }]}>
              {isArabic ? 'يوم راحة' : 'Day off'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return null;
};

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 11,
    gap: 6,
    overflow: 'hidden',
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
  kicker: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.65,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  gapPill: {
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  gapPillText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 0.45,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.3,
    lineHeight: 20,
  },
  desc: {
    fontSize: 11.5,
    fontWeight: '500',
    lineHeight: 15,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingTop: 2,
  },
  chip: {
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 11,
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
});
