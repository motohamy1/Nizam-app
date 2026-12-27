import React from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { useSharedSecondTick } from '@/hooks/useSharedClock';
import { computeTaskTimelineSlices } from '@/utils/taskTimeline';
import type { SpongyBucket, SpongyCatchUpItem, SpongyReceiptItem } from '@/hooks/useSpongyOrchestrator';
import type { CrewBotKey } from './FreeCrewDock';
import {
  MONO_FONT,
  actorColor,
  format24hTime,
  formatClockHHMMSS,
  formatDurationCompact,
  getSpongyPalette,
} from './spongyTheme';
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
  onActivateLog?: (log: any) => void;
  onUndoReceipt: (messageId: string, receiptItem: SpongyReceiptItem) => void;
  onConfirmLink: (suggestion: any, messageId: string) => void;
  onStillWorking: (todoId: string) => void;
  onConfirmAutoDone?: (todoId: string) => void;
  onCatchUpLog30m: (item: SpongyCatchUpItem) => void;
  onCatchUpLater: (item: SpongyCatchUpItem) => void;
  onCatchUpTomorrow: (item: SpongyCatchUpItem) => void;
  onQuickLogHour: (slot: WheelChronSlot, bucket: SpongyBucket) => void;
  onChangeLogBucket: (log: any, bucket: SpongyBucket) => void;
  onStartTaskFocus: (todo: any) => void;
  onPauseTask: (todo: any) => void;
  onCompleteTask: (todo: any) => void;
  onOpenTaskDetails?: (todoId: any) => void;
  onOpenChat: () => void;
}

