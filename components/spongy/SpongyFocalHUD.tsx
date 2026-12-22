import React from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import type { SpongyCatchUpItem, SpongyReceiptItem } from '@/hooks/useSpongyOrchestrator';
import type { CrewBotKey } from './FreeCrewDock';
import { MONO_FONT, actorColor, getSpongyPalette } from './spongyTheme';
import type { WheelGeometry } from './spongyWheelGeometry';
import type { WheelChronSlot } from './spongyWheelSlots';
import { LiquidSwipePanel } from './LiquidDrag';

interface SpongyFocalHUDProps {
  visible: boolean;
  onClose: () => void;
  geometry: WheelGeometry;
  slot: WheelChronSlot | null;
  activeBotFilter: CrewBotKey | null;
  isArabic: boolean;
  onClearBotFilter: () => void;
  onStartDay: () => void;
  onDayOff: () => void;
  onVoiceLog: () => void;
  onResolveGap: (choice: 'slept_in' | 'errands' | 'wasted') => void;
  onEditLog: (log: any) => void;
  onUndoReceipt: (messageId: string, receiptItem: SpongyReceiptItem) => void;
  onConfirmLink: (suggestion: any, messageId: string) => void;
  onStillWorking: (todoId: string) => void;
  onCatchUpLog30m: (item: SpongyCatchUpItem) => void;
  onCatchUpLater: (item: SpongyCatchUpItem) => void;
  onCatchUpTomorrow: (item: SpongyCatchUpItem) => void;
  onOpenChat: () => void;
}

