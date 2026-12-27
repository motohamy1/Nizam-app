import React, { useMemo, useState } from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type {
  SpongyCatchUpItem,
  SpongyCatchUpSummary,
} from '@/hooks/useSpongyOrchestrator';
import { MONO_FONT, format24hTime, getSpongyPalette } from './spongyTheme';
import { LiquidDrag, type LiquidDragItem } from './LiquidDrag';

interface CatchUpRailProps {
  summary: SpongyCatchUpSummary | undefined;
  isArabic: boolean;
  /** Compact collapsible banner variant for Normal Home & Planner (never overlaps). */
  collapsible?: boolean;
  onLogDone: (item: SpongyCatchUpItem, durationMinutes: number) => Promise<void> | void;
  onMoveLater: (item: SpongyCatchUpItem) => Promise<void> | void;
  onMoveTomorrow: (item: SpongyCatchUpItem) => Promise<void> | void;
  onStillWorking?: (todoId: string) => Promise<void> | void;
  onConfirmAutoDone?: (item: SpongyCatchUpItem) => Promise<void> | void;
  onVoiceCatchUp?: () => void;
}

const LOG_PRESETS = [15, 30, 60, 90, 120];

export const CatchUpRail: React.FC<CatchUpRailProps> = ({
  summary,
  isArabic,
  collapsible = false,
  onLogDone,
  onMoveLater,
  onMoveTomorrow,
  onStillWorking,
  onConfirmAutoDone,
  onVoiceCatchUp,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const [expanded, setExpanded] = useState(!collapsible);
  const [loggingItem, setLoggingItem] = useState<SpongyCatchUpItem | null>(null);
  const [activeCardIdx, setActiveCardIdx] = useState(0);

  const allItems = useMemo<SpongyCatchUpItem[]>(() => {
    if (!summary) return [];
    return [
      ...summary.runawayTimers,
      ...summary.autoCompleted,
      ...summary.overdueToday,
      ...summary.yesterdayUnfinished,
    ];
  }, [summary]);

  const liquidItems = useMemo<Array<LiquidDragItem & { item: SpongyCatchUpItem }>>(
    () =>
      allItems.map((item) => ({
        id: `${item.kind}_${item._id}`,
        title: item.text,
        item,
      })),
    [allItems]
  );

  if (!summary || summary.totalCount === 0 || allItems.length === 0) return null;

  const getTag = (item: SpongyCatchUpItem) => {
    if (item.kind === 'runaway_timer') {
      return {
        label: isArabic ? 'مؤقت شغال' : 'RUNAWAY',
        color: palette.rose,
      };
    }
    if (item.kind === 'auto_completed') {
      return {
        label: isArabic ? 'انتهى تلقائياً' : 'AUTO-DONE',
        color: palette.cream,
      };
    }
    if (item.kind === 'yesterday_unfinished') {
      return {
        label: isArabic ? 'من أمس' : 'YESTERDAY',
        color: palette.lavender,
      };
    }
    const clock = item.dueDate ? format24hTime(item.dueDate) : '';
    return {
      label: clock ? (isArabic ? `فاتت ${clock}` : `PASSED ${clock}`) : isArabic ? 'فات وقتها' : 'PASSED',
      color: palette.cream,
    };
  };

  if (collapsible && !expanded) {
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => {
          Haptics.selectionAsync();
          setExpanded(true);
        }}
        style={[
          styles.collapsedBanner,
          {
            backgroundColor: palette.surface,
            borderColor: palette.border,
          },
          isArabic && styles.rowRtl,
        ]}
      >
        <View style={[styles.collapsedLeft, isArabic && styles.rowRtl]}>
          <View style={[styles.countDot, { backgroundColor: palette.cream }]}>
            <Text style={[styles.countDotText, { color: palette.onCream }]}>
              {summary.totalCount}
            </Text>
          </View>
          <Text style={[styles.collapsedTitle, { color: palette.ink }]} numberOfLines={1}>
            {isArabic
              ? `مهام للاستدراك والتعديل السريع`
              : `Catch-Up · ${summary.totalCount} item${summary.totalCount > 1 ? 's' : ''} ready to update`}
          </Text>
        </View>
        <Ionicons name="chevron-down" size={16} color={palette.inkMuted} />
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.wrapper}>
      <View style={[styles.headerRow, isArabic && styles.rowRtl]}>
        <View style={[styles.titleRow, isArabic && styles.rowRtl]}>
          <Ionicons name="refresh-circle-outline" size={15} color={palette.cream} />
          <Text style={[styles.headerTitle, { color: palette.ink }]}>
            {isArabic
              ? `استدراك مرن (${allItems.length})`
              : `FLEXIBLE CATCH-UP (${allItems.length})`}
          </Text>
        </View>

        <View style={[styles.headerActions, isArabic && styles.rowRtl]}>
          {onVoiceCatchUp && (
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onVoiceCatchUp();
              }}
              style={[
                styles.voiceBtn,
                { backgroundColor: palette.surfaceHigh, borderColor: palette.lavender },
                isArabic && styles.rowRtl,
              ]}
            >
              <Ionicons name="mic-outline" size={12} color={palette.lavender} />
              <Text style={[styles.voiceBtnText, { color: palette.lavender }]}>
                {isArabic ? 'بالصوت' : 'Voice'}
              </Text>
            </TouchableOpacity>
          )}
          {collapsible && (
            <TouchableOpacity
              onPress={() => setExpanded(false)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="chevron-up" size={16} color={palette.inkMuted} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {(() => {
        const renderCatchUpCard = (item: SpongyCatchUpItem, fill: boolean) => {
          const tag = getTag(item);
          return (
            <View
              key={`${item.kind}_${item._id}`}
              style={[
                styles.card,
                fill && styles.cardFill,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  borderTopColor: tag.color,
                },
              ]}
            >
              <View style={[styles.cardTopRow, isArabic && styles.rowRtl]}>
                <Text style={[styles.cardTag, { color: tag.color }]}>
                  {tag.label}
                </Text>
                {allItems.length > 1 && (
                  <Text style={[styles.cardCounter, { color: palette.inkMuted }]}>
                    {`${Math.min(activeCardIdx + 1, allItems.length)}/${allItems.length}`}
                  </Text>
                )}
              </View>
              <Text
                style={[
                  styles.cardTitle,
                  { color: palette.ink, textAlign: isArabic ? 'right' : 'left' },
                ]}
                numberOfLines={2}
              >
                {item.text}
              </Text>

              <View style={[styles.actionsRow, isArabic && styles.rowRtl]}>
                {item.kind === 'auto_completed' ? (
                  <>
                    {onConfirmAutoDone && (
                      <TouchableOpacity
                        activeOpacity={0.82}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onConfirmAutoDone(item);
                        }}
                        style={[styles.primaryChip, { backgroundColor: palette.lime }]}
                      >
                        <Text style={[styles.primaryChipText, { color: palette.onLime }]}>
                          {isArabic ? 'تم' : 'Done'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {onStillWorking && (
                      <TouchableOpacity
                        activeOpacity={0.82}
                        onPress={() => {
                          Haptics.selectionAsync();
                          onStillWorking(item._id);
                        }}
                        style={[
                          styles.secondaryChip,
                          { backgroundColor: palette.surfaceHigh, borderColor: palette.lime },
                        ]}
                      >
                        <Text style={[styles.secondaryChipText, { color: palette.lime }]}>
                          {isArabic ? 'لسه شغال' : '+ Still Working'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </>
                ) : (
                  <TouchableOpacity
                    activeOpacity={0.82}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setLoggingItem(item);
                    }}
                    style={[styles.primaryChip, { backgroundColor: palette.lime }]}
                  >
                    <Text style={[styles.primaryChipText, { color: palette.onLime }]}>
                      {isArabic ? 'سجّلها' : 'Log it'}
                    </Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={() => {
                    Haptics.selectionAsync();
                    onMoveLater(item);
                  }}
                  style={[
                    styles.secondaryChip,
                    { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.secondaryChipText, { color: palette.ink }]}>
                    {isArabic ? 'لاحقاً' : 'Later'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={() => {
                    Haptics.selectionAsync();
                    onMoveTomorrow(item);
                  }}
                  style={[
                    styles.secondaryChip,
                    { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.secondaryChipText, { color: palette.inkMuted }]}>
                    {isArabic ? 'غداً' : 'Tomorrow'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        };

        if (liquidItems.length === 1) {
          return renderCatchUpCard(liquidItems[0].item, false);
        }

        return (
          <LiquidDrag
            items={liquidItems}
            variant="prism"
            rtl={isArabic}
            loop
            height={126}
            onIndexChange={setActiveCardIdx}
            dotColor={isDarkMode ? 'rgba(255,255,255,0.22)' : 'rgba(30,27,53,0.18)'}
            dotActiveColor={palette.cream}
            edgeColorA={palette.mint}
            edgeColorB={palette.rose}
            lockPageId="catch-up-rail-prism"
            renderSlide={(entry) => renderCatchUpCard(entry.item, true)}
            accessibilityLabel={isArabic ? 'بطاقات الاستدراك' : 'Catch-up cards'}
          />
        );
      })()}

      {/* Lightweight Duration Picker Modal for 1-Tap Retroactive Logging */}
      <Modal
        visible={Boolean(loggingItem)}
        transparent
        animationType="fade"
        onRequestClose={() => setLoggingItem(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={[styles.headerRow, isArabic && styles.rowRtl]}>
              <Text style={[styles.modalTitle, { color: palette.ink }]}>
                {isArabic ? 'كم استغرقت؟' : 'How long did it take?'}
              </Text>
              <TouchableOpacity onPress={() => setLoggingItem(null)}>
                <Ionicons name="close" size={20} color={palette.inkMuted} />
              </TouchableOpacity>
            </View>
            <Text
              style={[
                styles.modalSub,
                { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' },
              ]}
              numberOfLines={2}
            >
              {loggingItem?.text}
            </Text>
            <View style={[styles.presetsGrid, isArabic && styles.rowRtl]}>
              {LOG_PRESETS.map((m) => (
                <TouchableOpacity
                  key={m}
                  activeOpacity={0.82}
                  onPress={async () => {
                    if (!loggingItem) return;
                    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    const target = loggingItem;
                    setLoggingItem(null);
                    await onLogDone(target, m);
                  }}
                  style={[
                    styles.presetBtn,
                    { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.presetText, { color: palette.ink }]}>
                    {m >= 60 ? `${m / 60}${isArabic ? ' س' : 'h'}` : `${m}${isArabic ? ' د' : 'm'}`}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[styles.modalHint, { color: palette.inkMuted }]}>
              {isArabic
                ? 'سيُضاف للخط الزمني وتُعلّم المهمة كمكتملة فوراً.'
                : 'Logs directly to your unified Timeline and marks the task done.'}
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    gap: 7,
  },
  collapsedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
  },
  collapsedLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  countDot: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  countDotText: {
    fontSize: 11,
    fontWeight: '800',
  },
  collapsedTitle: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  headerTitle: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  voiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  voiceBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  rail: {
    gap: 9,
    paddingVertical: 2,
  },
  card: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    borderTopWidth: 2.5,
    paddingHorizontal: 11,
    paddingVertical: 10,
    gap: 7,
    justifyContent: 'space-between',
  },
  cardFill: {
    flex: 1,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  cardCounter: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
  },
  cardTag: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
    minHeight: 34,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
  },
  primaryChip: {
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  primaryChipText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  secondaryChip: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  secondaryChipText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(14,15,20,0.72)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  modalSub: {
    fontSize: 13,
    fontWeight: '600',
  },
  presetsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetBtn: {
    flexBasis: '18%',
    flexGrow: 1,
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 10,
    alignItems: 'center',
  },
  presetText: {
    fontSize: 13,
    fontWeight: '800',
  },
  modalHint: {
    fontSize: 11,
    textAlign: 'center',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
});
