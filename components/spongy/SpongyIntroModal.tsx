import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { KeyboardModalSheet } from '@/components/keyboard';
import { fillColor, modeColor, textOn } from '@/utils/colorUtils';

interface SpongyIntroModalProps {
  visible: boolean;
  isArabic: boolean;
  onComplete: (answers: {
    wakeBaseline: string;
    sleepCutoff: string;
    restDay: string;
    topPriority?: string;
  }) => void;
  onSkip: () => void;
}

const WAKE_OPTIONS = ['06:00', '07:00', '08:00', '09:00', '10:00'];
const CUTOFF_OPTIONS = ['01:00', '02:00', '03:00', '04:00', '07:00'];
const REST_DAYS = [
  { key: 'friday', en: 'Fri', ar: 'جمعة' },
  { key: 'saturday', en: 'Sat', ar: 'سبت' },
  { key: 'sunday', en: 'Sun', ar: 'أحد' },
  { key: 'none', en: 'Flexible', ar: 'مرن' },
];

export const SpongyIntroModal: React.FC<SpongyIntroModalProps> = ({
  visible,
  isArabic,
  onComplete,
  onSkip,
}) => {
  const { colors, isDarkMode } = useTheme();
  const [wake, setWake] = useState('08:00');
  const [cutoff, setCutoff] = useState('02:00');
  const [restDay, setRestDay] = useState('friday');
  const [priority, setPriority] = useState('');

  const ctaFill = fillColor('#dbd4fd', isDarkMode);
  const ctaInk = textOn(ctaFill, '#23173D', '#FFFFFF');

  const renderChip = (label: string, active: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={label}
      activeOpacity={0.85}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={[
        styles.chip,
        {
          backgroundColor: active ? fillColor('#f6e5c9', isDarkMode) : colors.surfaceHigh,
          borderColor: active ? modeColor('#f6e5c9', isDarkMode) : colors.border,
        },
      ]}
    >
      <Text
        style={[
          styles.chipText,
          {
            color: active
              ? textOn(fillColor('#f6e5c9', isDarkMode), '#2D1E0C', '#FFFFFF')
              : colors.text,
          },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );

  return (
    <KeyboardModalSheet
      variant="dialog"
      visible={visible}
      onClose={onSkip}
      backdropColor="rgba(14,15,20,0.72)"
    >
      <View
        style={[
          styles.sheet,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
          <View style={[styles.header, isArabic && styles.rowRtl]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.text }]}>
                {isArabic ? 'تعريف سريع في 30 ثانية' : '30-Second Spongy Intro'}
              </Text>
              <Text style={[styles.sub, { color: colors.textMuted }]}>
                {isArabic
                  ? 'يمكنك التخطي وسيتعلم سبونجي إيقاعك تلقائياً.'
                  : 'Skip anytime — Spongy learns quietly as you go.'}
              </Text>
            </View>
            <TouchableOpacity onPress={onSkip} style={styles.skipBtn}>
              <Text style={[styles.skipText, { color: colors.textMuted }]}>
                {isArabic ? 'تخطي' : 'Skip'}
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>
                {isArabic ? 'متوسط وقت الاستيقاظ' : 'Usual wake time'}
              </Text>
              <View style={[styles.chipRow, isArabic && styles.rowRtl]}>
                {WAKE_OPTIONS.map((w) => renderChip(w, wake === w, () => setWake(w)))}
              </View>
            </View>

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>
                {isArabic ? 'نهاية اليوم / النوم' : 'Sleep cutoff (night-owl continuity)'}
              </Text>
              <View style={[styles.chipRow, isArabic && styles.rowRtl]}>
                {CUTOFF_OPTIONS.map((c) => renderChip(c, cutoff === c, () => setCutoff(c)))}
              </View>
            </View>

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>
                {isArabic ? 'يوم الراحة الأسبوعي المجاني' : 'Free weekly rest day'}
              </Text>
              <View style={[styles.chipRow, isArabic && styles.rowRtl]}>
                {REST_DAYS.map((r) =>
                  renderChip(isArabic ? r.ar : r.en, restDay === r.key, () => setRestDay(r.key))
                )}
              </View>
            </View>

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.text }]}>
                {isArabic ? 'أولويتك الحالية (اختياري)' : 'Top priority right now (optional)'}
              </Text>
              <TextInput
                value={priority}
                onChangeText={setPriority}
                placeholder={isArabic ? 'مثال: إطلاق النسخة الأولى' : 'e.g. Ship v1 of Nizamy'}
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surfaceHigh,
                    borderColor: colors.border,
                    color: colors.text,
                    textAlign: isArabic ? 'right' : 'left',
                  },
                ]}
              />
            </View>
          </ScrollView>

          <TouchableOpacity
            activeOpacity={0.88}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
              onComplete({
                wakeBaseline: wake,
                sleepCutoff: cutoff,
                restDay,
                topPriority: priority.trim() || undefined,
              });
            }}
            style={[styles.cta, { backgroundColor: ctaFill }]}
          >
            <Ionicons name="checkmark" size={18} color={ctaInk} />
            <Text style={[styles.ctaText, { color: ctaInk }]}>
              {isArabic ? 'حفظ والبدء' : 'Save & Start'}
            </Text>
          </TouchableOpacity>
      </View>
    </KeyboardModalSheet>
  );
};

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    maxHeight: '100%',
    flexShrink: 1,
    borderRadius: 22,
    borderWidth: 1,
    padding: 24,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  sub: {
    fontSize: 12,
    marginTop: 4,
  },
  skipBtn: {
    padding: 8,
  },
  skipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  body: {
    gap: 16,
  },
  field: {
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 14,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 20,
  },
  ctaText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
