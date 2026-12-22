import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { OptionWheel } from '@/components/OptionWheel/OptionWheel';
import {
  formatDayKey,
  getRecentDayKeys,
  useSpongyOrchestrator,
  type SpongyCatchUpItem,
  type SpongyReceiptItem,
} from '@/hooks/useSpongyOrchestrator';
import { MONO_FONT, formatDurationCompact, getSpongyPalette } from './spongyTheme';
import type { CrewBotKey } from './FreeCrewDock';
import { SpongyCornerDock } from './SpongyCornerDock';
import { SpongyIntroModal } from './SpongyIntroModal';
import { SpongyMemorySheet } from './SpongyMemorySheet';
import { ActivityLogEditModal } from './ActivityLogEditModal';
import { SpongyChatDrawer } from './SpongyChatDrawer';
import { LiquidSheenPressable } from './LiquidDrag';
import { useLiquidPageLock } from './LiquidTabPager';
import { computeWheelGeometry } from './spongyWheelGeometry';
import {
  buildWheelChronSlots,
  findSlotIndexForReceipt,
  type WheelChronSlot,
} from './spongyWheelSlots';
import { SpongyWheelChron } from './SpongyWheelChron';
import { SpongyOrbitalBots } from './SpongyOrbitalBots';
import { SpongyFocalHUD } from './SpongyFocalHUD';

interface SpongyHomeViewProps {
  userId: string;
  isArabic: boolean;
  language: string;
  todos: any[] | undefined;
}

const WEEKDAYS_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const WEEKDAYS_AR = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

