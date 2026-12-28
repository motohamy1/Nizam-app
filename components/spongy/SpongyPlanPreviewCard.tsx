import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';

export interface DraftPlanActionItem {
  id: string;
  tool: string;
  argsJson: string;
  kind: string;
  title: string;
  detail: string;
  warning?: string;
}

export interface PendingPlanData {
  status: 'pending' | 'confirmed' | 'cancelled' | 'superseded';
  transcript: string;
  actions: DraftPlanActionItem[];
}

interface SpongyPlanPreviewCardProps {
  message: any;
  isArabic: boolean;
  onConfirm: (
    messageId: string,
    actions: Array<{ id: string; tool: string; argsJson: string; title?: string }>
  ) => Promise<void> | void;
  onCancel: (messageId: string) => Promise<void> | void;
  onReviseByVoice?: (messageId: string) => void;
  onReviseByText?: (messageId: string, editedTranscript: string) => void;
}

function iconForKind(kind: string): string {
  switch (kind) {
    case 'task':
      return 'checkbox-outline';
    case 'reminder':
      return 'notifications-outline';
    case 'meeting':
      return 'videocam-outline';
    case 'appointment':
      return 'calendar-outline';
    case 'note':
      return 'document-text-outline';
    case 'goal':
      return 'flag-outline';
    case 'space':
      return 'layers-outline';
    case 'timer':
      return 'timer-outline';
    case 'log':
    default:
      return 'time-outline';
  }
}