export const SpongyFocalHUD: React.FC<SpongyFocalHUDProps> = ({
  visible,
  onClose,
  geometry,
  slot,
  activeBotFilter,
  isArabic,
  onClearBotFilter,
  onStartDay,
  onDayOff,
  onVoiceLog,
  onResolveGap,
  onEditLog,
  onUndoReceipt,
  onConfirmLink,
  onStillWorking,
  onCatchUpLog30m,
  onCatchUpLater,
  onCatchUpTomorrow,
  onOpenChat,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);

  if (!visible || !slot) return null;

  const badge =
    slot.actor === 'free'
      ? {
          bg: palette.surfaceHigh,
          fg: palette.inkMuted,
          label: isArabic ? 'متاح' : 'FREE',
        }
      : (() => {
          const info = actorColor(slot.actor, isDarkMode);
          return {
            bg: info.bg,
            fg: info.fg,
            label: isArabic ? info.labelAr : info.labelEn,
          };
        })();

  const undoableReceipt = slot.receiptItems?.find((r) => r.canUndo && !r.undone);
  const firstLink = slot.suggestedLinks?.[0];
  const firstCatchUp = slot.catchUpItems?.[0];

  const alignStyle = isArabic ? styles.alignEnd : styles.alignStart;
  const textAlign = isArabic ? 'right' : 'left';
  const rowDir = isArabic ? styles.rowRtl : undefined;

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel={isArabic ? 'إغلاق التفاصيل' : 'Close details'}
      />

      <Animated.View
        key={slot.id}
        entering={FadeIn.duration(160)}
        exiting={FadeOut.duration(120)}
        style={[
          styles.popoverCard,
          {
            top: geometry.focalHudBox.top,
            left: geometry.focalHudBox.left,
            width: geometry.focalHudBox.width,
            backgroundColor: palette.surface,
            borderColor: palette.border,
          },
          alignStyle,
        ]}
      >
        {activeBotFilter && (
          <TouchableOpacity
            activeOpacity={0.82}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              onClearBotFilter();
            }}
            style={[
              styles.filterPill,
              { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
              rowDir,
            ]}
          >
            <Ionicons name="close" size={10} color={palette.ink} />
            <Text style={[styles.filterPillText, { color: palette.ink }]}>
              {isArabic
                ? `تصفية: ${activeBotFilter}`
                : `Filter: ${activeBotFilter}`}
            </Text>
          </TouchableOpacity>
        )}

        <LiquidSwipePanel
          activeKey={slot.id}
          order={[slot.id, '__next']}
          variant="prism"
          rtl={isArabic}
          lockPageId="focal-hud-prism"
          style={styles.inner}
        >
          <View style={[styles.inner, alignStyle]}>
            {/* Header: Actor + Time Meta + Close Button */}
            <View style={[styles.headerRow, rowDir]}>
              <View style={[styles.metaRow, rowDir]}>
                <View style={[styles.actorBadge, { backgroundColor: badge.bg }]}>
                  <Text style={[styles.actorText, { color: badge.fg }]}>
                    {badge.label}
                  </Text>
                </View>
                <Text
                  style={[styles.rangeText, { color: palette.inkMuted }]}
                  numberOfLines={1}
                >
                  {slot.rangeLabel}
                </Text>
              </View>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={onClose}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={[
                  styles.closeBtn,
                  { backgroundColor: palette.surfaceHigh, borderColor: palette.border },
                ]}
              >
                <Ionicons name="close" size={13} color={palette.inkMuted} />
              </TouchableOpacity>
            </View>

            {/* Title */}
            <Text
              style={[styles.title, { color: palette.ink, textAlign }]}
              numberOfLines={2}
            >
              {slot.title}
            </Text>

            {/* Concise Subtitle */}
            <Text
              style={[styles.subtitle, { color: palette.inkMuted, textAlign }]}
              numberOfLines={2}
            >
              {slot.subtitle}
            </Text>

            {/* Contextual 1-Tap Action Pills */}
            <View style={[styles.actionsWrap, rowDir]}>
              {slot.kind === 'pre_start' && (
                <>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      onStartDay();
                      onClose();
                    }}
                    style={[styles.pill, { backgroundColor: palette.lavender }]}
                  >
                    <Text style={[styles.pillText, { color: palette.onLavender }]}>
                      {isArabic ? 'ابدأ اليوم' : 'Start Day'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      onDayOff();
                      onClose();
                    }}
                    style={[
                      styles.pill,
                      styles.pillGhost,
                      { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                    ]}
                  >
                    <Text style={[styles.pillText, { color: palette.ink }]}>
                      {isArabic ? 'يوم راحة' : 'Day Off'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {slot.kind === 'morning_gap' && (
                <>
                  {(
                    [
                      ['slept_in', isArabic ? 'نمت أكثر' : 'Slept in'],
                      ['errands', isArabic ? 'عمل خارجي' : 'Offline work'],
                      ['wasted', isArabic ? 'وقت ضائع' : 'Drift'],
                    ] as const
                  ).map(([choice, lbl]) => (
                    <TouchableOpacity
                      key={choice}
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        onResolveGap(choice);
                        onClose();
                      }}
                      style={[
                        styles.pill,
                        styles.pillGhost,
                        {
                          borderColor: choice === 'wasted' ? palette.roseBorder : palette.border,
                          backgroundColor: palette.surfaceHigh,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.pillText,
                          { color: choice === 'wasted' ? palette.rose : palette.ink },
                        ]}
                      >
                        {lbl}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </>
              )}

              {slot.kind === 'live' && slot.todo?.autoCompletedAt && (
                <TouchableOpacity
                  activeOpacity={0.84}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    onStillWorking(slot.todo._id);
                    onClose();
                  }}
                  style={[styles.pill, { backgroundColor: palette.cream }]}
                >
                  <Text style={[styles.pillText, { color: palette.onCream }]}>
                    {isArabic ? '+ لازلت أعمل' : '+ Still Working'}
                  </Text>
                </TouchableOpacity>
              )}

              {slot.kind === 'live' && !slot.todo?.autoCompletedAt && firstCatchUp && (
                <>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      onCatchUpLog30m(firstCatchUp);
                      onClose();
                    }}
                    style={[styles.pill, { backgroundColor: palette.lime }]}
                  >
                    <Text style={[styles.pillText, { color: palette.onLime }]}>
                      {isArabic ? 'سجّل 30د' : 'Log 30m'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      onCatchUpLater(firstCatchUp);
                      onClose();
                    }}
                    style={[
                      styles.pill,
                      styles.pillGhost,
                      { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                    ]}
                  >
                    <Text style={[styles.pillText, { color: palette.ink }]}>
                      {isArabic ? 'لاحقاً' : 'Later'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      onCatchUpTomorrow(firstCatchUp);
                      onClose();
                    }}
                    style={[
                      styles.pill,
                      styles.pillGhost,
                      { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                    ]}
                  >
                    <Text style={[styles.pillText, { color: palette.inkMuted }]}>
                      {isArabic ? 'غداً' : 'Tomorrow'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {slot.kind === 'free' && (
                <TouchableOpacity
                  activeOpacity={0.84}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                    onClose();
                    onVoiceLog();
                  }}
                  style={[
                    styles.pill,
                    styles.pillGhost,
                    { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                  ]}
                >
                  <Text style={[styles.pillText, { color: palette.lavender }]}>
                    {isArabic ? 'رتّب بالصوت' : 'Voice plan'}
                  </Text>
                </TouchableOpacity>
              )}

              {slot.log && (
                <TouchableOpacity
                  activeOpacity={0.84}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onClose();
                    onEditLog(slot.log);
                  }}
                  style={[
                    styles.pill,
                    styles.pillGhost,
                    { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                  ]}
                >
                  <Text style={[styles.pillText, { color: palette.ink }]}>
                    {isArabic ? 'تعديل' : 'Edit'}
                  </Text>
                </TouchableOpacity>
              )}

              {undoableReceipt && slot.sourceMessageId && (
                <TouchableOpacity
                  activeOpacity={0.84}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onUndoReceipt(slot.sourceMessageId!, undoableReceipt);
                    onClose();
                  }}
                  style={[
                    styles.pill,
                    styles.pillGhost,
                    { borderColor: palette.cream, backgroundColor: palette.surfaceHigh },
                  ]}
                >
                  <Text style={[styles.pillText, { color: palette.cream }]}>
                    {isArabic ? 'تراجع' : 'Undo'}
                  </Text>
                </TouchableOpacity>
              )}

              {firstLink && slot.sourceMessageId && (
                <TouchableOpacity
                  activeOpacity={0.84}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onConfirmLink(firstLink, slot.sourceMessageId!);
                    onClose();
                  }}
                  style={[styles.pill, { backgroundColor: palette.mint }]}
                >
                  <Text style={[styles.pillText, { color: palette.onMint }]} numberOfLines={1}>
                    {isArabic ? `ربط ${firstLink.entityName}؟` : `Link ${firstLink.entityName}?`}
                  </Text>
                </TouchableOpacity>
              )}

              {slot.isFresh && (
                <TouchableOpacity
                  activeOpacity={0.84}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    onClose();
                    onOpenChat();
                  }}
                  style={[
                    styles.pill,
                    styles.pillGhost,
                    { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                  ]}
                >
                  <Text style={[styles.pillText, { color: palette.lavender }]}>
                    {isArabic ? 'مراجعة' : 'Revise'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </LiquidSwipePanel>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 45,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(14, 15, 20, 0.24)',
  },
  popoverCard: {
    position: 'absolute',
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.36,
    shadowRadius: 20,
    elevation: 14,
  },
  inner: {
    width: '100%',
    gap: 5,
  },
  headerRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  closeBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alignStart: {
    alignItems: 'flex-start',
  },
  alignEnd: {
    alignItems: 'flex-end',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 2,
  },
  filterPillText: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  actorBadge: {
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  actorText: {
    fontFamily: MONO_FONT,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  rangeText: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 19,
    letterSpacing: -0.25,
  },
  subtitle: {
    fontSize: 11,
    fontWeight: '500',
    lineHeight: 15,
  },
  actionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    paddingTop: 3,
  },
  pill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  pillGhost: {
    borderWidth: 1,
  },
  pillText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
  },
});
