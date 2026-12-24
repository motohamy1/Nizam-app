import React, { useEffect, useState } from 'react';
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
import { fillColor, textOn } from '@/utils/colorUtils';
import { BUCKET_META, BucketKey, bucketColor } from './spongyTheme';

interface ActivityLogEditModalProps {
  log: any | null;
  onClose: () => void;
  isArabic: boolean;
  onSave: (patch: { id: string; title: string; bucket: BucketKey; durationMs: number }) => void;
  onDelete: (id: string) => void;
  onMakeActive?: (log: any) => void | Promise<void>;
}

const BUCKETS: BucketKey[] = ['planned_focus', 'reactive_work', 'rest', 'drift'];

export const ActivityLogEditModal: React.FC<ActivityLogEditModalProps> = ({
  log,
  onClose,
  isArabic,
  onSave,
  onDelete,
  onMakeActive,
}) => {
  const { colors, isDarkMode } = useTheme();
  const [title, setTitle] = useState('');
  const [bucket, setBucket] = useState<BucketKey>('planned_focus');
  const [minutes, setMinutes] = useState('30');

  useEffect(() => {
    if (log) {
      setTitle(log.title || '');
      setBucket((log.bucket as BucketKey) || 'planned_focus');
      setMinutes(String(Math.max(1, Math.round((log.durationMs || 60000) / 60000))));
    }
  }, [log]);

  if (!log) return null;

  const stepMins = (delta: number) => {
    const next = Math.max(5, (parseInt(minutes, 10) || 0) + delta);
    Haptics.selectionAsync();
    setMinutes(String(next));
  };

  const saveFill = fillColor('#dbd4fd', isDarkMode);
  const saveInk = textOn(saveFill, '#23173D', '#FFFFFF');

  return (
    <KeyboardModalSheet
      variant="dialog"
      visible={Boolean(log)}
      onClose={onClose}
      backdropColor="rgba(14,15,20,0.72)"
    >
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 16 }}>
          <View style={[styles.header, isArabic && styles.rowRtl]}>
            <Text style={[styles.title, { color: colors.text }]}>
              {isArabic ? 'تعديل السجل' : 'Edit Log'}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={isArabic ? 'عنوان النشاط' : 'Activity title'}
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

          <View style={styles.section}>
            <Text style={[styles.label, { color: colors.textMuted }]}>
              {isArabic ? 'المدة (بالدقائق)' : 'Duration (minutes)'}
            </Text>
            <View style={[styles.stepperRow, isArabic && styles.rowRtl]}>
              <TouchableOpacity
                style={[styles.stepBtn, { backgroundColor: colors.surfaceHigh, borderColor: colors.border }]}
                onPress={() => stepMins(-15)}
              >
                <Text style={[styles.stepText, { color: colors.text }]}>-15</Text>
              </TouchableOpacity>
              <TextInput
                value={minutes}
                onChangeText={(v) => setMinutes(v.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                style={[
                  styles.minInput,
                  { backgroundColor: colors.surfaceHigh, borderColor: colors.border, color: colors.text },
                ]}
              />
              <TouchableOpacity
                style={[styles.stepBtn, { backgroundColor: colors.surfaceHigh, borderColor: colors.border }]}
                onPress={() => stepMins(15)}
              >
                <Text style={[styles.stepText, { color: colors.text }]}>+15</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={[styles.label, { color: colors.textMuted }]}>
              {isArabic ? 'التصنيف الزمني' : 'Time Bucket'}
            </Text>
            <View style={[styles.bucketGrid, isArabic && styles.rowRtl]}>
              {BUCKETS.map((b) => {
                const active = bucket === b;
                const col = bucketColor(b, isDarkMode);
                return (
                  <TouchableOpacity
                    key={b}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setBucket(b);
                    }}
                    style={[
                      styles.bucketPill,
                      {
                        backgroundColor: active ? colors.surfaceHigh : colors.bg,
                        borderColor: active ? col : colors.border,
                        borderWidth: active ? 2 : 1,
                      },
                    ]}
                  >
                    <View style={[styles.dot, { backgroundColor: col }]} />
                    <Text style={[styles.bucketText, { color: colors.text }]}>
                      {isArabic ? BUCKET_META[b].labelAr : BUCKET_META[b].labelEn}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {onMakeActive && (
            <TouchableOpacity
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                onMakeActive(log);
                onClose();
              }}
              style={[
                styles.makeActiveBtn,
                { backgroundColor: '#C8F135' },
                isArabic && styles.rowRtl,
              ]}
              activeOpacity={0.85}
            >
              <Ionicons name="play" size={16} color="#16270E" />
              <Text style={styles.makeActiveText}>
                {isArabic ? 'تشغيل كمهمة نشطة' : 'Make Active'}
              </Text>
            </TouchableOpacity>
          )}

          <View style={[styles.footer, isArabic && styles.rowRtl]}>
            <TouchableOpacity
              onPress={() => {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                onDelete(log._id);
                onClose();
              }}
              style={[styles.deleteBtn, { borderColor: isDarkMode ? '#FB7185' : '#BB2441' }]}
            >
              <Ionicons name="trash-outline" size={16} color={isDarkMode ? '#FB7185' : '#BB2441'} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                const minsNum = Math.max(1, parseInt(minutes, 10) || 1);
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onSave({
                  id: log._id,
                  title: title.trim() || log.title,
                  bucket,
                  durationMs: minsNum * 60000,
                });
                onClose();
              }}
              style={[styles.saveBtn, { backgroundColor: saveFill }]}
            >
              <Text style={[styles.saveText, { color: saveInk }]}>
                {isArabic ? 'حفظ التعديلات' : 'Save Changes'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </KeyboardModalSheet>
  );
};

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxHeight: '100%',
    flexShrink: 1,
    borderRadius: 20,
    borderWidth: 1,
    padding: 24,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
  },
  section: {
    gap: 8,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  stepText: {
    fontSize: 13,
    fontWeight: '800',
  },
  minInput: {
    flex: 1,
    textAlign: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: '800',
  },
  bucketGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  bucketPill: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  bucketText: {
    fontSize: 12,
    fontWeight: '700',
  },
  makeActiveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 44,
    borderRadius: 14,
  },
  makeActiveText: {
    color: '#16270E',
    fontSize: 14,
    fontWeight: '800',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  deleteBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: {
    fontSize: 14,
    fontWeight: '800',
  },
});