const TaskTelemetryBlock: React.FC<{
  todo: any;
  isArabic: boolean;
  isDarkMode: boolean;
}> = ({ todo, isArabic, isDarkMode }) => {
  const palette = getSpongyPalette(isDarkMode);
  const status: string = todo?.status || 'not_started';
  const isRunning = status === 'in_progress';
  const isPaused = status === 'paused';
  const now = useSharedSecondTick(isRunning);
  const model = computeTaskTimelineSlices(todo, now);

  const greenHex = isDarkMode ? '#4ADE80' : '#16A34A';
  const slateHex = isDarkMode ? '#94A3B8' : '#64748B';
  const isPlanned = !isRunning && !isPaused;
  const readout = model.isCountdown
    ? formatClockHHMMSS(isRunning || isPaused ? model.remainingMs : model.durationMs)
    : formatClockHHMMSS(model.workedMs);
  const etaLabel =
    model.isCountdown && model.expectedEndMs > 0
      ? format24hTime(model.expectedEndMs)
      : null;

  const lastGroup = model.groups[model.groups.length - 1];
  const slices = lastGroup?.slices ?? [];
  const totalSpanMs = lastGroup ? Math.max(1, lastGroup.endMs - lastGroup.startMs) : 1;

  const pausedSinceMs =
    isPaused && typeof todo?.timerPausedAt === 'number'
      ? Math.max(0, now - todo.timerPausedAt)
      : 0;

  return (
    <View
      style={[
        styles.telemetryBox,
        {
          backgroundColor: palette.surfaceHigh,
          borderColor: isPlanned ? greenHex : palette.border,
        },
      ]}
    >
      <View style={[styles.telemetryTopRow, isArabic && styles.rowRtl]}>
        <View
          style={[
            styles.telemetryBadge,
            {
              backgroundColor: isRunning
                ? palette.lime
                : isPaused
                ? isDarkMode
                  ? '#475569'
                  : '#64748B'
                : 'transparent',
              borderColor: greenHex,
              borderWidth: isPlanned ? 1 : 0,
            },
          ]}
        >
          <Text
            style={[
              styles.telemetryBadgeText,
              {
                color: isRunning
                  ? palette.onLime
                  : isPaused
                  ? '#F8FAFC'
                  : greenHex,
              },
            ]}
          >
            {isRunning
              ? isArabic
                ? 'نشط'
                : 'LIVE'
              : isPaused
              ? isArabic
                ? 'متوقف'
                : 'PAUSED'
              : isArabic
              ? 'مخطط'
              : 'PLANNED'}
          </Text>
        </View>
        <Text
          style={[
            styles.telemetryClock,
            { color: isRunning ? greenHex : palette.ink },
          ]}
        >
          {readout}
        </Text>
        {etaLabel ? (
          <Text style={[styles.telemetryEta, { color: palette.inkMuted }]}>
            {isArabic ? `← ${etaLabel}` : `→ ${etaLabel}`}
          </Text>
        ) : null}
      </View>

      <View
        style={[
          styles.telemetryTrack,
          {
            borderColor: isPaused ? slateHex : greenHex,
            flexDirection: isArabic ? 'row-reverse' : 'row',
          },
        ]}
      >
        {slices.length > 0 ? (
          slices.map((s, idx) => {
            const flex = Math.max(0.02, (s.endMs - s.startMs) / totalSpanMs);
            if (s.kind === 'planned_remaining') {
              return <View key={`ts_${idx}`} style={{ flex, backgroundColor: 'transparent' }} />;
            }
            return (
              <View
                key={`ts_${idx}`}
                style={{
                  flex,
                  backgroundColor: s.kind === 'pause' ? slateHex : greenHex,
                  opacity: s.kind === 'pause' ? 0.65 : 1,
                }}
              />
            );
          })
        ) : (
          <View style={{ flex: 1, backgroundColor: 'transparent' }} />
        )}
      </View>

      {isPaused && (pausedSinceMs >= 60000 || etaLabel) && (
        <Text style={[styles.telemetryNote, { color: palette.inkMuted, textAlign: isArabic ? 'right' : 'left' }]}>
          {isArabic
            ? `متوقف ${pausedSinceMs >= 60000 ? formatDurationCompact(pausedSinceMs, true) : ''}${etaLabel ? ` · النهاية المتوقعة ${etaLabel}` : ''}`
            : `Paused${pausedSinceMs >= 60000 ? ` ${formatDurationCompact(pausedSinceMs, false)}` : ''}${etaLabel ? ` · shifted to ${etaLabel}` : ''}`}
        </Text>
      )}
    </View>
  );
};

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
  onActivateLog,
  onUndoReceipt,
  onConfirmLink,
  onStillWorking,
  onConfirmAutoDone,
  onCatchUpLog30m,
  onCatchUpLater,
  onCatchUpTomorrow,
  onQuickLogHour,
  onChangeLogBucket,
  onStartTaskFocus,
  onPauseTask,
  onCompleteTask,
  onOpenTaskDetails,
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

            {/* Live Task Telemetry + Hollow/Green/Gray Progress Bar */}
            {slot.todo && (slot.kind === 'live' || slot.kind === 'planned') && !slot.todo.autoCompletedAt && (
              <TaskTelemetryBlock
                todo={slot.runningTodo || slot.todo}
                isArabic={isArabic}
                isDarkMode={isDarkMode}
              />
            )}

            {/* Attached App / AI Action Markers from Outer Rail */}
            {slot.actionMarkers && slot.actionMarkers.length > 0 && (
              <View style={[styles.markerList, alignStyle]}>
                {slot.actionMarkers.slice(0, 3).map((m) => (
                  <View
                    key={m.id}
                    style={[
                      styles.markerRow,
                      {
                        backgroundColor: palette.surfaceHigh,
                        borderColor: palette.border,
                      },
                      rowDir,
                    ]}
                  >
                    <Ionicons
                      name={m.icon as any}
                      size={11}
                      color={
                        m.accentKey === 'rose'
                          ? palette.rose
                          : m.accentKey === 'lavender'
                            ? palette.lavender
                            : m.accentKey === 'cream'
                              ? palette.cream
                              : m.accentKey === 'mint'
                                ? palette.mint
                                : m.accentKey === 'accent'
                                  ? palette.accent
                                  : palette.lime
                      }
                    />
                    <Text
                      style={[styles.markerLabel, { color: palette.inkMuted }]}
                      numberOfLines={1}
                    >
                      {m.label}
                    </Text>
                    <Text
                      style={[styles.markerSummary, { color: palette.ink }]}
                      numberOfLines={1}
                    >
                      {m.summary}
                    </Text>
                  </View>
                ))}
              </View>
            )}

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

              {slot.kind === 'live' && slot.runningTodo && (
                <>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                      onPauseTask(slot.runningTodo);
                      onClose();
                    }}
                    style={[styles.pill, styles.pillIconRow, { backgroundColor: palette.cream }]}
                  >
                    <Ionicons name="pause" size={11} color={palette.onCream} />
                    <Text style={[styles.pillText, { color: palette.onCream }]}>
                      {isArabic ? 'إيقاف' : 'Pause'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      onCompleteTask(slot.runningTodo);
                      onClose();
                    }}
                    style={[styles.pill, styles.pillIconRow, { backgroundColor: palette.lime }]}
                  >
                    <Ionicons name="checkmark" size={12} color={palette.onLime} />
                    <Text style={[styles.pillText, { color: palette.onLime }]}>
                      {isArabic ? 'إنهاء' : 'Finish'}
                    </Text>
                  </TouchableOpacity>
                  {onOpenTaskDetails && (
                    <TouchableOpacity
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        onClose();
                        onOpenTaskDetails(slot.runningTodo._id);
                      }}
                      style={[
                        styles.pill,
                        styles.pillGhost,
                        styles.pillIconRow,
                        { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                      ]}
                    >
                      <Ionicons name="options-outline" size={11} color={palette.ink} />
                      <Text style={[styles.pillText, { color: palette.ink }]}>
                        {isArabic ? 'التفاصيل' : 'Details'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              )}

              {slot.kind === 'live' && !slot.runningTodo && slot.todo?.status === 'paused' && (
                <>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                      onStartTaskFocus(slot.todo);
                      onClose();
                    }}
                    style={[styles.pill, styles.pillIconRow, { backgroundColor: palette.lime }]}
                  >
                    <Ionicons name="play" size={11} color={palette.onLime} />
                    <Text style={[styles.pillText, { color: palette.onLime }]}>
                      {isArabic ? 'متابعة' : 'Continue'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      onCompleteTask(slot.todo);
                      onClose();
                    }}
                    style={[
                      styles.pill,
                      styles.pillGhost,
                      styles.pillIconRow,
                      { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                    ]}
                  >
                    <Ionicons name="checkmark" size={12} color={palette.ink} />
                    <Text style={[styles.pillText, { color: palette.ink }]}>
                      {isArabic ? 'إنهاء' : 'Finish'}
                    </Text>
                  </TouchableOpacity>
                  {onOpenTaskDetails && (
                    <TouchableOpacity
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        onClose();
                        onOpenTaskDetails(slot.todo._id);
                      }}
                      style={[
                        styles.pill,
                        styles.pillGhost,
                        styles.pillIconRow,
                        { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                      ]}
                    >
                      <Ionicons name="options-outline" size={11} color={palette.ink} />
                      <Text style={[styles.pillText, { color: palette.ink }]}>
                        {isArabic ? 'التفاصيل' : 'Details'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              )}

              {slot.kind === 'live' && !slot.runningTodo && slot.todo?.autoCompletedAt && (
                <>
                  {onConfirmAutoDone && (
                    <TouchableOpacity
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                        onConfirmAutoDone(slot.todo._id);
                        onClose();
                      }}
                      style={[styles.pill, { backgroundColor: palette.lime }]}
                    >
                      <Text style={[styles.pillText, { color: palette.onLime }]}>
                        {isArabic ? 'تم' : 'Done'}
                      </Text>
                    </TouchableOpacity>
                  )}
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
                </>
              )}

              {(slot.kind === 'unlogged' ||
                (slot.kind === 'live' && !slot.runningTodo && !slot.todo)) && (
                <>
                  {(
                    [
                      ['planned_focus', isArabic ? 'تركيز' : 'Focus', palette.lime, palette.onLime],
                      ['rest', isArabic ? 'راحة / نوم' : 'Rest / Sleep', palette.surfaceHigh, palette.ink],
                      ['drift', isArabic ? 'غير منتج' : 'Drift', palette.roseTint, palette.rose],
                    ] as const
                  ).map(([bucket, lbl, bg, fg]) => (
                    <TouchableOpacity
                      key={bucket}
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        onQuickLogHour(slot, bucket);
                        onClose();
                      }}
                      style={[
                        styles.pill,
                        bucket !== 'planned_focus' && styles.pillGhost,
                        {
                          backgroundColor: bg,
                          borderColor:
                            bucket === 'drift' ? palette.roseBorder : palette.border,
                        },
                      ]}
                    >
                      <Text style={[styles.pillText, { color: fg }]}>{lbl}</Text>
                    </TouchableOpacity>
                  ))}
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
                      {isArabic ? 'بالصوت' : 'Voice'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {slot.kind === 'planned' && slot.todo && (
                <>
                  {slot.todo.status === 'in_progress' ? (
                    <TouchableOpacity
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                        onPauseTask(slot.todo);
                        onClose();
                      }}
                      style={[styles.pill, styles.pillIconRow, { backgroundColor: palette.cream }]}
                    >
                      <Ionicons name="pause" size={11} color={palette.onCream} />
                      <Text style={[styles.pillText, { color: palette.onCream }]}>
                        {isArabic ? 'إيقاف' : 'Pause'}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                        onStartTaskFocus(slot.todo);
                        onClose();
                      }}
                      style={[styles.pill, styles.pillIconRow, { backgroundColor: palette.lime }]}
                    >
                      <Ionicons name="play" size={11} color={palette.onLime} />
                      <Text style={[styles.pillText, { color: palette.onLime }]}>
                        {slot.todo.status === 'paused'
                          ? isArabic
                            ? 'متابعة'
                            : 'Continue'
                          : isArabic
                          ? 'ابدأ'
                          : 'Start'}
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    activeOpacity={0.84}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      onCompleteTask(slot.todo);
                      onClose();
                    }}
                    style={[
                      styles.pill,
                      styles.pillGhost,
                      styles.pillIconRow,
                      { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                    ]}
                  >
                    <Ionicons name="checkmark" size={12} color={palette.ink} />
                    <Text style={[styles.pillText, { color: palette.ink }]}>
                      {isArabic ? 'إنهاء' : 'Finish'}
                    </Text>
                  </TouchableOpacity>
                  {onOpenTaskDetails && (
                    <TouchableOpacity
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        onClose();
                        onOpenTaskDetails(slot.todo._id);
                      }}
                      style={[
                        styles.pill,
                        styles.pillGhost,
                        styles.pillIconRow,
                        { borderColor: palette.border, backgroundColor: palette.surfaceHigh },
                      ]}
                    >
                      <Ionicons name="options-outline" size={11} color={palette.ink} />
                      <Text style={[styles.pillText, { color: palette.ink }]}>
                        {isArabic ? 'التفاصيل' : 'Details'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              )}

              {slot.kind === 'free' && (
                <>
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
                    <Text style={[styles.pillText, { color: palette.ink }]}>
                      {isArabic ? 'اسأل سبونجي' : 'Ask Spongy'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {slot.log && (
                <>
                  {onActivateLog && (
                    <TouchableOpacity
                      activeOpacity={0.84}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                        onActivateLog(slot.log);
                        onClose();
                      }}
                      style={[
                        styles.pill,
                        { backgroundColor: palette.lime, flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 4 },
                      ]}
                    >
                      <Ionicons name="play" size={10} color={palette.onLime} />
                      <Text style={[styles.pillText, { color: palette.onLime }]}>
                        {isArabic ? 'ابدأ الآن' : 'Make Active'}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {(
                    [
                      ['planned_focus', isArabic ? 'تركيز' : 'Focus', palette.lime, palette.onLime],
                      ['reactive_work', isArabic ? 'طارئ' : 'Reactive', palette.cream, palette.onCream],
                      ['rest', isArabic ? 'راحة' : 'Rest', palette.mint, palette.onMint],
                      ['drift', isArabic ? 'تشتت' : 'Drift', palette.rose, palette.onRose],
                    ] as const
                  ).map(([bucket, lbl, activeBg, activeFg]) => {
                    const isCurrent = slot.log?.bucket === bucket;
                    return (
                      <TouchableOpacity
                        key={bucket}
                        activeOpacity={0.84}
                        onPress={() => {
                          if (isCurrent) return;
                          Haptics.selectionAsync().catch(() => {});
                          onChangeLogBucket(slot.log, bucket);
                        }}
                        style={[
                          styles.pill,
                          !isCurrent && styles.pillGhost,
                          {
                            backgroundColor: isCurrent ? activeBg : palette.surfaceHigh,
                            borderColor: isCurrent ? activeBg : palette.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            { color: isCurrent ? activeFg : palette.inkMuted },
                          ]}
                        >
                          {lbl}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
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
                </>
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
  pillIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  telemetryBox: {
    width: '100%',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 7,
    gap: 6,
    marginTop: 2,
  },
  telemetryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  telemetryBadge: {
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  telemetryBadgeText: {
    fontFamily: MONO_FONT,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  telemetryClock: {
    fontFamily: MONO_FONT,
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  telemetryEta: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginLeft: 'auto',
  },
  telemetryTrack: {
    width: '100%',
    height: 8,
    borderRadius: 999,
    borderWidth: 1.5,
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  telemetryNote: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '700',
  },
  pillGhost: {
    borderWidth: 1,
  },
  pillText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
  },
  markerList: {
    width: '100%',
    gap: 4,
    paddingTop: 2,
  },
  markerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  markerLabel: {
    fontFamily: MONO_FONT,
    fontSize: 8.5,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  markerSummary: {
    flexShrink: 1,
    fontSize: 10.5,
    fontWeight: '600',
  },
});