export const SpongyPlanPreviewCard: React.FC<SpongyPlanPreviewCardProps> = ({
  message,
  isArabic,
  onConfirm,
  onCancel,
  onReviseByVoice,
  onReviseByText,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const plan: PendingPlanData | undefined = message?.pendingPlan;

  const [draftActions, setDraftActions] = useState<DraftPlanActionItem[]>(
    () => plan?.actions || []
  );
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [editingTranscript, setEditingTranscript] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState(plan?.transcript || '');
  const [isConfirming, setIsConfirming] = useState(false);

  useEffect(() => {
    setDraftActions(plan?.actions || []);
    setTranscriptDraft(plan?.transcript || '');
  }, [message?._id, plan?.status]);

  if (!plan) return null;

  if (plan.status === 'cancelled' || plan.status === 'superseded') {
    return (
      <View
        style={[
          styles.collapsedCard,
          { backgroundColor: palette.surface, borderColor: palette.border },
          isArabic && styles.rowRtl,
        ]}
      >
        <Ionicons
          name={plan.status === 'cancelled' ? 'close-circle-outline' : 'refresh-outline'}
          size={14}
          color={palette.inkMuted}
        />
        <Text style={[styles.collapsedText, { color: palette.inkMuted }]}>
          {plan.status === 'cancelled'
            ? isArabic
              ? 'تم إلغاء المسودة'
              : 'Draft cancelled'
            : isArabic
            ? 'تم تحديث المسودة بالأسفل'
            : 'Draft updated below'}
        </Text>
      </View>
    );
  }

  const handleSaveActionTitle = (id: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      setDraftActions((prev) =>
        prev.map((a) => (a.id === id ? { ...a, title: trimmed } : a))
      );
    }
    setEditingActionId(null);
  };

  const handleRemoveAction = (id: string) => {
    Haptics.selectionAsync().catch(() => {});
    setDraftActions((prev) => prev.filter((a) => a.id !== id));
  };

  const handleConfirmPress = async () => {
    if (isConfirming || draftActions.length === 0) return;
    setIsConfirming(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    try {
      await onConfirm(
        message._id,
        draftActions.map((a) => ({
          id: a.id,
          tool: a.tool,
          argsJson: a.argsJson,
          title: a.title,
        }))
      );
    } finally {
      setIsConfirming(false);
    }
  };

  const rowDir = isArabic ? styles.rowRtl : undefined;
  const textAlign = isArabic ? 'right' : 'left';

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.surface,
          borderColor: palette.lime,
        },
        isArabic
          ? { borderRightWidth: 3, borderRightColor: palette.lime }
          : { borderLeftWidth: 3, borderLeftColor: palette.lime },
      ]}
    >
      {/* Header */}
      <View style={[styles.headerRow, rowDir]}>
        <View style={[styles.kickerRow, rowDir]}>
          <Ionicons name="checkmark-done-circle" size={14} color={palette.lime} />
          <Text style={[styles.kicker, { color: palette.lime }]}>
            {isArabic
              ? `مراجعة الخطة (${draftActions.length})`
              : `CONFIRM PLAN (${draftActions.length})`}
          </Text>
        </View>
        <Text style={[styles.hintTag, { color: palette.inkMuted }]}>
          {isArabic ? 'لم يُحفظ بعد' : 'Not saved yet'}
        </Text>
      </View>

      {/* Editable Transcript */}
      {Boolean(plan.transcript) && (
        <View
          style={[
            styles.transcriptBox,
            { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
          ]}
        >
          {editingTranscript ? (
            <View style={{ gap: 8 }}>
              <TextInput
                value={transcriptDraft}
                onChangeText={setTranscriptDraft}
                multiline
                style={[
                  styles.transcriptInput,
                  { color: palette.ink, borderColor: palette.border, textAlign },
                ]}
              />
              <View style={[styles.transcriptEditActions, rowDir]}>
                <TouchableOpacity
                  onPress={() => {
                    setEditingTranscript(false);
                    setTranscriptDraft(plan.transcript);
                  }}
                  style={[styles.smallBtn, { borderColor: palette.border }]}
                >
                  <Text style={[styles.smallBtnText, { color: palette.inkMuted }]}>
                    {isArabic ? 'إلغاء' : 'Cancel'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    const trimmed = transcriptDraft.trim();
                    setEditingTranscript(false);
                    if (trimmed && onReviseByText) {
                      onReviseByText(message._id, trimmed);
                    }
                  }}
                  style={[styles.smallBtn, { backgroundColor: palette.lavender, borderColor: palette.lavender }]}
                >
                  <Text style={[styles.smallBtnText, { color: palette.onLavender }]}>
                    {isArabic ? 'إعادة التنظيم' : 'Re-plan'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={[styles.transcriptRow, rowDir]}>
              <Text
                style={[styles.transcriptText, { color: palette.inkMuted, textAlign }]}
                numberOfLines={4}
              >
                {isArabic ? `سمعتك: "${plan.transcript}"` : `Heard: "${plan.transcript}"`}
              </Text>
              {onReviseByText && (
                <TouchableOpacity
                  onPress={() => setEditingTranscript(true)}
                  hitSlop={8}
                  style={styles.iconBtn}
                >
                  <Ionicons name="create-outline" size={14} color={palette.lavender} />
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      )}

      {/* Spongy Summary */}
      {Boolean(message.text) && (
        <Text style={[styles.reply, { color: palette.ink, textAlign }]}>
          {message.text}
        </Text>
      )}

      {/* Proposed Actions */}
      <View style={styles.list}>
        {draftActions.map((act) => {
          const isEditing = editingActionId === act.id;
          return (
            <View
              key={act.id}
              style={[
                styles.actionRow,
                { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
                rowDir,
              ]}
            >
              <View style={[styles.kindIconBox, { backgroundColor: palette.surface }]}>
                <Ionicons
                  name={iconForKind(act.kind) as any}
                  size={14}
                  color={palette.lime}
                />
              </View>
              <View style={styles.actionBody}>
                {isEditing ? (
                  <View style={[styles.inlineEditRow, rowDir]}>
                    <TextInput
                      value={editingTitle}
                      onChangeText={setEditingTitle}
                      autoFocus
                      onSubmitEditing={() => handleSaveActionTitle(act.id)}
                      style={[
                        styles.inlineInput,
                        { color: palette.ink, borderColor: palette.lavender, textAlign },
                      ]}
                    />
                    <TouchableOpacity
                      onPress={() => handleSaveActionTitle(act.id)}
                      style={[styles.inlineSaveBtn, { backgroundColor: palette.lime }]}
                    >
                      <Ionicons name="checkmark" size={13} color={palette.onLime} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <Text style={[styles.actionTitle, { color: palette.ink, textAlign }]}>
                    {act.title}
                  </Text>
                )}
                {Boolean(act.detail) && (
                  <Text
                    style={[styles.actionDetail, { color: palette.inkMuted, textAlign }]}
                    numberOfLines={2}
                  >
                    {act.detail}
                  </Text>
                )}
                {Boolean(act.warning) && (
                  <Text style={[styles.warningText, { color: palette.cream, textAlign }]}>
                    {`⚠ ${act.warning}`}
                  </Text>
                )}
              </View>
              {!isEditing && (
                <View style={[styles.rowBtns, rowDir]}>
                  <TouchableOpacity
                    onPress={() => {
                      setEditingActionId(act.id);
                      setEditingTitle(act.title);
                    }}
                    hitSlop={6}
                    style={styles.iconBtn}
                  >
                    <Ionicons name="pencil-outline" size={13} color={palette.inkMuted} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleRemoveAction(act.id)}
                    hitSlop={6}
                    style={styles.iconBtn}
                  >
                    <Ionicons name="close" size={14} color={palette.inkMuted} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        })}
      </View>

      {/* Bottom Confirm / Edit by Voice / Cancel Bar */}
      <View style={[styles.footerRow, rowDir]}>
        <TouchableOpacity
          activeOpacity={0.85}
          disabled={isConfirming || draftActions.length === 0}
          onPress={handleConfirmPress}
          style={[
            styles.confirmBtn,
            {
              backgroundColor: palette.lime,
              opacity: isConfirming || draftActions.length === 0 ? 0.5 : 1,
            },
            rowDir,
          ]}
        >
          {isConfirming ? (
            <ActivityIndicator size="small" color={palette.onLime} />
          ) : (
            <Ionicons name="checkmark" size={14} color={palette.onLime} />
          )}
          <Text style={[styles.confirmText, { color: palette.onLime }]}>
            {isArabic ? 'تأكيد وتنفيذ' : 'Confirm & Apply'}
          </Text>
        </TouchableOpacity>

        {onReviseByVoice && (
          <TouchableOpacity
            activeOpacity={0.85}
            disabled={isConfirming}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              onReviseByVoice(message._id);
            }}
            style={[
              styles.voiceEditBtn,
              { backgroundColor: palette.lavender },
              rowDir,
            ]}
          >
            <Ionicons name="mic" size={13} color={palette.onLavender} />
            <Text style={[styles.voiceEditText, { color: palette.onLavender }]}>
              {isArabic ? 'تعديل بالصوت' : 'Edit by Voice'}
            </Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          activeOpacity={0.8}
          disabled={isConfirming}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            onCancel(message._id);
          }}
          style={[
            styles.cancelBtn,
            { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
          ]}
        >
          <Text style={[styles.cancelText, { color: palette.inkMuted }]}>
            {isArabic ? 'إلغاء' : 'Cancel'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 12,
    gap: 9,
  },
  collapsedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  collapsedText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  kicker: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  hintTag: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '600',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  transcriptBox: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  transcriptRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  transcriptText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
  },
  transcriptInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    fontSize: 12,
    minHeight: 48,
  },
  transcriptEditActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  smallBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  smallBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  reply: {
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 18,
  },
  list: {
    gap: 6,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  kindIconBox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  actionBody: {
    flex: 1,
    gap: 2,
  },
  actionTitle: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  actionDetail: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    lineHeight: 14,
  },
  warningText: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 2,
  },
  inlineEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inlineInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
  },
  inlineSaveBtn: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    padding: 3,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
    paddingTop: 2,
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  confirmText: {
    fontSize: 11.5,
    fontWeight: '800',
  },
  voiceEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  voiceEditText: {
    fontSize: 11,
    fontWeight: '800',
  },
  cancelBtn: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  cancelText: {
    fontSize: 11,
    fontWeight: '700',
  },
});
