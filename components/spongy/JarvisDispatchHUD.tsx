import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  FadeInDown,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type { SpongyMessage, SpongyReceiptItem } from '@/hooks/useSpongyOrchestrator';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';

interface JarvisDispatchHUDProps {
  isRecording: boolean;
  isProcessing: boolean;
  recordingDurationSec: number;
  message: SpongyMessage | null;
  userTranscript?: string;
  isArabic: boolean;
  onDismiss?: () => void;
  onUndoItem: (messageId: string, receiptItemId: string) => void;
  onConfirmLink: (suggestion: any, messageId: string) => void;
  onResolveOverlap: (
    messageId: string,
    newLogId: string,
    existingLogId: string,
    mode: 'trim' | 'keep_both'
  ) => void;
  onJumpToPanel: (item: SpongyReceiptItem) => void;
  onReviseCapture?: (revisedText: string) => Promise<void> | void;
}

const PANEL_META: Record<string, { icon: any; en: string; ar: string }> = {
  timeline: { icon: 'time-outline', en: 'Timeline', ar: 'الخط الزمني' },
  planner: { icon: 'calendar-outline', en: 'Planner', ar: 'المخطط' },
  spaces: { icon: 'layers-outline', en: 'Spaces', ar: 'المساحات' },
  goals: { icon: 'flag-outline', en: 'Goals', ar: 'الأهداف' },
  notes: { icon: 'document-text-outline', en: 'Notes', ar: 'الملاحظات' },
  streak: { icon: 'flame-outline', en: 'Day Control', ar: 'حالة اليوم' },
  widgets: { icon: 'grid-outline', en: 'Widgets', ar: 'الودجات' },
  memory: { icon: 'hardware-chip-outline', en: 'Memory', ar: 'الذاكرة' },
};

function formatClock12(ts: number, isArabic: boolean): string {
  const dt = new Date(ts);
  const h = dt.getHours();
  const m = String(dt.getMinutes()).padStart(2, '0');
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const suffix = h >= 12 ? (isArabic ? 'م' : 'PM') : isArabic ? 'ص' : 'AM';
  return `${h12}:${m} ${suffix}`;
}