export const SpongyHomeView: React.FC<SpongyHomeViewProps> = ({
  userId,
  isArabic,
  language,
  todos,
}) => {
  const { width, height } = useWindowDimensions();
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const insets = useSafeAreaInsets();

  const geometry = useMemo(
    () => computeWheelGeometry(width, height, insets.top, insets.bottom, isArabic),
    [width, height, insets.top, insets.bottom, isArabic]
  );

  const [todayDayKey] = useState(() => formatDayKey(Date.now()));
  const recentDayKeys = useMemo(() => getRecentDayKeys(7), []);
  const wheelLabels = useMemo(() => {
    const names = isArabic ? WEEKDAYS_AR : WEEKDAYS_EN;
    return recentDayKeys.map((key) => {
      if (key === todayDayKey) return isArabic ? 'اليوم' : 'Today';
      const [y, m, d] = key.split('-').map(Number);
      const dt = new Date(y, m - 1, d, 12, 0, 0);
      return names[dt.getDay()];
    });
  }, [isArabic, recentDayKeys, todayDayKey]);

  const [selectedDayKey, setSelectedDayKey] = useState(todayDayKey);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeBotFilter, setActiveBotFilter] = useState<CrewBotKey | null>(null);
  const [expandedBot, setExpandedBot] = useState<CrewBotKey | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<any | null>(null);
  const [introDismissed, setIntroDismissed] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [targetIndex, setTargetIndex] = useState(0);
  const [spinNonce, setSpinNonce] = useState(0);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const lockOptionWheel = useLiquidPageLock('spongy-option-wheel');

  const spongy = useSpongyOrchestrator(userId, selectedDayKey, language);
  const isToday = selectedDayKey === todayDayKey;
  const snapshot = spongy.snapshot;

  const runningTodo = useMemo(() => {
    if (!todos) return null;
    return todos.find((t) => t.status === 'in_progress' && t.timerStartTime) || null;
  }, [todos]);

  const autoCompletedTodo = useMemo(() => {
    if (!todos) return null;
    return todos.find((t) => t.status === 'done' && t.autoCompletedAt) || null;
  }, [todos]);

  // Keep live timer tick fresh without re-rendering when idle
  useEffect(() => {
    if (!isToday) return;
    const intervalMs = runningTodo ? 1000 : 30000;
    const id = setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [isToday, runningTodo]);

  const [selY, selM, selD] = useMemo(
    () => selectedDayKey.split('-').map(Number),
    [selectedDayKey]
  );
  const selectedDateTs = useMemo(
    () => new Date(selY, (selM || 1) - 1, selD || 1, 0, 0, 0, 0).getTime(),
    [selY, selM, selD]
  );

  const dayTasks = useMemo(() => {
    if (!todos) return [];
    const nextDayTs = selectedDateTs + 86400000;
    return todos.filter((todo) => {
      if (todo.parentId || (todo.type && todo.type !== 'task')) return false;
      const ref = todo.dueDate ?? todo.date;
      if (typeof ref === 'number') {
        return ref >= selectedDateTs && ref < nextDayTs;
      }
      return isToday && todo.status !== 'done';
    });
  }, [todos, selectedDateTs, isToday]);

  const { slots, defaultIndex } = useMemo(
    () =>
      buildWheelChronSlots({
        selectedDayKey,
        todayDayKey,
        nowMs,
        session: snapshot?.session,
        logs: snapshot?.logs || [],
        messages: snapshot?.messages || [],
        dayTasks,
        runningTodo,
        autoCompletedTodo,
        catchUpSummary: spongy.catchUpItems,
        latestSpongyMessage: spongy.latestSpongyMessage,
        isArabic,
      }),
    [
      selectedDayKey,
      todayDayKey,
      nowMs,
      snapshot?.session,
      snapshot?.logs,
      snapshot?.messages,
      dayTasks,
      runningTodo,
      autoCompletedTodo,
      spongy.catchUpItems,
      spongy.latestSpongyMessage,
      isArabic,
    ]
  );

  // Snap to smart default slot whenever the user switches day
  const lastDayRef = useRef<string | null>(null);
  useEffect(() => {
    if (!snapshot) return;
    if (lastDayRef.current !== selectedDayKey) {
      lastDayRef.current = selectedDayKey;
      setActiveBotFilter(null);
      setPopoverOpen(false);
      setTargetIndex(defaultIndex);
      setFocusedIndex(defaultIndex);
      setSpinNonce((n) => n + 1);
    }
  }, [selectedDayKey, snapshot, defaultIndex]);

  // Spin-to-Truth when a new voice/chat orchestration message lands
  const lastReplyIdRef = useRef<string | null>(null);
  useEffect(() => {
    const msgId = spongy.latestSpongyMessage?._id ?? null;
    if (!msgId) return;
    if (lastReplyIdRef.current === null) {
      lastReplyIdRef.current = msgId;
      return;
    }
    if (lastReplyIdRef.current !== msgId) {
      lastReplyIdRef.current = msgId;
      const foundIdx = findSlotIndexForReceipt(slots, spongy.latestSpongyMessage);
      if (foundIdx >= 0) {
        queueMicrotask(() => {
          setActiveBotFilter(null);
          setTargetIndex(foundIdx);
          setSpinNonce((n) => n + 1);
        });
      }
    }
  }, [spongy.latestSpongyMessage, slots]);

  const safeFocusedIndex = Math.max(0, Math.min(Math.max(0, slots.length - 1), focusedIndex));
  const focusedSlot: WheelChronSlot | null = slots[safeFocusedIndex] || null;

  // Tap Bot -> Spotlight Filter & Spin/Cycle to its slots on the wheel
  const handleTapBot = useCallback(
    (bot: CrewBotKey) => {
      setPopoverOpen(false);
      const matchingIndices = slots
        .map((s, idx) => (s.bots.includes(bot) ? idx : -1))
        .filter((idx) => idx >= 0);

      if (matchingIndices.length === 0) {
        setActiveBotFilter((prev) => (prev === bot ? null : bot));
        setExpandedBot(bot);
        return;
      }

      if (activeBotFilter === bot) {
        const nextIdx =
          matchingIndices.find((idx) => idx > safeFocusedIndex) ?? matchingIndices[0];
        setTargetIndex(nextIdx);
        setSpinNonce((n) => n + 1);
      } else {
        setActiveBotFilter(bot);
        const firstIdx = matchingIndices[matchingIndices.length - 1];
        setTargetIndex(firstIdx);
        setSpinNonce((n) => n + 1);
      }
    },
    [activeBotFilter, safeFocusedIndex, slots]
  );

  const handlePressSlot = useCallback(
    (_slot: WheelChronSlot, index: number) => {
      Haptics.selectionAsync().catch(() => {});
      if (index !== safeFocusedIndex) {
        setTargetIndex(index);
        setSpinNonce((n) => n + 1);
      }
      setPopoverOpen(true);
    },
    [safeFocusedIndex]
  );

  const handleConfirmLinkFromReceipt = async (sug: any, messageId: string) => {
    await spongy.mutations.confirmLink({
      userId,
      activityLogIds: sug.activityLogId ? [sug.activityLogId] : [],
      entityKind: sug.entityKind || 'project',
      existingEntityId: sug.entityId || undefined,
      createEntityName: sug.entityId ? undefined : sug.entityName,
      messageId,
      suggestionId: sug.id,
    });
  };

  const handleUndoReceipt = async (messageId: string, item: SpongyReceiptItem) => {
    await spongy.mutations.undoReceipt({ messageId, receiptItemId: item.id });
  };

  const handleCatchUpLog30m = async (item: SpongyCatchUpItem) => {
    const durMs = 30 * 60000;
    const endMs = item.dueDate ? Math.min(Date.now(), item.dueDate + durMs) : Date.now();
    const startMs = item.dueDate && item.dueDate < endMs ? item.dueDate : endMs - durMs;
    await spongy.mutations.logActivity({
      userId,
      dayKey: selectedDayKey,
      title: item.text,
      bucket: 'planned_focus',
      actor: 'spongy',
      startTime: startMs,
      endTime: endMs,
      durationMs: durMs,
      isFuzzyDuration: false,
      source: 'manual',
      linkedTodoId: item._id,
      markTodoDone: true,
    });
  };

  const handleCatchUpLater = async (item: SpongyCatchUpItem) => {
    const nextDue = Date.now() + 2 * 3600000;
    await spongy.mutations.updateTodo({
      id: item._id,
      dueDate: nextDue,
      date: nextDue,
    });
  };

  const handleCatchUpTomorrow = async (item: SpongyCatchUpItem) => {
    const base = item.dueDate ? new Date(item.dueDate) : new Date();
    const tomorrow = new Date(Date.now() + 86400000);
    tomorrow.setHours(base.getHours() || 10, base.getMinutes() || 0, 0, 0);
    await spongy.mutations.updateTodo({
      id: item._id,
      dueDate: tomorrow.getTime(),
      date: tomorrow.getTime(),
    });
  };

  const showIntro =
    snapshot !== undefined && !spongy.introCompleted && !introDismissed;

  const yesterdayDayKey = useMemo(() => {
    const [y, m, d] = todayDayKey.split('-').map(Number);
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    dt.setDate(dt.getDate() - 1);
    return formatDayKey(dt.getTime());
  }, [todayDayKey]);

  const bucketTotals = snapshot?.bucketTotals;
  const focusMs = bucketTotals?.planned_focus ?? 0;
  const reactiveMs = bucketTotals?.reactive_work ?? 0;
  const restMs = bucketTotals?.rest ?? 0;
  const driftMs = bucketTotals?.drift ?? 0;

  return (
    <View style={[styles.container, { backgroundColor: palette.ground }]}>
      {/* Layer 3: Pure Concentric Wheel Chron (renders beneath tab dock so tail fades behind Home icon) */}
      {!snapshot ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={palette.lavender} />
        </View>
      ) : (
        <SpongyWheelChron
          geometry={geometry}
          slots={slots}
          targetIndex={targetIndex}
          spinNonce={spinNonce}
          dayReloadKey={selectedDayKey}
          activeBotFilter={activeBotFilter}
          isArabic={isArabic}
          onFocusIndexChange={setFocusedIndex}
          onPressSlot={handlePressSlot}
          onDragStart={() => setPopoverOpen(false)}
        />
      )}

      {/* Minimal Top-Right Memory Pill (opposite side in RTL) */}
      <LiquidSheenPressable
        variant="droplet"
        borderRadius={17}
        sheenColor={isDarkMode ? 'rgba(219,212,253,0.34)' : 'rgba(108,56,233,0.22)'}
        onPress={() => {
          Haptics.selectionAsync().catch(() => {});
          setMemoryOpen(true);
        }}
        accessibilityLabel={isArabic ? 'ذاكرة سبونجي' : 'Spongy Memory'}
        style={[
          styles.memoryBtn,
          {
            top: insets.top > 0 ? insets.top + 5 : 7,
            backgroundColor: palette.surface,
            borderColor: palette.border,
          },
          isArabic ? { left: 16 } : { right: 16 },
        ]}
      >
        <Ionicons name="hardware-chip-outline" size={15} color={palette.lavender} />
      </LiquidSheenPressable>

      {/* Wheel of Days (kept in its original top-left spot, mirrored in RTL) */}
      <View
        pointerEvents="box-none"
        style={[
          styles.dayWheelWrap,
          { top: geometry.dayWheelTop },
          isArabic ? { right: -16 } : { left: -16 },
        ]}
      >
        <OptionWheel
          items={wheelLabels}
          defaultSelected={Math.max(0, recentDayKeys.indexOf(selectedDayKey))}
          onChange={(idx) => {
            const nextKey = recentDayKeys[idx];
            if (nextKey) {
              Haptics.selectionAsync().catch(() => {});
              setSelectedDayKey(nextKey);
            }
          }}
          onDragStateChange={lockOptionWheel}
          side={isArabic ? 'right' : 'left'}
          width={geometry.dayWheelWidth}
          height={geometry.dayWheelHeight}
          fontSize={1.08}
          spacing={1.45}
          curve={1}
          tilt={9}
          blur={1}
          fade={0.32}
          minOpacity={0.06}
          inset={24}
          loop={false}
          indicatorColor={palette.lavender}
          textColor={palette.inkMuted}
          activeColor={palette.ink}
        />
      </View>

      {/* Quiet 1-Line 4-Bucket Balance Whisper below Day Wheel */}
      <View
        pointerEvents="none"
        style={[
          styles.bucketWhisper,
          { top: geometry.dayWheelTop + geometry.dayWheelHeight - 4 },
          isArabic ? { right: 14, flexDirection: 'row-reverse' } : { left: 14 },
        ]}
      >
        <View style={styles.bucketItem}>
          <View style={[styles.bucketDot, { backgroundColor: palette.lime }]} />
          <Text style={[styles.bucketVal, { color: palette.inkMuted }]}>
            {formatDurationCompact(focusMs, isArabic)}
          </Text>
        </View>
        {reactiveMs > 0 && (
          <View style={styles.bucketItem}>
            <View style={[styles.bucketDot, { backgroundColor: palette.cream }]} />
            <Text style={[styles.bucketVal, { color: palette.inkMuted }]}>
              {formatDurationCompact(reactiveMs, isArabic)}
            </Text>
          </View>
        )}
        {restMs > 0 && (
          <View style={styles.bucketItem}>
            <View style={[styles.bucketDot, { backgroundColor: palette.mint }]} />
            <Text style={[styles.bucketVal, { color: palette.inkMuted }]}>
              {formatDurationCompact(restMs, isArabic)}
            </Text>
          </View>
        )}
        {driftMs > 0 && (
          <View style={styles.bucketItem}>
            <View style={[styles.bucketDot, { backgroundColor: palette.rose }]} />
            <Text style={[styles.bucketVal, { color: palette.rose }]}>
              {formatDurationCompact(driftMs, isArabic)}
            </Text>
          </View>
        )}
      </View>

      {/* Dismissible Bot Filter Chip below Day Wheel when popover is closed */}
      {activeBotFilter && !popoverOpen && (
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setActiveBotFilter(null);
          }}
          style={[
            styles.filterChip,
            {
              top: geometry.dayWheelTop + geometry.dayWheelHeight + 18,
              backgroundColor: palette.surfaceHigh,
              borderColor: palette.border,
            },
            isArabic ? { right: 14, flexDirection: 'row-reverse' } : { left: 14 },
          ]}
        >
          <Ionicons name="close" size={11} color={palette.ink} />
          <Text style={[styles.filterChipText, { color: palette.ink }]}>
            {isArabic ? `تصفية: ${activeBotFilter}` : `Filter: ${activeBotFilter}`}
          </Text>
        </TouchableOpacity>
      )}

      {/* Tap-to-open Floating Item Popover */}
      {snapshot && (
        <SpongyFocalHUD
          visible={popoverOpen}
          onClose={() => setPopoverOpen(false)}
          geometry={geometry}
          slot={focusedSlot}
          activeBotFilter={activeBotFilter}
          isArabic={isArabic}
          onClearBotFilter={() => setActiveBotFilter(null)}
          onStartDay={() =>
            spongy.mutations.startDay({
              userId,
              dayKey: selectedDayKey,
              source: 'explicit',
              timeZoneOffsetMins: spongy.timeZoneOffsetMins,
            })
          }
          onDayOff={() =>
            spongy.mutations.setDayMode({
              userId,
              dayKey: selectedDayKey,
              mode: 'day_off_unplanned',
            })
          }
          onVoiceLog={() => spongy.toggleVoiceCapture()}
          onResolveGap={(resolution) =>
            spongy.mutations.resolveMorningGap({
              userId,
              dayKey: selectedDayKey,
              resolution,
            })
          }
          onEditLog={(log) => setEditingLog(log)}
          onUndoReceipt={handleUndoReceipt}
          onConfirmLink={handleConfirmLinkFromReceipt}
          onStillWorking={(todoId) =>
            spongy.mutations.reconcileOvertime({
              userId,
              dayKey: selectedDayKey,
              todoId,
              nowMs: Date.now(),
            })
          }
          onCatchUpLog30m={handleCatchUpLog30m}
          onCatchUpLater={handleCatchUpLater}
          onCatchUpTomorrow={handleCatchUpTomorrow}
          onOpenChat={() => setChatOpen(true)}
        />
      )}

      {/* Layer 2: 3 Specialist Bots Arc (Tap: Filter/Spin | Hold: Smooth Widget) */}
      <SpongyOrbitalBots
        geometry={geometry}
        userId={userId}
        dayKey={selectedDayKey}
        isArabic={isArabic}
        botInsights={spongy.botInsights}
        streakRhythm={spongy.streakRhythm}
        activeBotFilter={activeBotFilter}
        focusedBots={focusedSlot?.bots || []}
        expandedBot={expandedBot}
        onTapBot={handleTapBot}
        onLongPressBot={(bot) => setExpandedBot(bot)}
        onCloseWidget={() => setExpandedBot(null)}
        onConfirmLink={spongy.mutations.confirmLink}
        onToggleLowEnergy={(enabled) =>
          spongy.mutations.setDayMode({
            userId,
            dayKey: selectedDayKey,
            mode: enabled ? 'low_energy' : 'normal',
          })
        }
        onRescueYesterday={() =>
          spongy.mutations.rescueYesterday({
            userId,
            yesterdayDayKey,
            title: isArabic ? 'عمل متأخر قبل النوم' : 'Late pre-sleep work',
            durationMs: 45 * 60000,
          })
        }
        onToggleCompanion={(enabled) =>
          spongy.mutations.upsertMemory({
            userId,
            kind: 'preference',
            key: 'companion_enabled',
            value: enabled ? 'true' : 'false',
            source: 'conversation',
            isUserConfirmed: true,
          })
        }
        onGenerateSpaceBlueprint={(prompt) =>
          spongy.actions.generateSpaceBlueprint({ prompt, isArabic })
        }
        onCommitSpaceBlueprint={spongy.mutations.createSpaceBlueprint}
      />

      {/* Layer 1: Concentric Corner Spongy Hub (Tap voice / Hold chat) */}
      <SpongyCornerDock
        isRecording={spongy.recorder.isRecording}
        isProcessing={spongy.isProcessing}
        duration={spongy.recorder.duration}
        queuedCount={spongy.offlineQueue.queuedItems.length}
        isArabic={isArabic}
        bottomOffset={geometry.dockHeight}
        size={geometry.spongySize}
        onTapVoice={() => spongy.toggleVoiceCapture()}
        onHoldChat={() => setChatOpen(true)}
      />

      {/* Modals & Drawers */}
      <SpongyIntroModal
        visible={showIntro}
        isArabic={isArabic}
        onSkip={() => {
          setIntroDismissed(true);
          spongy.mutations.upsertMemory({
            userId,
            kind: 'preference',
            key: 'intro_completed',
            value: 'true',
            source: 'intro',
            isUserConfirmed: false,
          });
        }}
        onComplete={(answers) => {
          setIntroDismissed(true);
          spongy.mutations.completeIntro({ userId, ...answers });
        }}
      />

      <SpongyMemorySheet
        visible={memoryOpen}
        onClose={() => setMemoryOpen(false)}
        memories={snapshot?.memories || []}
        userId={userId}
        isArabic={isArabic}
        onUpsert={spongy.mutations.upsertMemory}
        onDelete={(id) => spongy.mutations.deleteMemory({ id })}
      />

      <ActivityLogEditModal
        log={editingLog}
        onClose={() => setEditingLog(null)}
        isArabic={isArabic}
        onSave={(patch) => spongy.mutations.updateActivityLog(patch)}
        onDelete={(id) => spongy.softDeleteWithUndo(id)}
      />

      <SpongyChatDrawer
        visible={chatOpen}
        onClose={() => setChatOpen(false)}
        messages={snapshot?.messages || []}
        queuedItems={spongy.offlineQueue.queuedItems}
        isProcessing={spongy.isProcessing}
        isArabic={isArabic}
        onSendText={(txt) => spongy.sendTextCapture(txt)}
        onUpdateTranscript={(id, transcript) =>
          spongy.mutations.updateTranscript({ id, transcript })
        }
        onUndoItem={(messageId, receiptItemId) =>
          spongy.mutations.undoReceipt({ messageId, receiptItemId })
        }
        onConfirmLink={handleConfirmLinkFromReceipt}
        onResolveOverlap={(messageId, newLogId, existingLogId, mode) =>
          spongy.mutations.resolveOverlap({
            messageId,
            newLogId,
            existingLogId,
            mode,
          })
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memoryBtn: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
  dayWheelWrap: {
    position: 'absolute',
    zIndex: 28,
  },
  bucketWhisper: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    zIndex: 20,
  },
  bucketItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bucketDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  bucketVal: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  filterChip: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
    zIndex: 28,
  },
  filterChipText: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
});
