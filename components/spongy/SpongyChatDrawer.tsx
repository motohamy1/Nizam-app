import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { useKeyboard } from '@/hooks/useKeyboard';
import { KeyboardBottomInset, KeyboardModalSheet } from '@/components/keyboard';
import { SpongyReceiptCard } from './SpongyReceiptCard';
import { SpongyPlanPreviewCard } from './SpongyPlanPreviewCard';
import { CatchUpRail } from './CatchUpRail';
import type { SpongyCatchUpItem, SpongyCatchUpSummary } from '@/hooks/useSpongyOrchestrator';
import { MONO_FONT, formatClockTime, getSpongyPalette } from './spongyTheme';

interface SpongyChatDrawerProps {
  visible: boolean;
  onClose: () => void;
  messages: any[];
  queuedItems: any[];
  isProcessing: boolean;
  isArabic: boolean;
  onSendText: (text: string) => void;
  onUpdateTranscript: (messageId: string, transcript: string) => void;
  onUndoItem: (messageId: string, receiptItemId: string) => void;
  onConfirmLink: (suggestion: any, messageId: string) => void;
  onResolveOverlap: (
    messageId: string,
    newLogId: string,
    existingLogId: string,
    mode: 'trim' | 'keep_both'
  ) => void;
  onActivateReceiptTarget?: (item: any) => void;
  onCompleteReceiptTarget?: (item: any, todo?: any) => void;
  todoStatusById?: Record<string, string>;
  todosById?: Record<string, any>;
  hasTodosLoaded?: boolean;
  onConfirmPlan?: (
    messageId: string,
    actions: Array<{ id: string; tool: string; argsJson: string; title?: string }>
  ) => Promise<void> | void;
  onCancelPlan?: (messageId: string) => Promise<void> | void;
  onRevisePlanByVoice?: (messageId: string) => void;
  onRevisePlanByText?: (messageId: string, editedTranscript: string) => void;
  catchUpSummary?: SpongyCatchUpSummary;
  onCatchUpLogDone?: (item: SpongyCatchUpItem, durationMinutes: number) => Promise<void> | void;
  onCatchUpMoveLater?: (item: SpongyCatchUpItem) => Promise<void> | void;
  onCatchUpMoveTomorrow?: (item: SpongyCatchUpItem) => Promise<void> | void;
  onCatchUpStillWorking?: (todoId: string) => Promise<void> | void;
  onCatchUpConfirmDone?: (item: SpongyCatchUpItem) => Promise<void> | void;
  onStartVoice?: () => void;
}

