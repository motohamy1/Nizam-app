import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { getServerNow } from '@/utils/offlineStorage';
import {
  resolveReceiptItemLiveState,
  type ReceiptBadgeTone,
} from '@/utils/receiptLiveState';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';

interface SpongyReceiptCardProps {
  message: any | null;
  userTranscript?: string;
  hideTranscript?: boolean;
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
  onActivateReceiptTarget?: (item: any) => void;
  onCompleteReceiptTarget?: (item: any, todo?: any) => void;
  todoStatusById?: Record<string, string>;
  todosById?: Record<string, any>;
  hasTodosLoaded?: boolean;
}

export const SpongyReceiptCard: React.FC<SpongyReceiptCardProps> = ({
  message,
  userTranscript,
  hideTranscript = false,
  isArabic,
  onDismiss,
  onUndoItem,
  onConfirmLink,
  onResolveOverlap,
  onActivateReceiptTarget,
  onCompleteReceiptTarget,
  todoStatusById,
  todosById,
  hasTodosLoaded = false,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const receiptItems: any[] = message?.receiptItems || [];

  const needsLiveTick = receiptItems.some((item) => {
    if (item?.undone || item?.kind !== 'todo_created' || !item?.targetId) return false;
    const status =
      todosById?.[String(item.targetId)]?.status ??
      todoStatusById?.[String(item.targetId)];
    return status !== 'done' && status !== 'in_progress';
  });

  const [nowMs, setNowMs] = useState(() => getServerNow());

  useEffect(() => {
    setNowMs(getServerNow());
    if (!needsLiveTick) return;
    const id = setInterval(() => setNowMs(getServerNow()), 30_000);
    return () => clearInterval(id);
  }, [needsLiveTick]);

  if (!message) return null;

  const suggestedLinks: any[] = (message.suggestedLinks || []).filter(
    (s: any) => !s.resolved
  );
  const overlap = message.overlapChoice;
  const heardText = (userTranscript || message.transcript || '').trim();

  const getBadgeStyle = (tone: ReceiptBadgeTone) => {
    if (tone === 'live') {
      return {
        bg: palette.surface,
        border: palette.lime,
        fg: palette.lime,
      };
    }
    if (tone === 'done') {
      return {
        bg: palette.surface,
        border: palette.mint,
        fg: palette.mint,
      };
    }
    if (tone === 'ended') {
      return {
        bg: palette.surface,
        border: palette.cream,
        fg: palette.cream,
      };
    }
    return {
      bg: palette.surface,
      border: palette.border,
      fg: palette.inkMuted,
    };
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
        },
        isArabic
          ? {
              borderRightWidth: 3,
              borderRightColor: palette.lavender,
              paddingRight: 16,
              paddingLeft: 12,
            }
          : {
              borderLeftWidth: 3,
              borderLeftColor: palette.lavender,
              paddingLeft: 16,
              paddingRight: 12,
            },
      ]}
    >
      {/* Top Meta + Dismiss */}
      <View style={[styles.metaRow, isArabic && styles.rowRtl]}>
        <View style={[styles.kickerRow, isArabic && styles.rowRtl]}>
          <Ionicons name="sparkles" size={12} color={palette.lavender} />
          <Text style={[styles.kicker, { color: palette.lavender }]}>
            {isArabic ? 'إيصال سبونجي' : 'SPONGY RECEIPT'}
          </Text>
        </View>
        {onDismiss && (
          <TouchableOpacity
            onPress={onDismiss}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={isArabic ? 'إخفاء' : 'Dismiss'}
          >
            <Ionicons name="close" size={15} color={palette.inkMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Verbatim User Transcript */}
      {!hideTranscript && heardText.length > 0 && (
        <View
          style={[
            styles.heardBox,
            { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
          ]}
        >
          <Text
            style={[
              styles.heardText,
              {
                color: palette.inkMuted,
                textAlign: isArabic ? 'right' : 'left',
              },
            ]}
            numberOfLines={3}
          >
            {isArabic ? `أنت: "${heardText}"` : `You: "${heardText}"`}
          </Text>
        </View>
      )}

      {/* Spongy Reply */}
      <Text
        style={[
          styles.reply,
          { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
        ]}
      >
        {message.text}
      </Text>

      {/* Undoable Receipt Items */}
      {receiptItems.length > 0 && (
        <View style={styles.items}>
          {receiptItems.map((item) => {
            const targetIdStr = item?.targetId ? String(item.targetId) : '';
            const liveTodo = targetIdStr ? todosById?.[targetIdStr] : undefined;
            const fallbackStatus = targetIdStr ? todoStatusById?.[targetIdStr] : undefined;
            const resolved = resolveReceiptItemLiveState({
              item,
              todo: liveTodo,
              fallbackStatus,
              hasTodosLoaded,
              nowMs,
              isArabic,
              canActivate: Boolean(onActivateReceiptTarget),
              canComplete: Boolean(onCompleteReceiptTarget),
            });
            const badgeStyle = resolved.badge ? getBadgeStyle(resolved.badge.tone) : null;

            return (
              <View
                key={item.id}
                style={[
                  styles.itemRow,
                  { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
                  isArabic && styles.rowRtl,
                ]}
              >
                <Text
                  style={[
                    styles.itemSummary,
                    {
                      color:
                        resolved.phase === 'undone' || resolved.phase === 'deleted'
                          ? palette.inkMuted
                          : palette.ink,
                      textDecorationLine:
                        resolved.phase === 'undone' ? 'line-through' : 'none',
                      textAlign: isArabic ? 'right' : 'left',
                    },
                  ]}
                >
                  {resolved.displaySummary}
                </Text>
                <View style={[styles.itemActions, isArabic && styles.rowRtl]}>
                  {resolved.badge && badgeStyle && (
                    <View
                      style={[
                        styles.startChip,
                        {
                          backgroundColor: badgeStyle.bg,
                          borderWidth: 1,
                          borderColor: badgeStyle.border,
                        },
                        isArabic && styles.rowRtl,
                      ]}
                    >
                      <Ionicons
                        name={resolved.badge.icon}
                        size={10}
                        color={badgeStyle.fg}
                      />
                      <Text style={[styles.startLabel, { color: badgeStyle.fg }]}>
                        {resolved.badge.label}
                      </Text>
                    </View>
                  )}
                  {resolved.action && (
                    <TouchableOpacity
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                        if (resolved.action?.kind === 'complete') {
                          onCompleteReceiptTarget?.(item, liveTodo);
                        } else {
                          onActivateReceiptTarget?.(item);
                        }
                      }}
                      style={[
                        styles.startChip,
                        {
                          backgroundColor:
                            resolved.action.kind === 'complete'
                              ? palette.mint
                              : palette.lime,
                        },
                        isArabic && styles.rowRtl,
                      ]}
                    >
                      <Ionicons
                        name={resolved.action.icon}
                        size={10}
                        color={
                          resolved.action.kind === 'complete'
                            ? palette.onMint
                            : palette.onLime
                        }
                      />
                      <Text
                        style={[
                          styles.startLabel,
                          {
                            color:
                              resolved.action.kind === 'complete'
                                ? palette.onMint
                                : palette.onLime,
                          },
                        ]}
                      >
                        {resolved.action.label}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {resolved.showUndo && (
                    <TouchableOpacity
                      onPress={() => {
                        Haptics.selectionAsync();
                        onUndoItem(message._id, item.id);
                      }}
                      style={[styles.undoBtn, { borderColor: palette.border }]}
                    >
                      <Text style={[styles.undoLabel, { color: palette.cream }]}>
                        {isArabic ? 'تراجع' : 'Undo'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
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
                  : `Link to "${sug.entityName}"?`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {/* Overlap Resolution Toggle */}
      {overlap && !overlap.resolvedMode && (
        <View style={[styles.overlapRow, isArabic && styles.rowRtl]}>
          <Text style={[styles.overlapLabel, { color: palette.inkMuted }]}>
            {isArabic ? 'تداخل زمني:' : 'Overlap:'}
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
              {isArabic ? 'قص التداخل' : 'Trim overlap'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.overlapBtn,
              { backgroundColor: palette.lime, borderColor: palette.lime },
            ]}
            onPress={() =>
              onResolveOverlap(message._id, overlap.newLogId, overlap.existingLogId, 'keep_both')
            }
          >
            <Text style={[styles.overlapBtnText, { color: palette.onLime }]}>
              {isArabic ? 'إبقاء الاثنين' : 'Keep both'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 11,
    gap: 8,
    overflow: 'hidden',
  },
  metaRow: {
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
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.65,
    textTransform: 'uppercase',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  heardBox: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  heardText: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    lineHeight: 15,
  },
  reply: {
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 18,
  },
  items: {
    gap: 6,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  itemSummary: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  startChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  startLabel: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '800',
  },
  undoBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
  },
  undoLabel: {
    fontFamily: MONO_FONT,
    fontSize: 10,
    fontWeight: '700',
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
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  linkText: {
    fontSize: 11,
    fontWeight: '700',
  },
  overlapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  overlapLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  overlapBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  overlapBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
});
