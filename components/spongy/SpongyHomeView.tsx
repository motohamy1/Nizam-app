import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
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
import { useDayWindow } from '@/hooks/useDayWindow';
import {
  calculateLocalPrayerTimes,
  getDynamicPrayerTimes,
  getUserLocationConfig,
  type PrayerTimeItem,
} from '@/utils/prayerTimes';
import { OptionWheel } from '@/components/OptionWheel/OptionWheel';
import {
  formatDayKey,
  getRecentDayKeys,
  useSpongyOrchestrator,
  type SpongyBucket,
  type SpongyCatchUpItem,
  type SpongyReceiptItem,
} from '@/hooks/useSpongyOrchestrator';
import { MONO_FONT, formatDurationCompact, getSpongyPalette } from './spongyTheme';
import type { CrewBotKey } from './FreeCrewDock';
import { SpongyCornerDock } from './SpongyCornerDock';
import { SpongyRecordingOverlay } from './SpongyRecordingOverlay';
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
import { SpongyActiveTaskDock } from './SpongyActiveTaskDock';
import { DAY_CUTOFF_HOUR, getEffectiveTaskDay } from '@/utils/taskDateUtils';
import { computeActualDurationMs, pauseUpdate, startUpdate } from '@/utils/timerActions';
import { computeTaskTimelineSlices } from '@/utils/taskTimeline';
import { clearPendingOverlay, getServerNow } from '@/utils/offlineStorage';
import { shouldOpenChatAfterVoice } from '@/utils/voiceChatRouting';