export const SpongyChatDrawer: React.FC<SpongyChatDrawerProps> = ({
  visible,
  onClose,
  messages,
  queuedItems,
  isProcessing,
  isArabic,
  onSendText,
  onUpdateTranscript,
  onUndoItem,
  onConfirmLink,
  onResolveOverlap,
  onActivateReceiptTarget,
  onCompleteReceiptTarget,
  todoStatusById,
  todosById,
  hasTodosLoaded,
  onConfirmPlan,
  onCancelPlan,
  onRevisePlanByVoice,
  onRevisePlanByText,
  catchUpSummary,
  onCatchUpLogDone,
  onCatchUpMoveLater,
  onCatchUpMoveTomorrow,
  onCatchUpStillWorking,
  onCatchUpConfirmDone,
  onStartVoice,
}) => {
  const { isDarkMode } = useTheme();
  const { isKeyboardVisible } = useKeyboard();
  const palette = getSpongyPalette(isDarkMode);
  const [draft, setDraft] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editTranscript, setEditTranscript] = useState('');
  const scrollRef = useRef<any>(null);

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 100);
    return () => clearTimeout(t);
  }, [visible, messages.length, isProcessing, isKeyboardVisible]);

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setDraft('');
    onSendText(trimmed);
  };

  return (
    <KeyboardModalSheet
      variant="sheet"
      visible={visible}
      onClose={onClose}
      backdropColor="rgba(14,15,20,0.68)"
      closedTopRatio={0.14}
    >
      <View
        style={[
          styles.sheet,
          { backgroundColor: palette.ground, borderColor: palette.border },
        ]}
      >
          <View
            style={[
              styles.header,
              { backgroundColor: palette.surface, borderBottomColor: palette.border },
              isArabic && styles.rowRtl,
            ]}
          >
            <View style={[styles.titleGroup, isArabic && styles.rowRtl]}>
              <Ionicons name="sparkles" size={16} color={palette.lavender} />
              <Text style={[styles.title, { color: palette.ink }]}>
                {isArabic ? 'محادثة سبونجي' : 'Spongy Chat'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[
                styles.closeBtn,
                { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
              ]}
            >
              <Ionicons name="close" size={18} color={palette.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
          >
            {catchUpSummary &&
              catchUpSummary.totalCount > 0 &&
              onCatchUpLogDone &&
              onCatchUpMoveLater &&
              onCatchUpMoveTomorrow && (
                <View
                  style={[
                    styles.pendingSection,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.cream + '55',
                    },
                  ]}
                >
                  <CatchUpRail
                    summary={catchUpSummary}
                    isArabic={isArabic}
                    collapsible={false}
                    onLogDone={onCatchUpLogDone}
                    onMoveLater={onCatchUpMoveLater}
                    onMoveTomorrow={onCatchUpMoveTomorrow}
                    onStillWorking={onCatchUpStillWorking}
                    onConfirmAutoDone={onCatchUpConfirmDone}
                    onVoiceCatchUp={
                      onStartVoice
                        ? () => {
                            onClose();
                            setTimeout(() => onStartVoice(), 180);
                          }
                        : undefined
                    }
                  />
                </View>
              )}

            {queuedItems.length > 0 && (
              <View
                style={[
                  styles.offlineBanner,
                  { backgroundColor: palette.surfaceHigh, borderColor: palette.cream },
                  isArabic && styles.rowRtl,
                ]}
              >
                <Ionicons name="cloud-offline-outline" size={16} color={palette.cream} />
                <Text style={[styles.offlineText, { color: palette.ink }]}>
                  {isArabic
                    ? `${queuedItems.length} رسائل محفوظة أوفلاين — ستُعالج فور الاتصال.`
                    : `${queuedItems.length} saved offline — Spongy will organize once connected.`}
                </Text>
              </View>
            )}

            {messages.length === 0 ? (
              <Text style={[styles.empty, { color: palette.inkMuted }]}>
                {isArabic
                  ? 'دردش مع سبونجي، سجّل ما حدث في يومك، أو اسأل "عندي 35 دقيقة، أعمل إيه؟"'
                  : 'Chat with Spongy, log what happened, carve a break out of a block, or ask "I have 35 mins — what should I do?"'}
              </Text>
            ) : (
              messages.map((msg) => {
                if (msg.role === 'spongy') {
                  if (
                    msg.pendingPlan &&
                    msg.pendingPlan.status !== 'confirmed' &&
                    onConfirmPlan &&
                    onCancelPlan
                  ) {
                    return (
                      <SpongyPlanPreviewCard
                        key={msg._id}
                        message={msg}
                        isArabic={isArabic}
                        onConfirm={onConfirmPlan}
                        onCancel={onCancelPlan}
                        onReviseByVoice={onRevisePlanByVoice}
                        onReviseByText={onRevisePlanByText}
                      />
                    );
                  }

                  const hasReceipt =
                    (msg.receiptItems || []).length > 0 ||
                    (msg.suggestedLinks || []).some((s: any) => !s.resolved) ||
                    Boolean(msg.overlapChoice);

                  if (hasReceipt) {
                    return (
                      <SpongyReceiptCard
                        key={msg._id}
                        message={msg}
                        hideTranscript
                        isArabic={isArabic}
                        onUndoItem={onUndoItem}
                        onConfirmLink={onConfirmLink}
                        onResolveOverlap={onResolveOverlap}
                        onActivateReceiptTarget={onActivateReceiptTarget}
                        onCompleteReceiptTarget={onCompleteReceiptTarget}
                        todoStatusById={todoStatusById}
                        todosById={todosById}
                        hasTodosLoaded={hasTodosLoaded}
                      />
                    );
                  }

                  return (
                    <View
                      key={msg._id}
                      style={[
                        styles.spongyBubble,
                        {
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                          alignSelf: isArabic ? 'flex-end' : 'flex-start',
                        },
                        isArabic
                          ? { borderRightWidth: 3, borderRightColor: palette.lavender }
                          : { borderLeftWidth: 3, borderLeftColor: palette.lavender },
                      ]}
                    >
                      <View style={[styles.spongyTag, isArabic && styles.rowRtl]}>
                        <Ionicons name="sparkles" size={11} color={palette.lavender} />
                        <Text style={[styles.spongyTagText, { color: palette.lavender }]}>
                          {isArabic ? 'سبونجي' : 'SPONGY'}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.spongyText,
                          { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
                        ]}
                      >
                        {msg.text}
                      </Text>
                      <Text
                        style={[
                          styles.meta,
                          { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
                        ]}
                      >
                        {formatClockTime(msg.recordedAt, isArabic)}
                      </Text>
                    </View>
                  );
                }

                const isEditing = editingMsgId === msg._id;
                return (
                  <View
                    key={msg._id}
                    style={[
                      styles.userBubble,
                      {
                        backgroundColor: palette.surfaceHigh,
                        borderColor: palette.border,
                        alignSelf: isArabic ? 'flex-start' : 'flex-end',
                      },
                    ]}
                  >
                    {isEditing ? (
                      <View style={{ gap: 8 }}>
                        <TextInput
                          value={editTranscript}
                          onChangeText={setEditTranscript}
                          multiline
                          style={[
                            styles.editInput,
                            { color: palette.ink, borderColor: palette.border },
                          ]}
                        />
                        <TouchableOpacity
                          onPress={() => {
                            onUpdateTranscript(msg._id, editTranscript.trim() || msg.text);
                            setEditingMsgId(null);
                          }}
                          style={[styles.saveChip, { backgroundColor: palette.lavender }]}
                        >
                          <Text style={[styles.saveChipText, { color: palette.onLavender }]}>
                            {isArabic ? 'حفظ' : 'Save'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                          setEditingMsgId(msg._id);
                          setEditTranscript(msg.transcript || msg.text);
                        }}
                      >
                        <Text style={[styles.userText, { color: palette.ink }]}>
                          {msg.transcript || msg.text}
                        </Text>
                        <Text style={[styles.meta, { color: palette.inkMuted }]}>
                          {formatClockTime(msg.recordedAt, isArabic)} ·{' '}
                          {isArabic ? 'اضغط للتعديل' : 'tap to edit'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })
            )}

            {isProcessing && (
              <View
                style={[
                  styles.thinkingBubble,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                    alignSelf: isArabic ? 'flex-end' : 'flex-start',
                  },
                  isArabic && styles.rowRtl,
                ]}
              >
                <ActivityIndicator size="small" color={palette.lavender} />
                <Text style={[styles.thinkingText, { color: palette.inkMuted }]}>
                  {isArabic ? 'سبونجي يفكر…' : 'Spongy is thinking…'}
                </Text>
              </View>
            )}
          </ScrollView>

          <KeyboardBottomInset
            closedPadding={14}
            openedPadding={10}
            style={[
              styles.inputBar,
              { borderTopColor: palette.border, backgroundColor: palette.surface },
              isArabic && styles.rowRtl,
            ]}
          >
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={
                isArabic ? 'اكتب بالعربية أو الإنجليزية...' : 'Type in English or Arabic...'
              }
              placeholderTextColor={palette.inkMuted}
              multiline
              textAlignVertical="center"
              style={[
                styles.input,
                {
                  color: palette.ink,
                  backgroundColor: palette.surfaceHigh,
                  borderColor: palette.border,
                  textAlign: isArabic ? 'right' : 'left',
                },
              ]}
            />
            <TouchableOpacity
              disabled={isProcessing || !draft.trim()}
              onPress={handleSend}
              style={[
                styles.sendBtn,
                {
                  backgroundColor: palette.lavender,
                  opacity: isProcessing || !draft.trim() ? 0.5 : 1,
                },
              ]}
            >
              <Ionicons name="send" size={17} color={palette.onLavender} />
            </TouchableOpacity>
          </KeyboardBottomInset>
      </View>
    </KeyboardModalSheet>
  );
};

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    width: '100%',
    maxHeight: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    gap: 10,
  },
  pendingSection: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    marginBottom: 4,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  offlineText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  empty: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    paddingVertical: 32,
  },
  spongyBubble: {
    maxWidth: '88%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 4,
  },
  spongyTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  spongyTagText: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  spongyText: {
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
  },
  userBubble: {
    maxWidth: '84%',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  userText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
  },
  meta: {
    fontSize: 9.5,
    marginTop: 2,
  },
  thinkingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  thinkingText: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    fontWeight: '600',
  },
  editInput: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    fontSize: 13,
    minWidth: 200,
  },
  saveChip: {
    alignSelf: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  saveChipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  input: {
    flex: 1,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    minHeight: 42,
    maxHeight: 120,
    fontSize: 14,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