export const JarvisDispatchHUD: React.FC<JarvisDispatchHUDProps> = ({
  isRecording,
  isProcessing,
  recordingDurationSec,
  message,
  userTranscript,
  isArabic,
  onDismiss,
  onUndoItem,
  onConfirmLink,
  onResolveOverlap,
  onJumpToPanel,
  onReviseCapture,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const pulse = useSharedValue(0.6);
  const [revealedCount, setRevealedCount] = useState(0);
  const [lastAnimatedMsgId, setLastAnimatedMsgId] = useState<string | null>(null);
  const [revising, setRevising] = useState(false);
  const [reviseDraft, setReviseDraft] = useState('');

  useEffect(() => {
    if (isRecording || isProcessing) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 480 }),
          withTiming(0.35, { duration: 480 })
        ),
        -1,
        true
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = withTiming(1, { duration: 200 });
    }
    return () => cancelAnimation(pulse);
  }, [isProcessing, isRecording, pulse]);

  const pulseDotStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
    transform: [{ scale: 0.85 + pulse.value * 0.28 }],
  }));

  const receiptItems = message?.receiptItems || [];

  useEffect(() => {
    if (!message?._id || receiptItems.length === 0) {
      setRevealedCount(0);
      return;
    }
    if (lastAnimatedMsgId === message._id) {
      setRevealedCount(receiptItems.length);
      return;
    }
    setLastAnimatedMsgId(message._id);
    setRevising(false);
    setRevealedCount(0);
    const timers: ReturnType<typeof setTimeout>[] = [];
    receiptItems.forEach((_, idx) => {
      const t = setTimeout(() => {
        setRevealedCount(idx + 1);
        Haptics.selectionAsync().catch(() => {});
      }, Math.min(idx * 150, 800));
      timers.push(t);
    });
    return () => timers.forEach(clearTimeout);
  }, [message?._id, receiptItems.length, lastAnimatedMsgId]);

  if (isRecording || isProcessing) {
    const mins = Math.floor(Math.max(0, recordingDurationSec) / 60);
    const secs = Math.floor(Math.max(0, recordingDurationSec) % 60);
    const clock = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    return (
      <Animated.View
        entering={FadeInDown.duration(180)}
        style={[
          styles.liveCard,
          {
            backgroundColor: palette.surface,
            borderColor: isRecording ? palette.rose : palette.lavender,
          },
          isArabic && styles.rowRtl,
        ]}
      >
        <Animated.View
          style={[
            styles.liveDot,
            { backgroundColor: isRecording ? palette.rose : palette.lavender },
            pulseDotStyle,
          ]}
        />
        <View style={styles.liveBody}>
          <Text
            style={[
              styles.liveKicker,
              {
                color: isRecording ? palette.rose : palette.lavender,
                textAlign: isArabic ? 'right' : 'left',
              },
            ]}
          >
            {isRecording
              ? isArabic
                ? `سبونجي يستمع الآن · ${clock}`
                : `SPONGY LISTENING · ${clock}`
              : isArabic
              ? 'جارٍ التحليل والتنفيذ عبر التطبيق…'
              : 'ANALYZING & EXECUTING ACROSS APP…'}
          </Text>
          <Text
            style={[
              styles.liveSub,
              { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
            ]}
            numberOfLines={1}
          >
            {isRecording
              ? isArabic
                ? 'تحدث بطبيعتك · اضغط سبونجي للإيقاف والتنفيذ'
                : 'Speak naturally · Tap Spongy to execute'
              : isArabic
              ? 'الخط الزمني · المهام · المساحات · الأهداف'
              : 'Updating Timeline · Tasks · Spaces · Goals'}
          </Text>
        </View>
      </Animated.View>
    );
  }

  if (!message) return null;

  const suggestedLinks = (message.suggestedLinks || []).filter((s) => !s.resolved);
  const overlap = message.overlapChoice;
  const heardText = (userTranscript || message.transcript || '').trim();
  const visibleItems = receiptItems.slice(0, Math.max(revealedCount, 0));
  const appliedCount = receiptItems.filter((i) => !i.undone && i.kind !== 'action_failed').length;
  const recordedTimeLabel = message.recordedAt
    ? formatClock12(message.recordedAt, isArabic)
    : null;

  const handleOpenRevise = () => {
    Haptics.selectionAsync();
    setReviseDraft(heardText);
    setRevising((v) => !v);
  };

  const handleSubmitRevise = async () => {
    const trimmed = reviseDraft.trim();
    if (!trimmed || !onReviseCapture) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setRevising(false);
    await onReviseCapture(trimmed);
  };

  return (
    <Animated.View
      entering={FadeInDown.duration(240)}
      style={[
        styles.card,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderLeftColor: isArabic ? palette.border : palette.lavender,
          borderRightColor: isArabic ? palette.lavender : palette.border,
          borderLeftWidth: isArabic ? 1 : 3.5,
          borderRightWidth: isArabic ? 3.5 : 1,
        },
      ]}
    >
      {/* Clear Status Header with Checkmark Pill + Timestamp */}
      <View style={[styles.headerRow, isArabic && styles.rowRtl]}>
        <View style={[styles.kickerWrap, isArabic && styles.rowRtl]}>
          <View
            style={[
              styles.statusPill,
              {
                backgroundColor: appliedCount > 0 ? palette.lime + '24' : palette.surfaceHigh,
                borderColor: appliedCount > 0 ? palette.lime + '60' : palette.border,
              },
              isArabic && styles.rowRtl,
            ]}
          >
            <Ionicons
              name={appliedCount > 0 ? 'checkmark-circle' : 'chatbubble-ellipses-outline'}
              size={12}
              color={appliedCount > 0 ? palette.lime : palette.lavender}
            />
            <Text
              style={[
                styles.statusPillText,
                { color: appliedCount > 0 ? palette.lime : palette.lavender },
              ]}
            >
              {appliedCount > 0
                ? isArabic
                  ? `تم تنفيذ ${appliedCount} ${appliedCount === 1 ? 'إجراء' : 'إجراءات'}`
                  : `${appliedCount} Action${appliedCount === 1 ? '' : 's'} Applied`
                : isArabic
                ? 'رد سبونجي'
                : 'Spongy Reply'}
            </Text>
          </View>
          {recordedTimeLabel && (
            <Text style={[styles.timeStamp, { color: palette.inkMuted }]}>
              {recordedTimeLabel}
            </Text>
          )}
        </View>

        <View style={[styles.headerRight, isArabic && styles.rowRtl]}>
          {onReviseCapture && (
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={handleOpenRevise}
              style={[
                styles.reviseBtn,
                {
                  backgroundColor: revising ? palette.lavender + '24' : palette.surfaceHigh,
                  borderColor: revising ? palette.lavender : palette.border,
                },
                isArabic && styles.rowRtl,
              ]}
            >
              <Ionicons name="refresh-outline" size={12} color={palette.lavender} />
              <Text style={[styles.reviseBtnText, { color: palette.lavender }]}>
                {isArabic ? 'تعديل / إعادة تحليل' : 'Revise'}
              </Text>
            </TouchableOpacity>
          )}
          {onDismiss && (
            <TouchableOpacity
              onPress={onDismiss}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close" size={16} color={palette.inkMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Inline Revise & Re-analyze Composer */}
      {revising && (
        <View
          style={[
            styles.reviseBox,
            { backgroundColor: palette.ground, borderColor: palette.lavender },
          ]}
        >
          <Text style={[styles.reviseHint, { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' }]}>
            {isArabic
              ? 'عدّل النص أو أضف تفاصيل وسيعيد سبونجي التحليل والتنفيذ:'
              : 'Edit or clarify what you meant and Spongy will re-analyze & execute:'}
          </Text>
          <TextInput
            value={reviseDraft}
            onChangeText={setReviseDraft}
            multiline
            placeholder={isArabic ? 'مثال: اشتغلت من 2 إلى 4 على التصميم…' : 'e.g. Actually 2 PM to 4 PM on Design…'}
            placeholderTextColor={palette.inkMuted}
            style={[
              styles.reviseInput,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                color: palette.ink,
                textAlign: isArabic ? 'right' : 'left',
              },
            ]}
          />
          <View style={[styles.reviseActions, isArabic && styles.rowRtl]}>
            <TouchableOpacity
              onPress={() => setRevising(false)}
              style={[styles.cancelBtn, { borderColor: palette.border }]}
            >
              <Text style={[styles.cancelText, { color: palette.inkMuted }]}>
                {isArabic ? 'إلغاء' : 'Cancel'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleSubmitRevise}
              style={[styles.applyReviseBtn, { backgroundColor: palette.lavender }]}
            >
              <Ionicons name="sparkles" size={12} color={palette.onLavender} />
              <Text style={[styles.applyReviseText, { color: palette.onLavender }]}>
                {isArabic ? 'إعادة التحليل والتنفيذ' : 'Re-analyze & Apply'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Verbatim Transcript */}
      {!revising && heardText.length > 0 && (
        <View
          style={[
            styles.transcriptBox,
            { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
          ]}
        >
          <Text
            style={[
              styles.transcriptText,
              { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
            ]}
            numberOfLines={2}
          >
            {isArabic ? `أنت: "${heardText}"` : `You: "${heardText}"`}
          </Text>
        </View>
      )}

      {/* Reply */}
      <Text
        style={[
          styles.reply,
          { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
        ]}
      >
        {message.text}
      </Text>

      {/* Clear Executed Operations List with Checkmark + Panel Destination + Human Time */}
      {visibleItems.length > 0 && (
        <View style={styles.opsList}>
          {visibleItems.map((item) => {
            const pKey = item.targetPanel || 'timeline';
            const meta = PANEL_META[pKey] || PANEL_META.timeline;
            const isFailed = item.kind === 'action_failed';
            const timeHint =
              typeof item.targetTimeMs === 'number'
                ? formatClock12(item.targetTimeMs, isArabic)
                : null;

            return (
              <Animated.View
                key={item.id}
                entering={FadeInDown.duration(180)}
                style={[
                  styles.opRow,
                  {
                    backgroundColor: palette.surfaceHigh,
                    borderColor: isFailed ? palette.roseBorder : palette.border,
                  },
                  isArabic && styles.rowRtl,
                ]}
              >
                <Ionicons
                  name={
                    item.undone
                      ? 'remove-circle-outline'
                      : isFailed
                      ? 'alert-circle'
                      : 'checkmark-circle'
                  }
                  size={16}
                  color={
                    item.undone
                      ? palette.inkMuted
                      : isFailed
                      ? palette.rose
                      : palette.lime
                  }
                />
                <View style={styles.opContent}>
                  <Text
                    style={[
                      styles.opSummary,
                      {
                        color: item.undone ? palette.inkMuted : palette.ink,
                        textDecorationLine: item.undone ? 'line-through' : 'none',
                        textAlign: isArabic ? 'right' : 'left',
                      },
                    ]}
                    numberOfLines={2}
                  >
                    {item.summary}
                  </Text>
                  <Text
                    style={[
                      styles.opMeta,
                      { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
                    ]}
                  >
                    {item.undone
                      ? isArabic
                        ? 'تم التراجع عن هذا الإجراء'
                        : 'Undone'
                      : isFailed
                      ? isArabic
                        ? 'لم يكتمل — اضغط تعديل لإعادة المحاولة'
                        : 'Not applied — tap Revise to retry'
                      : `${isArabic ? meta.ar : meta.en}${timeHint ? ` · ${timeHint}` : ''}`}
                  </Text>
                </View>

                {!item.undone && !isFailed && (
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => {
                      Haptics.selectionAsync();
                      onJumpToPanel(item);
                    }}
                    style={[
                      styles.jumpPill,
                      { backgroundColor: palette.ground, borderColor: palette.border },
                      isArabic && styles.rowRtl,
                    ]}
                  >
                    <Ionicons name={meta.icon} size={11} color={palette.lavender} />
                    <Text style={[styles.jumpText, { color: palette.lavender }]}>
                      {isArabic ? 'عرض' : 'Open'}
                    </Text>
                  </TouchableOpacity>
                )}

                {item.canUndo && !item.undone && (
                  <TouchableOpacity
                    onPress={() => {
                      Haptics.selectionAsync();
                      onUndoItem(message._id, item.id);
                    }}
                    style={[styles.undoBtn, { borderColor: palette.border }]}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Ionicons name="arrow-undo-outline" size={12} color={palette.cream} />
                  </TouchableOpacity>
                )}
              </Animated.View>
            );
          })}
        </View>
      )}

      {/* Confirm-Before-Link Chips */}
      {suggestedLinks.length > 0 && (
        <View style={[styles.chipsWrap, isArabic && styles.rowRtl]}>
          {suggestedLinks.map((sug) => (
            <TouchableOpacity
              key={sug.id}
              onPress={() => {
                Haptics.selectionAsync();
                onConfirmLink(sug, message._id);
              }}
              style={[styles.linkChip, { backgroundColor: palette.mint }]}
            >
              <Ionicons name="link-outline" size={13} color={palette.onMint} />
              <Text style={[styles.linkText, { color: palette.onMint }]}>
                {isArabic
                  ? `ربط بـ "${sug.entityName}"؟`
                  : `Link "${sug.entityName}"?`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Overlap Resolution */}
      {overlap && !overlap.resolvedMode && (
        <View style={[styles.overlapRow, isArabic && styles.rowRtl]}>
          <Text style={[styles.overlapLabel, { color: palette.inkMuted }]}>
            {isArabic ? 'تداخل:' : 'Overlap:'}
          </Text>
          <TouchableOpacity
            style={[
              styles.overlapBtn,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            ]}
            onPress={() =>
              onResolveOverlap(message._id, overlap.newLogId, overlap.existingLogId, 'trim')
            }
          >
            <Text style={[styles.overlapBtnText, { color: palette.ink }]}>
              {isArabic ? 'قص التداخل' : 'Trim'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.overlapBtn,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
            ]}
            onPress={() =>
              onResolveOverlap(
                message._id,
                overlap.newLogId,
                overlap.existingLogId,
                'keep_both'
              )
            }
          >
            <Text style={[styles.overlapBtnText, { color: palette.ink }]}>
              {isArabic ? 'إبقاء الاثنين' : 'Keep both'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  liveCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    borderRadius: 16,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  liveDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
  },
  liveBody: {
    flex: 1,
    gap: 2,
  },
  liveKicker: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  liveSub: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
    gap: 9,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  kickerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 1,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusPillText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  timeStamp: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '600',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  reviseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  reviseBtnText: {
    fontSize: 10,
    fontWeight: '700',
  },
  reviseBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  reviseHint: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  reviseInput: {
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
    minHeight: 54,
  },
  reviseActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  cancelBtn: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  cancelText: {
    fontSize: 11,
    fontWeight: '700',
  },
  applyReviseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  applyReviseText: {
    fontSize: 11,
    fontWeight: '800',
  },
  transcriptBox: {
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  transcriptText: {
    fontSize: 11.5,
    fontStyle: 'italic',
    lineHeight: 16,
  },
  reply: {
    fontSize: 13.5,
    fontWeight: '600',
    lineHeight: 19,
  },
  opsList: {
    gap: 6,
  },
  opRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  opContent: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  opSummary: {
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  opMeta: {
    fontSize: 10,
    fontWeight: '600',
  },
  jumpPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  jumpText: {
    fontSize: 10,
    fontWeight: '700',
  },
  undoBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  linkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  linkText: {
    fontSize: 11,
    fontWeight: '700',
  },
  overlapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  overlapLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  overlapBtn: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  overlapBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
});