interface SpongyHomeViewProps {
  userId: string;
  isArabic: boolean;
  language: string;
  todos: any[] | undefined;
  sleepCutoffHour?: number;
  onRunTask?: (task: any) => void;
  onPauseTask?: (task: any) => void;
  onCompleteTask?: (task: any) => void;
  onOpenTaskDetails?: (id: any) => void;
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
  sleepCutoffHour = DAY_CUTOFF_HOUR,
  onRunTask,
  onPauseTask,
  onCompleteTask,
  onOpenTaskDetails,
}) => {
  const { width, height } = useWindowDimensions();
  const { isDarkMode } = useTheme();
  const { showPrayers } = useDayWindow();
  const palette = getSpongyPalette(isDarkMode);
  const insets = useSafeAreaInsets();

  const geometry = useMemo(
    () => computeWheelGeometry(width, height, insets.top, insets.bottom, isArabic),
    [width, height, insets.top, insets.bottom, isArabic]
  );

  const [todayDayKey, setTodayDayKey] = useState(() => formatDayKey(Date.now()));
  const recentDayKeys = useMemo(() => getRecentDayKeys(7), [todayDayKey]);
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
  const [nowMs, setNowMs] = useState(() => getServerNow());
  const [activeBotFilter, setActiveBotFilter] = useState<CrewBotKey | null>(null);
  const [expandedBot, setExpandedBot] = useState<CrewBotKey | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [recordingOverlayOpen, setRecordingOverlayOpen] = useState(false);
  const [revisingPlanMsgId, setRevisingPlanMsgId] = useState<string | null>(null);
  const openChatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (openChatTimerRef.current) {
        clearTimeout(openChatTimerRef.current);
      }
    };
  }, []);
  const [editingLog, setEditingLog] = useState<any | null>(null);
  const [introDismissed, setIntroDismissed] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [targetIndex, setTargetIndex] = useState(0);
  const [spinNonce, setSpinNonce] = useState(0);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [selectedActiveIdx, setSelectedActiveIdx] = useState(0);
  const pinnedToNowRef = useRef(true);
  const lockOptionWheel = useLiquidPageLock('spongy-option-wheel');

  const spongy = useSpongyOrchestrator(userId, selectedDayKey, language, {
    onOpenTaskDetails: (id) => onOpenTaskDetails?.(id),
  });
  const isToday = selectedDayKey === todayDayKey;
  const snapshot = spongy.snapshot;

  const activeTasks = useMemo(() => {
    if (!todos) return [];
    const rank = (status?: string) => (status === 'in_progress' ? 0 : 1);
    return todos
      .filter(
        (t) =>
          !t.parentId &&
          (!t.type || t.type === 'task') &&
          (t.status === 'in_progress' || t.status === 'paused')
      )
      .sort((a, b) => {
        const rDiff = rank(a.status) - rank(b.status);
        if (rDiff !== 0) return rDiff;
        const aTs = a.timerStartTime ?? a.timerFirstStartTime ?? a._creationTime ?? 0;
        const bTs = b.timerStartTime ?? b.timerFirstStartTime ?? b._creationTime ?? 0;
        return bTs - aTs;
      });
  }, [todos]);

  const runningTodo = useMemo(
    () => activeTasks.find((t) => t.status === 'in_progress') || null,
    [activeTasks]
  );

  const safeActiveIdx =
    activeTasks.length > 0 ? Math.min(selectedActiveIdx, activeTasks.length - 1) : 0;
  const focusedActiveTodo = activeTasks[safeActiveIdx] || null;
  const activeTaskPosition = useMemo(
    () =>
      activeTasks.length > 1
        ? { index: safeActiveIdx, total: activeTasks.length }
        : null,
    [activeTasks.length, safeActiveIdx]
  );

  const autoCompletedTodo = useMemo(() => {
    if (!todos) return null;
    return todos.find((t) => t.status === 'done' && t.autoCompletedAt) || null;
  }, [todos]);

  // Keep live timer tick and todayDayKey fresh across midnight and app resumes
  useEffect(() => {
    const syncClock = () => {
      const now = getServerNow();
      setNowMs(now);
      const nextKey = formatDayKey(now);
      setTodayDayKey((prevToday) => {
        if (prevToday !== nextKey) {
          setSelectedDayKey((prevSel) => (prevSel === prevToday ? nextKey : prevSel));
          return nextKey;
        }
        return prevToday;
      });
    };

    const hasRunning = Boolean(runningTodo);
    const intervalMs = isToday ? (hasRunning ? 10000 : 15000) : 60000;
    const id = setInterval(syncClock, intervalMs);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncClock();
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [isToday, runningTodo]);

  const [selY, selM, selD] = useMemo(
    () => selectedDayKey.split('-').map(Number),
    [selectedDayKey]
  );
  const selectedDateTs = useMemo(
    () => new Date(selY, (selM || 1) - 1, selD || 1, 0, 0, 0, 0).getTime(),
    [selY, selM, selD]
  );

  const locationConfig = useMemo(() => getUserLocationConfig(), []);
  const [prayerTimes, setPrayerTimes] = useState<PrayerTimeItem[]>([]);
  useEffect(() => {
    if (!showPrayers) {
      setPrayerTimes([]);
      return;
    }
    let mounted = true;
    const local = calculateLocalPrayerTimes(selY, (selM || 1) - 1, selD || 1, locationConfig);
    setPrayerTimes(local);
    getDynamicPrayerTimes(selY, (selM || 1) - 1, selD || 1)
      .then((times) => {
        if (mounted && Array.isArray(times) && times.length === 5) {
          setPrayerTimes(times);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [showPrayers, selY, selM, selD, locationConfig]);

  const dayTasks = useMemo(() => {
    if (!todos) return [];
    return todos.filter((todo) => {
      if (todo.parentId || (todo.type && todo.type !== 'task')) return false;
      if (
        todo.originDayKey === selectedDayKey &&
        todo.date === undefined &&
        todo.dueDate === undefined
      ) {
        return true;
      }
      return getEffectiveTaskDay(todo, selectedDateTs, sleepCutoffHour) === selectedDateTs;
    });
  }, [todos, selectedDateTs, selectedDayKey, sleepCutoffHour]);

  const todayUnfinishedTasks = useMemo(() => {
    const map = new Map<string, any>();
    if (isToday) {
      for (const task of activeTasks) {
        map.set(String(task._id), task);
      }
    }
    for (const task of dayTasks) {
      if (task.status !== 'done') {
        map.set(String(task._id), task);
      }
    }
    return Array.from(map.values());
  }, [activeTasks, dayTasks, isToday]);

  const {
    slots,
    railSegments,
    defaultIndex,
    startHour,
    endHour,
    nowHourPos,
    defaultHourPos,
  } = useMemo(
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
        focusedActiveTodo,
        activeTaskPosition,
        autoCompletedTodo,
        catchUpSummary: spongy.catchUpItems,
        latestSpongyMessage: spongy.latestSpongyMessage,
        showPrayers,
        prayerTimes: showPrayers ? prayerTimes : [],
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
      focusedActiveTodo,
      activeTaskPosition,
      autoCompletedTodo,
      spongy.catchUpItems,
      spongy.latestSpongyMessage,
      showPrayers,
      prayerTimes,
      isArabic,
    ]
  );

  // Snap to smart default slot whenever the user switches day
  const lastDayRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastDayRef.current !== selectedDayKey) {
      lastDayRef.current = selectedDayKey;
      pinnedToNowRef.current = isToday;
      setActiveBotFilter(null);
      setPopoverOpen(false);
      setSelectedSlotId(null);
      setTargetIndex(defaultIndex);
      setFocusedIndex(defaultIndex);
      setSpinNonce((n) => n + 1);
    }
  }, [selectedDayKey, defaultIndex, isToday]);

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
          pinnedToNowRef.current = false;
          setActiveBotFilter(null);
          setTargetIndex(foundIdx);
          setSpinNonce((n) => n + 1);
        });
      }
    }
  }, [spongy.latestSpongyMessage, slots]);

  const safeFocusedIndex = Math.max(0, Math.min(Math.max(0, slots.length - 1), focusedIndex));
  const focusedSlot: WheelChronSlot | null = slots[safeFocusedIndex] || null;
  const nowSlotIndex = useMemo(() => slots.findIndex((s) => s.isNow), [slots]);
  const showJumpToNow =
    isToday && nowSlotIndex >= 0 && Math.abs(safeFocusedIndex - nowSlotIndex) > 1;

  // Auto-follow NOW slot on hour rollovers or when async session/tasks load while pinned to NOW
  const lastSyncedNowPosRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isToday || nowSlotIndex < 0) return;
    const desiredPos = slots[nowSlotIndex]?.hourPos ?? nowHourPos;
    const posDrifted =
      desiredPos !== null &&
      (lastSyncedNowPosRef.current === null ||
        Math.abs(desiredPos - lastSyncedNowPosRef.current) >= 0.25);
    if (pinnedToNowRef.current && (nowSlotIndex !== safeFocusedIndex || posDrifted)) {
      lastSyncedNowPosRef.current = desiredPos;
      setTargetIndex(nowSlotIndex);
      setFocusedIndex(nowSlotIndex);
      setSpinNonce((n) => n + 1);
    }
  }, [isToday, nowSlotIndex, safeFocusedIndex, slots, nowHourPos]);

  const handleWheelFocusChange = useCallback(
    (idx: number) => {
      setFocusedIndex(idx);
      if (isToday && nowSlotIndex >= 0) {
        pinnedToNowRef.current = idx === nowSlotIndex;
      }
    },
    [isToday, nowSlotIndex]
  );

  const handleJumpToNow = useCallback(() => {
    if (nowSlotIndex < 0) return;
    Haptics.selectionAsync().catch(() => {});
    pinnedToNowRef.current = true;
    setPopoverOpen(false);
    setSelectedSlotId(null);
    setTargetIndex(nowSlotIndex);
    setFocusedIndex(nowSlotIndex);
    setSpinNonce((n) => n + 1);
  }, [nowSlotIndex]);

  // Tap Bot -> Open that bot's own dedicated popup modal (no wheel filtering or spinning)
  const handleTapBot = useCallback((bot: CrewBotKey) => {
    setPopoverOpen(false);
    setSelectedSlotId(null);
    setActiveBotFilter(null);
    setExpandedBot(bot);
  }, []);

  const handlePressSlot = useCallback(
    (slot: WheelChronSlot, index: number) => {
      Haptics.selectionAsync().catch(() => {});
      setSelectedSlotId(slot.id);
      setFocusedIndex(index);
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

  const handleQuickLogHour = async (slot: WheelChronSlot, bucket: SpongyBucket) => {
    const startMs = selectedDateTs + slot.sortMinutes * 60000;
    const durMs = 60 * 60000;
    const endMs = startMs + durMs;
    const defaultTitle =
      bucket === 'planned_focus'
        ? isArabic
          ? 'جلسة تركيز'
          : 'Focus Block'
        : bucket === 'reactive_work'
        ? isArabic
          ? 'نشاط آخر'
          : 'Life / Activity'
        : bucket === 'rest'
        ? isArabic
          ? 'راحة / نوم'
          : 'Rest / Sleep'
        : isArabic
        ? 'وقت غير منتج'
        : 'Unproductive Time';

    await spongy.mutations.logActivity({
      userId,
      dayKey: selectedDayKey,
      title: defaultTitle,
      bucket,
      actor: 'user',
      startTime: startMs,
      endTime: endMs,
      durationMs: durMs,
      isFuzzyDuration: false,
      source: 'manual',
    });
  };

  const handleChangeLogBucket = async (log: any, bucket: SpongyBucket) => {
    if (!log?._id) return;
    await spongy.mutations.updateActivityLog({
      id: log._id,
      bucket,
    });
  };

  const handleStartTaskFocus = useCallback(
    (todo: any) => {
      if (!todo?._id) return;
      if (onRunTask) {
        onRunTask(todo);
        return;
      }
      const u = startUpdate(todo);
      spongy.mutations.updateTodo({
        id: todo._id,
        status: 'in_progress',
        timerStartTime: u.timerStartTime ?? Date.now(),
        timeLeftAtPause: undefined,
        timerPausedAt: undefined,
        timerSegments: u.timerSegments,
        ...(!todo.timerDuration && !todo.timerDirection ? { timerDirection: 'up' } : {}),
      });
    },
    [onRunTask, spongy.mutations]
  );

  const handlePauseTaskFocus = useCallback(
    (todo: any) => {
      if (!todo?._id) return;
      if (onPauseTask) {
        onPauseTask(todo);
        return;
      }
      const u = pauseUpdate(todo);
      if (u) {
        spongy.mutations.updateTodo({
          id: todo._id,
          status: 'paused',
          timerStartTime: undefined,
          ...(u.timeLeftAtPause !== undefined ? { timeLeftAtPause: u.timeLeftAtPause } : {}),
          ...(u.timerPausedAt !== undefined ? { timerPausedAt: u.timerPausedAt } : {}),
          ...(u.timerSegments ? { timerSegments: u.timerSegments } : {}),
        });
        return;
      }
      spongy.mutations.updateTodoStatus({
        id: todo._id,
        status: 'paused',
      });
    },
    [onPauseTask, spongy.mutations]
  );

  const handleCompleteTask = useCallback(
    (todo: any) => {
      if (!todo?._id) return;
      if (onCompleteTask) {
        onCompleteTask(todo);
        return;
      }
      const actualDurationMs = computeActualDurationMs(todo);
      spongy.mutations.updateTodoStatus({
        id: todo._id,
        status: 'done',
        ...(actualDurationMs && actualDurationMs > 0 ? { actualDurationMs } : {}),
      });
    },
    [onCompleteTask, spongy.mutations]
  );

  const showIntro =
    snapshot !== undefined &&
    !Array.isArray(snapshot) &&
    !spongy.introCompleted &&
    !introDismissed;

  const yesterdayDayKey = useMemo(() => {
    const [y, m, d] = todayDayKey.split('-').map(Number);
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    dt.setDate(dt.getDate() - 1);
    return formatDayKey(dt.getTime());
  }, [todayDayKey]);

  const liveWorkedFocusMs = useMemo(() => {
    if (!isToday || !Array.isArray(dayTasks) || dayTasks.length === 0) return 0;
    const loggedTodoIds = new Set<string>();
    for (const l of snapshot?.logs || []) {
      if (!l?.isDeleted && l?.linkedTodoId) {
        loggedTodoIds.add(String(l.linkedTodoId));
      }
    }
    let total = 0;
    for (const task of dayTasks) {
      if (!task || task.parentId) continue;
      if (task.status !== 'in_progress' && task.status !== 'paused') continue;
      if (loggedTodoIds.has(String(task._id))) continue;
      const worked = computeTaskTimelineSlices(task, nowMs).workedMs;
      if (worked > 0) total += worked;
    }
    return total;
  }, [isToday, dayTasks, snapshot?.logs, nowMs]);

  const bucketTotals = snapshot?.bucketTotals;
  const focusMs = (bucketTotals?.planned_focus ?? 0) + liveWorkedFocusMs;
  const reactiveMs = bucketTotals?.reactive_work ?? 0;
  const restMs = bucketTotals?.rest ?? 0;
  const driftMs = bucketTotals?.drift ?? 0;

  const selectedPopoverSlot = useMemo(() => {
    if (!selectedSlotId) return focusedSlot;
    return slots.find((s) => s.id === selectedSlotId) ?? null;
  }, [selectedSlotId, slots, focusedSlot]);

  useEffect(() => {
    if (popoverOpen && selectedSlotId && !selectedPopoverSlot) {
      setPopoverOpen(false);
      setSelectedSlotId(null);
    }
  }, [popoverOpen, selectedSlotId, selectedPopoverSlot]);

  const todosById = useMemo(() => {
    const map: Record<string, any> = {};
    for (const t of todos || []) {
      if (t?._id) map[String(t._id)] = t;
    }
    return map;
  }, [todos]);

  const todoStatusById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of todos || []) {
      if (t?._id && t?.status) map[String(t._id)] = String(t.status);
    }
    return map;
  }, [todos]);

  return (
    <View style={[styles.container, { backgroundColor: palette.ground }]}>
      {/* Layer 3: Pure Concentric Wheel Chron (renders immediately from local cache / clock, beneath tab dock) */}
      <SpongyWheelChron
        geometry={geometry}
        slots={slots}
        railSegments={railSegments}
        startHour={startHour}
        endHour={endHour}
        nowHourPos={nowHourPos}
        targetHourPos={slots[targetIndex]?.hourPos ?? defaultHourPos}
        targetIndex={targetIndex}
        spinNonce={spinNonce}
        dayReloadKey={selectedDayKey}
        activeBotFilter={activeBotFilter}
        isArabic={isArabic}
        onFocusIndexChange={handleWheelFocusChange}
        onPressSlot={handlePressSlot}
        onDragStart={() => {
          setPopoverOpen(false);
          setSelectedSlotId(null);
        }}
        onRunTask={handleStartTaskFocus}
        onPauseTask={handlePauseTaskFocus}
        onCompleteTask={handleCompleteTask}
        onCycleActiveTask={() => {
          Haptics.selectionAsync().catch(() => {});
          setSelectedActiveIdx((prev) =>
            activeTasks.length > 1 ? (prev + 1) % activeTasks.length : 0
          );
        }}
      />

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
            top: (insets.top > 0 ? insets.top + 4 : 8) + 5,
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
            <View
              style={[
                styles.bucketDot,
                { backgroundColor: isDarkMode ? '#FBBF24' : '#D97706' },
              ]}
            />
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

      {/* Jump back to live NOW hour whenever user scrolls away */}
      {showJumpToNow && !popoverOpen && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={handleJumpToNow}
          style={[
            styles.jumpNowChip,
            {
              top: geometry.dayWheelTop + geometry.dayWheelHeight + 18,
              backgroundColor: palette.surfaceHigh,
              borderColor: palette.accent,
            },
            isArabic ? { right: 14, flexDirection: 'row-reverse' } : { left: 14 },
          ]}
        >
          <View style={[styles.jumpNowDot, { backgroundColor: palette.lime }]} />
          <Text style={[styles.jumpNowText, { color: palette.ink }]}>
            {isArabic
              ? `الآن · ${slots[nowSlotIndex]?.timeLabel || ''}`
              : `NOW · ${slots[nowSlotIndex]?.timeLabel || ''}`}
          </Text>
        </TouchableOpacity>
      )}

      {/* Compact Today's Tasks Pill & Sheet */}
      <SpongyActiveTaskDock
        geometry={geometry}
        todayUnfinishedTasks={todayUnfinishedTasks}
        nowMs={nowMs}
        isArabic={isArabic}
        onRunTask={handleStartTaskFocus}
        onPauseTask={handlePauseTaskFocus}
        onCompleteTask={handleCompleteTask}
        onOpenTaskDetails={(id) => onOpenTaskDetails?.(id)}
      />

      {/* Tap-to-open Floating Item Popover */}
      <SpongyFocalHUD
        visible={popoverOpen && Boolean(selectedPopoverSlot)}
        onClose={() => {
          setPopoverOpen(false);
          setSelectedSlotId(null);
        }}
        geometry={geometry}
        slot={selectedPopoverSlot}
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
        onVoiceLog={async () => {
          const started = await spongy.startVoiceCapture();
          if (started) setRecordingOverlayOpen(true);
        }}
        onResolveGap={(resolution) =>
          spongy.mutations.resolveMorningGap({
            userId,
            dayKey: selectedDayKey,
            resolution,
          })
        }
        onEditLog={(log) => setEditingLog(log)}
        onActivateLog={(log) => spongy.activateLog(log._id)}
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
        onConfirmAutoDone={(todoId) =>
          spongy.mutations.confirmAutoCompleted({
            userId,
            todoId,
            nowMs: Date.now(),
          })
        }
        onCatchUpLog30m={handleCatchUpLog30m}
        onCatchUpLater={handleCatchUpLater}
        onCatchUpTomorrow={handleCatchUpTomorrow}
        onQuickLogHour={handleQuickLogHour}
        onChangeLogBucket={handleChangeLogBucket}
        onStartTaskFocus={handleStartTaskFocus}
        onPauseTask={handlePauseTaskFocus}
        onCompleteTask={handleCompleteTask}
        onShiftTask={(todo, deltaMinutes) => {
          if (!todo?._id) return;
          const baseMs =
            typeof todo.dueDate === 'number' && todo.dueDate > 0
              ? todo.dueDate
              : getServerNow();
          const nextMs = baseMs + deltaMinutes * 60000;
          spongy.mutations.updateTodo({
            id: todo._id,
            dueDate: nextMs,
            date: nextMs,
          });
        }}
        onOpenTaskDetails={onOpenTaskDetails}
        onOpenChat={() => setChatOpen(true)}
      />

      {/* Layer 2: 3 Specialist Bots Arc (Tap: Filter/Spin | Hold: Smooth Widget) */}
      <SpongyOrbitalBots
        geometry={geometry}
        userId={userId}
        dayKey={selectedDayKey}
        isArabic={isArabic}
        botInsights={spongy.botInsights}
        streakRhythm={spongy.streakRhythm}
        activeBotFilter={null}
        focusedBots={[]}
        expandedBot={expandedBot}
        onTapBot={handleTapBot}
        onLongPressBot={handleTapBot}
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

      {/* Layer 1: Concentric Corner Spongy Hub (Tap chat / Hold voice) — hidden while the voice overlay takes over */}
      {!(recordingOverlayOpen && (spongy.recorder.isRecording || spongy.isProcessing)) && (
      <SpongyCornerDock
        isRecording={spongy.recorder.isRecording}
        isProcessing={spongy.isProcessing}
        duration={spongy.recorder.duration}
        queuedCount={spongy.offlineQueue.queuedItems.length}
        isArabic={isArabic}
        bottomOffset={geometry.dockHeight}
        size={geometry.spongySize}
        onTapChat={() => setChatOpen(true)}
        onHoldVoice={async () => {
          const started = await spongy.startVoiceCapture();
          if (started) setRecordingOverlayOpen(true);
        }}
      />
      )}

      <SpongyRecordingOverlay
        visible={recordingOverlayOpen}
        isRecording={spongy.recorder.isRecording}
        isPaused={spongy.recorder.isPaused}
        isProcessing={spongy.isProcessing || (recordingOverlayOpen && !spongy.recorder.isRecording)}
        duration={spongy.recorder.duration}
        audioLevelShared={spongy.recorder.audioLevelShared}
        isArabic={isArabic}
        onPauseToggle={() => {
          if (spongy.recorder.isPaused) spongy.recorder.resumeRecording();
          else spongy.recorder.pauseRecording();
        }}
        onCancel={async () => {
          await spongy.cancelVoiceCapture();
          setRevisingPlanMsgId(null);
          setRecordingOverlayOpen(false);
        }}
        onSend={async () => {
          const revId = revisingPlanMsgId;
          setRevisingPlanMsgId(null);
          let res: any;
          try {
            res = await spongy.stopAndSendVoiceCapture({
              previewMode: true,
              ...(revId ? { revisingMessageId: revId } : {}),
            });
          } finally {
            setRecordingOverlayOpen(false);
          }
          if (shouldOpenChatAfterVoice(res, Boolean(revId))) {
            if (openChatTimerRef.current) clearTimeout(openChatTimerRef.current);
            openChatTimerRef.current = setTimeout(() => {
              setChatOpen(true);
            }, 300);
          }
        }}
      />

      {/* Modals & Drawers (mounted only when visible) */}
      {showIntro && (
        <SpongyIntroModal
          visible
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
      )}

      {memoryOpen && (
        <SpongyMemorySheet
          visible
          onClose={() => setMemoryOpen(false)}
          memories={snapshot?.memories || []}
          userId={userId}
          isArabic={isArabic}
          onUpsert={spongy.mutations.upsertMemory}
          onDelete={(id) => spongy.mutations.deleteMemory({ id })}
        />
      )}

      {editingLog && (
        <ActivityLogEditModal
          log={editingLog}
          onClose={() => setEditingLog(null)}
          isArabic={isArabic}
          onSave={(patch) => spongy.mutations.updateActivityLog(patch)}
          onDelete={(id) => spongy.softDeleteWithUndo(id)}
          onMakeActive={(log) => spongy.activateLog(log._id)}
        />
      )}

      {chatOpen && (
        <SpongyChatDrawer
          visible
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
          todoStatusById={todoStatusById}
          todosById={todosById}
          hasTodosLoaded={todos !== undefined}
          onCompleteReceiptTarget={(item, todo) => {
            if (!item?.targetId) return;
            const matched = todo ?? todosById[String(item.targetId)];
            if (matched) {
              handleCompleteTask(matched);
            } else {
              spongy.mutations.updateTodoStatus({
                id: item.targetId,
                status: 'done',
              });
            }
          }}
          onConfirmPlan={async (messageId, actions) => {
            await spongy.confirmPendingPlan(messageId, actions);
          }}
          onCancelPlan={async (messageId) => {
            await spongy.cancelPendingPlan(messageId);
          }}
          onRevisePlanByVoice={async (messageId) => {
            setChatOpen(false);
            setRevisingPlanMsgId(messageId);
            const started = await spongy.startVoiceCapture();
            if (started) setRecordingOverlayOpen(true);
            else setRevisingPlanMsgId(null);
          }}
          onRevisePlanByText={async (messageId, editedTranscript) => {
            await spongy.sendTextCapture(editedTranscript, {
              previewMode: true,
              revisingMessageId: messageId,
            });
          }}
          onActivateReceiptTarget={(item) => {
            if (!item?.targetId) return;
            if (item.kind === 'activity_log') {
              spongy.activateLog(item.targetId);
            } else if (item.kind === 'todo_created') {
              const matched = (todos || []).find((t) => String(t._id) === String(item.targetId));
              if (matched) {
                if (matched.status === 'in_progress' || matched.status === 'done') return;
                handleStartTaskFocus(matched);
              } else {
                clearPendingOverlay(String(item.targetId));
                spongy.mutations.startTimer({ id: item.targetId });
              }
            }
          }}
          onResolveOverlap={(messageId, newLogId, existingLogId, mode) =>
            spongy.mutations.resolveOverlap({
              messageId,
              newLogId,
              existingLogId,
              mode,
            })
          }
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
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
  jumpNowChip: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    zIndex: 28,
  },
  jumpNowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  jumpNowText: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
