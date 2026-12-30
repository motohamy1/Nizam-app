import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { View,
  Switch,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Modal,
  TextInput,
  Platform,
  Dimensions,
  useWindowDimensions,
  PanResponder, type ScrollViewInstance } from 'react-native';
import { Alert } from '@/utils/appAlert';
import { KeyboardModalSheet } from '@/components/keyboard';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Id } from '@/convex/_generated/dataModel';
import useTheme from '@/hooks/useTheme';
import LivePress from '@/components/LivePress';
import Reanimated, { FadeInDown, FadeIn, FadeOut } from 'react-native-reanimated';
import { BentoTimeline, BentoItem } from '@/components/timeline/BentoTimeline';
import * as Haptics from 'expo-haptics';
import { TaskBlockParticles, TaskBlockTimer } from '@/components/TimelineTaskTimer';
import { isExplicitClockTime } from '@/utils/timerActions';
import {
  computeTaskTimelineSlices,
  type TaskTimelineGroup,
  type TaskTimelineModel,
} from '@/utils/taskTimeline';
import { getServerNow } from '@/utils/offlineStorage';
import { scheduleTimerCompletion } from '@/utils/notifications';
import {
  DayWindow,
  DEFAULT_DAY_WINDOW,
  formatClock,
  normalizeDayWindow,
  offsetInWindow,
  offsetInWindowFromTimestamp,
  resolveAnchorTimestamp,
  resolveFlexDayWindow,
  windowStartTimestamp,
} from '@/utils/dayWindow';

import {
  PrayerTimeItem,
  calculateLocalPrayerTimes,
  getDynamicPrayerTimes,
  getUserLocationConfig
} from '@/utils/prayerTimes';
import { getPrayerKeyFromTitle, isPrayerTitle } from '@/utils/prayerHelpers';
import type { SpongyActivityLog } from '@/hooks/useSpongyOrchestrator';
import { BUCKET_META, bucketColor, formatDurationCompact } from '@/components/spongy/spongyTheme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const DRAG_SNAP_MINUTES = 15;
const MIN_LONG_PRESS_MS = 350;

export interface DayTimelineItem {
  id: string;
  source: 'todo' | 'plannerItem' | 'prayer' | 'activityLog';
  rawItem?: any;
  title: string;
  subtitle?: string;
  kind: 'meeting' | 'appointment' | 'checklist' | 'bullet' | 'prayer' | 'task' | 'planned_focus' | 'reactive_work' | 'rest' | 'drift';
  timeHour: number; // 0..23
  timeMinute: number; // 0..59
  durationMinutes: number;
  startOffsetMin: number; // minutes since the user's day started
  isCompleted: boolean;
  startTimeMs?: number;
  endTimeMs?: number;
  hasDuration?: boolean;
  isPoint?: boolean;
  isCountUp?: boolean;
  color?: string;
  icon?: string;
  location?: string;
  meetingLink?: string;
  bucketLabel?: string;
  carveOutCount?: number;
  isParallel?: boolean;
  timelineModel?: TaskTimelineModel;
  timelineGroup?: TaskTimelineGroup;
  expectedEndMs?: number;
}

interface DayTimelineScheduleProps {
  year: number;
  month: number;
  day: number;
  selectedDateTs: number;
  tasks: any[];
  checklistItems: any[];
  bulletItems: any[];
  toggleItems: any[];
  isArabic: boolean;
  t: any;
  onToggleTodo: (todoId: Id<'todos'>, currentStatus?: string) => void;
  onTogglePlannerItem: (itemId: Id<'categoryItems'>, isCompleted?: boolean) => void;
  onDeleteTodo: (todoId: Id<'todos'>) => void;
  onDeletePlannerItem: (itemId: Id<'categoryItems'>) => void;
  onAddTodo: (payload: any) => Promise<any>;
  onAddPlannerItem: (payload: any) => Promise<any>;
  onOpenTaskDetails?: (todoId: Id<'todos'>) => void;
  /** The user's own day. Defaults to 4 AM for 20 hours. */
  dayWindow?: DayWindow;
  onChangeDayWindow?: (next: DayWindow) => void;
  /** Prayer times are opt-in; off unless the user turns them on. */
  showPrayers?: boolean;
  onChangeShowPrayers?: (next: boolean) => void;
  /** 'view' renders at full height with no inner scroll; long-press creates. */
  mode?: 'edit' | 'view';
  /** 'bento' renders proportional cards; 'classic' keeps the hour grid with drag-select. */
  variant?: 'bento' | 'classic';
  title?: string;
  onRunTask?: (task: any) => void;
  onPauseTask?: (task: any) => void;
  /** Reports the y position of the NOW line inside this component, once. */
  onNowOffset?: (y: number) => void;
  /** Unified activityLogs from Spongy (planned_focus, reactive_work, rest, drift). */
  activityLogs?: SpongyActivityLog[];
  /** Item id (todo or activityLog) to pulse/highlight after orchestration. */
  highlightedItemId?: string | null;
  /** Called when user taps a logged activity block or fuzzy pill. */
  onPressActivityLog?: (log: SpongyActivityLog) => void;
  /** Called when user toggles completion on a logged activity block. */
  onToggleActivityLog?: (log: SpongyActivityLog, nextCompleted: boolean) => void;
  /** Optional long-press delete for activity logs. */
  onDeleteActivityLog?: (id: string) => void;
  /** Called when user long-presses and drags a planned task or timed log to a new start time. */
  onMoveItem?: (item: DayTimelineItem, newStartMs: number) => Promise<void> | void;
  /** Locks parent vertical scroll during card drag-and-drop. */
  onDragLockChange?: (locked: boolean) => void;
}

interface UnscheduledEntry {
  id: string;
  source: 'todo' | 'plannerItem';
  rawItem: any;
  title: string;
  done: boolean;
  kind: DayTimelineItem['kind'];
}

const KIND_CONFIG: Record<string, { labelEn: string; labelAr: string; icon: string; defaultColor: string }> = {
  meeting: { labelEn: 'Meeting', labelAr: 'اجتماع', icon: 'videocam', defaultColor: '#38BDF8' },
  appointment: { labelEn: 'Appointment', labelAr: 'موعد', icon: 'calendar', defaultColor: '#F59E0B' },
  task: { labelEn: 'Task', labelAr: 'مهمة', icon: 'checkbox-outline', defaultColor: '#10B981' },
  checklist: { labelEn: 'Checklist', labelAr: 'قائمة', icon: 'list', defaultColor: '#06B6D4' },
  bullet: { labelEn: 'Bullet Note', labelAr: 'ملاحظة', icon: 'document-text', defaultColor: '#8B5CF6' },
  prayer: { labelEn: 'Prayer', labelAr: 'صلاة', icon: 'sparkles', defaultColor: '#A78BFA' },
  planned_focus: { labelEn: 'Focus', labelAr: 'تركيز', icon: 'flash-outline', defaultColor: '#84CC16' },
  reactive_work: { labelEn: 'Reactive', labelAr: 'تفاعلي', icon: 'call-outline', defaultColor: '#F59E0B' },
  rest: { labelEn: 'Rest', labelAr: 'راحة', icon: 'cafe-outline', defaultColor: '#14B8A6' },
  drift: { labelEn: 'Drift', labelAr: 'تشتت', icon: 'hourglass-outline', defaultColor: '#FB7185' },
};

const DETAILED_HOUR_HEIGHT = 120;

const DURATION_PRESETS = [15, 30, 45, 60, 90, 120];

const KIND_ORDER = ['task', 'meeting', 'appointment', 'checklist', 'bullet'] as const;
type ScheduleKind = (typeof KIND_ORDER)[number];

export const DayTimelineSchedule: React.FC<DayTimelineScheduleProps> = ({
  year,
  month,
  day,
  selectedDateTs,
  tasks,
  checklistItems,
  bulletItems,
  toggleItems,
  isArabic,
  t,
  onToggleTodo,
  onTogglePlannerItem,
  onDeleteTodo,
  onDeletePlannerItem,
  onAddTodo,
  onAddPlannerItem,
  onOpenTaskDetails,
  dayWindow,
  onChangeDayWindow,
  showPrayers = false,
  onChangeShowPrayers,
  mode = 'edit',
  variant = 'classic',
  title,
  onRunTask,
  onPauseTask,
  onNowOffset,
  activityLogs = [],
  highlightedItemId,
  onPressActivityLog,
  onToggleActivityLog,
  onDeleteActivityLog,
  onMoveItem,
  onDragLockChange,
}) => {
  const { colors, isDarkMode } = useTheme();
  const baseWin = dayWindow ?? DEFAULT_DAY_WINDOW;
  const baseStartMin = baseWin.startMinutes;
  const baseTotalMinutes = baseWin.lengthMinutes;
  const isView = mode === 'view';
  const { height: screenHeight } = useWindowDimensions();
  const timelineScrollRef = useRef<ScrollViewInstance>(null);

  // Auto-flex top boundary earlier when calendar Day D contains items logged
  // before the configured dayStart (e.g., 3:43 AM on a 7:00 AM day window).
  const flexWindow = useMemo(() => {
    const candidateTimestamps: Array<number | null | undefined> = [];
    for (const todo of tasks) {
      const hasExactDue = isExplicitClockTime(todo.dueDate);
      if (hasExactDue) {
        candidateTimestamps.push(todo.dueDate);
      } else {
        candidateTimestamps.push(
          resolveAnchorTimestamp({
            dueDate: todo.dueDate,
            timerFirstStartTime: todo.timerFirstStartTime,
            timerStartTime: todo.timerStartTime,
            creationTime: todo._creationTime,
            date: todo.date,
            year,
            month,
            day,
            baseStartMinutes: baseStartMin,
            isExplicitClock: isExplicitClockTime,
          })
        );
      }
    }
    for (const log of activityLogs) {
      if (log.isDeleted) continue;
      if (!showPrayers && isPrayerTitle(log.title)) continue;
      if (
        !log.isFuzzyDuration &&
        typeof log.startTime === 'number' &&
        typeof log.endTime === 'number' &&
        log.endTime > log.startTime
      ) {
        candidateTimestamps.push(log.startTime);
      }
    }
    for (const item of [...checklistItems, ...bulletItems]) {
      candidateTimestamps.push(
        resolveAnchorTimestamp({
          dueDate: item.dueDate,
          creationTime: item._creationTime,
          date: item.date,
          year,
          month,
          day,
          baseStartMinutes: baseStartMin,
          isExplicitClock: isExplicitClockTime,
        })
      );
    }
    return resolveFlexDayWindow(baseWin, year, month, day, candidateTimestamps);
  }, [baseWin, baseStartMin, tasks, activityLogs, checklistItems, bulletItems, showPrayers, year, month, day]);

  const win = flexWindow.window;
  const startMin = win.startMinutes;
  const totalMinutes = win.lengthMinutes;
  const effectiveWindowStartMs = flexWindow.windowStartMs;
  const totalHours = Math.ceil(totalMinutes / 60);

  // Dynamic Prayer Times according to User Location (Egypt/Cairo and global)
  const locationConfig = useMemo(() => getUserLocationConfig(), []);
  const [prayerTimes, setPrayerTimes] = useState<PrayerTimeItem[]>(() =>
    calculateLocalPrayerTimes(year, month, day, locationConfig)
  );

  useEffect(() => {
    if (!showPrayers) return;
    let isMounted = true;
    const local = calculateLocalPrayerTimes(year, month, day, locationConfig);
    setPrayerTimes(local);

    getDynamicPrayerTimes(year, month, day).then((times) => {
      if (isMounted && times && times.length === 5) {
        setPrayerTimes(times);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [year, month, day, locationConfig, showPrayers]);

  const hourHeight = DETAILED_HOUR_HEIGHT;
  const minuteHeight = hourHeight / 60;
  const totalTimelineHeight = totalHours * hourHeight;

  // Modal State for Adding Schedule Item
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedHour, setSelectedHour] = useState<number>(9);
  const [selectedMinute, setSelectedMinute] = useState<number>(0);
  const [isPM, setIsPM] = useState<boolean>(false);
  const [selectedKind, setSelectedKind] = useState<ScheduleKind>('task');
  const [itemTitle, setItemTitle] = useState('');
  const [itemContextText, setItemContextText] = useState('');
  const [itemDuration, setItemDuration] = useState(30);
  const [startImmediately, setStartImmediately] = useState(false);
  // Editable end time — always derived from start + duration, and editing the
  // end time recomputes the duration (the two stay in sync).
  const [endHour, setEndHour] = useState<number>(9);
  const [endMinute, setEndMinute] = useState<number>(30);
  const [endIsPM, setEndIsPM] = useState<boolean>(false);

  // Prayer completion local state
  const [completedPrayers, setCompletedPrayers] = useState<Record<string, boolean>>({});

  const togglePrayer = (prayerKey: string) => {
    setCompletedPrayers((prev) => ({
      ...prev,
      [prayerKey]: !prev[prayerKey],
    }));
  };

  const [currentMinutesFromStart, setCurrentMinutesFromStart] = useState<number | null>(null);
  const [liveClockMs, setLiveClockMs] = useState<number>(() => getServerNow());
  const hasActiveTask = useMemo(
    () => tasks.some((t) => t?.status === 'in_progress' || t?.status === 'paused'),
    [tasks]
  );

  useEffect(() => {
    const updateNow = () => {
      const now = getServerNow();
      setLiveClockMs(now);
      const offset = (now - effectiveWindowStartMs) / 60000;
      if (offset >= 0 && offset <= totalMinutes) {
        setCurrentMinutesFromStart(offset);
      } else {
        setCurrentMinutesFromStart(null);
      }
    };
    updateNow();
    const timer = setInterval(updateNow, hasActiveTask ? 15000 : 60000);
    return () => clearInterval(timer);
  }, [effectiveWindowStartMs, totalMinutes, hasActiveTask]);

  // Build unified chronological timeline items using full timestamps so
  // early-morning Day D items never wrap modulo 24h below current tasks.
  // On the bento timeline, untimed and formerly "Anytime" items are also
  // clock-anchored as point nodes at their creation/start timestamp.
  const { scheduledItems, unscheduledEntries, fuzzyLogs } = useMemo<{
    scheduledItems: DayTimelineItem[];
    unscheduledEntries: UnscheduledEntry[];
    fuzzyLogs: SpongyActivityLog[];
  }>(() => {
    const scheduledItems: DayTimelineItem[] = [];
    const unscheduledEntries: UnscheduledEntry[] = [];
    const fuzzyLogs: SpongyActivityLog[] = [];
    const anchorAllOnTimeline = variant === 'bento';

    const carveOutCountByParent = new Map<string, number>();
    for (const log of activityLogs) {
      if (log.isDeleted || !log.parentEnvelopeId) continue;
      carveOutCountByParent.set(
        log.parentEnvelopeId,
        (carveOutCountByParent.get(log.parentEnvelopeId) || 0) + 1
      );
    }

    const todoById = new Map<string, any>();
    for (const todo of tasks) {
      todoById.set(todo._id, todo);
    }

    const loggedTodoIds = new Set<string>();
    for (const log of activityLogs) {
      if (log.isDeleted) continue;
      if (!showPrayers && isPrayerTitle(log.title)) continue;
      if (log.linkedTodoId && !log.isFuzzyDuration && typeof log.startTime === 'number' && typeof log.endTime === 'number' && log.endTime > log.startTime) {
        loggedTodoIds.add(log.linkedTodoId);
      }
    }

    // 1. Todos & Tasks for this day
    tasks.forEach((todo) => {
      if (loggedTodoIds.has(todo._id) && todo.status === 'done') return;
      const hasExplicitDueTime = isExplicitClockTime(todo.dueDate);
      const anchorMs = resolveAnchorTimestamp({
        dueDate: todo.dueDate,
        timerFirstStartTime: todo.timerFirstStartTime,
        timerStartTime: todo.timerStartTime,
        creationTime: todo._creationTime,
        date: todo.date,
        year,
        month,
        day,
        baseStartMinutes: baseStartMin,
        isExplicitClock: isExplicitClockTime,
      });

      let kind: DayTimelineItem['kind'] = 'task';
      if (todo.type === 'checklist' || todo.type === 'bullet') kind = todo.type;
      else if (todo.meetingLink || todo.type === 'meeting') kind = 'meeting';
      else if (todo.location || todo.type === 'appointment' || todo.type === 'reminder') kind = 'appointment';

      const hasCountdownDuration =
        todo.timerDirection !== 'up' &&
        typeof todo.timerDuration === 'number' &&
        todo.timerDuration > 0;
      const isCountUp =
        todo.timerDirection === 'up' ||
        (!hasCountdownDuration &&
          (todo.status === 'in_progress' || todo.status === 'paused'));

      const isUntimedPendingTask =
        (!todo.type || todo.type === 'task') &&
        todo.status === 'not_started' &&
        !hasExplicitDueTime &&
        !hasCountdownDuration &&
        !isCountUp;

      let offset = isUntimedPendingTask
        ? null
        : hasExplicitDueTime || isCountUp || anchorAllOnTimeline
        ? offsetInWindowFromTimestamp(anchorMs, effectiveWindowStartMs, totalMinutes)
        : null;

      if (offset === null && anchorAllOnTimeline && !hasExplicitDueTime && !isUntimedPendingTask) {
        offset = 0;
      }

      if (offset === null) {
        unscheduledEntries.push({
          id: todo._id,
          source: 'todo',
          rawItem: todo,
          title: todo.text || (isArabic ? 'مهمة' : 'Task'),
          done: todo.status === 'done',
          kind,
        });
        return;
      }

      const nowMs = liveClockMs;
      if (hasCountdownDuration || isCountUp) {
        const model = computeTaskTimelineSlices(todo, nowMs, anchorMs);
        if (hasCountdownDuration && model.groups.length > 0) {
          model.groups.forEach((group) => {
            const gOffsetRaw = offsetInWindowFromTimestamp(
              group.startMs,
              effectiveWindowStartMs,
              totalMinutes
            );
            const gOffset = gOffsetRaw ?? (anchorAllOnTimeline ? 0 : offset);
            if (gOffset === null) return;
            const gStartDt = new Date(
              gOffset === 0 && group.startMs < effectiveWindowStartMs
                ? effectiveWindowStartMs
                : group.startMs
            );
            const gDurMin = Math.max(15, (group.endMs - group.startMs) / 60000);
            const partSuffix =
              group.totalParts > 1
                ? ` (${group.partIndex + 1}/${group.totalParts})`
                : '';
            const pauseNote =
              group.pausedBeforeMs && group.pausedBeforeMs > 0
                ? isArabic
                  ? `متوقف ${formatDurationCompact(group.pausedBeforeMs, true)}`
                  : `Paused ${formatDurationCompact(group.pausedBeforeMs, false)}`
                : undefined;

            scheduledItems.push({
              id: group.totalParts > 1 ? `${todo._id}__p${group.partIndex}` : todo._id,
              source: 'todo',
              rawItem: todo,
              title: `${todo.text || 'Untitled Task'}${partSuffix}`,
              subtitle: pauseNote || todo.description || (todo.location ? `📍 ${todo.location}` : undefined),
              kind,
              timeHour: gStartDt.getHours(),
              timeMinute: gStartDt.getMinutes(),
              durationMinutes: gDurMin,
              startOffsetMin: gOffset,
              isCompleted: todo.status === 'done',
              startTimeMs: group.startMs,
              endTimeMs: group.endMs,
              expectedEndMs: model.expectedEndMs,
              hasDuration: true,
              isPoint: false,
              isCountUp: false,
              color: todo.status === 'done' ? '#10B981' : '#16A34A',
              location: todo.location,
              meetingLink: todo.meetingLink,
              timelineModel: model,
              timelineGroup: group,
            });
          });
          return;
        }
        if (isCountUp) {
          if (model.groups.length > 1) {
            model.groups.forEach((group) => {
              const gOffsetRaw = offsetInWindowFromTimestamp(
                group.startMs,
                effectiveWindowStartMs,
                totalMinutes
              );
              const gOffset = gOffsetRaw ?? (anchorAllOnTimeline ? 0 : offset);
              if (gOffset === null) return;
              const gStartDt = new Date(
                gOffset === 0 && group.startMs < effectiveWindowStartMs
                  ? effectiveWindowStartMs
                  : group.startMs
              );
              const gDurMin = Math.max(15, (group.endMs - group.startMs) / 60000);
              const partSuffix = ` (${group.partIndex + 1}/${group.totalParts})`;
              const pauseNote =
                group.pausedBeforeMs && group.pausedBeforeMs > 0
                  ? isArabic
                    ? `متوقف ${formatDurationCompact(group.pausedBeforeMs, true)}`
                    : `Paused ${formatDurationCompact(group.pausedBeforeMs, false)}`
                  : undefined;

              scheduledItems.push({
                id: `${todo._id}__p${group.partIndex}`,
                source: 'todo',
                rawItem: todo,
                title: `${todo.text || 'Untitled Task'}${partSuffix}`,
                subtitle: pauseNote || todo.description || (todo.location ? `📍 ${todo.location}` : undefined),
                kind,
                timeHour: gStartDt.getHours(),
                timeMinute: gStartDt.getMinutes(),
                durationMinutes: gDurMin,
                startOffsetMin: gOffset,
                isCompleted: todo.status === 'done',
                startTimeMs: group.startMs,
                endTimeMs: group.endMs,
                expectedEndMs: model.expectedEndMs,
                hasDuration: true,
                isPoint: false,
                isCountUp: true,
                color: todo.status === 'done' ? '#10B981' : KIND_CONFIG[kind]?.defaultColor || colors.primary,
                location: todo.location,
                meetingLink: todo.meetingLink,
                timelineModel: model,
                timelineGroup: group,
              });
            });
            return;
          }
          const elapsedMin = model.workedMs / 60000;
          const duration = anchorAllOnTimeline ? elapsedMin : Math.max(15, Math.round(elapsedMin || 30));
          const isPoint = anchorAllOnTimeline && elapsedMin < 20;
          const cStartDt = new Date(
            offset === 0 && !hasExplicitDueTime && model.anchorStartMs < effectiveWindowStartMs
              ? effectiveWindowStartMs
              : model.anchorStartMs
          );
          const cOffset =
            offsetInWindowFromTimestamp(model.anchorStartMs, effectiveWindowStartMs, totalMinutes) ??
            offset;
          scheduledItems.push({
            id: todo._id,
            source: 'todo',
            rawItem: todo,
            title: todo.text || 'Untitled Task',
            subtitle: todo.description || (todo.location ? `📍 ${todo.location}` : undefined),
            kind,
            timeHour: cStartDt.getHours(),
            timeMinute: cStartDt.getMinutes(),
            durationMinutes: duration,
            startOffsetMin: cOffset,
            isCompleted: todo.status === 'done',
            startTimeMs: model.anchorStartMs,
            endTimeMs: model.expectedEndMs,
            expectedEndMs: model.expectedEndMs,
            hasDuration: false,
            isPoint,
            isCountUp: true,
            color: todo.status === 'done' ? '#10B981' : KIND_CONFIG[kind]?.defaultColor || colors.primary,
            location: todo.location,
            meetingLink: todo.meetingLink,
            timelineModel: model,
            timelineGroup: model.groups[0],
          });
          return;
        }
      }

      const anchorDt = new Date(offset === 0 && !hasExplicitDueTime && anchorMs < effectiveWindowStartMs ? effectiveWindowStartMs : anchorMs);
      scheduledItems.push({
        id: todo._id,
        source: 'todo',
        rawItem: todo,
        title: todo.text || 'Untitled Task',
        subtitle: todo.description || (todo.location ? `📍 ${todo.location}` : undefined),
        kind,
        timeHour: anchorDt.getHours(),
        timeMinute: anchorDt.getMinutes(),
        durationMinutes: anchorAllOnTimeline ? 0 : 30,
        startOffsetMin: offset,
        isCompleted: todo.status === 'done',
        startTimeMs: anchorDt.getTime(),
        endTimeMs: undefined,
        hasDuration: false,
        isPoint: anchorAllOnTimeline,
        isCountUp: false,
        color: todo.status === 'done' ? '#10B981' : KIND_CONFIG[kind]?.defaultColor || colors.primary,
        location: todo.location,
        meetingLink: todo.meetingLink,
      });
    });

    // 2. Spongy Unified Activity Logs (timed -> grid, fuzzy -> flexible logged strip)
    activityLogs.forEach((log) => {
      if (log.isDeleted) return;
      const isPrayerLog = isPrayerTitle(log.title);
      if (isPrayerLog && !showPrayers) return;
      const hasExactRange =
        !log.isFuzzyDuration &&
        typeof log.startTime === 'number' &&
        typeof log.endTime === 'number' &&
        log.endTime > log.startTime;

      if (!hasExactRange) {
        fuzzyLogs.push(log);
        return;
      }

      const startDt = new Date(log.startTime!);
      const offset = offsetInWindowFromTimestamp(
        log.startTime!,
        effectiveWindowStartMs,
        totalMinutes
      );

      if (offset === null) {
        fuzzyLogs.push(log);
        return;
      }

      const durMins = Math.max(15, Math.round((log.endTime! - log.startTime!) / 60000));
      const bMeta = BUCKET_META[log.bucket];
      const bCol = bucketColor(log.bucket, isDarkMode);
      const carveOuts = carveOutCountByParent.get(log._id) || 0;
      const linkedTodo = log.linkedTodoId ? todoById.get(log.linkedTodoId) : undefined;
      const logCompleted = linkedTodo
        ? linkedTodo.status === 'done'
        : typeof log.isCompleted === 'boolean'
        ? log.isCompleted
        : Boolean(log.autoCompletedAt) ||
          log.source === 'timer' ||
          (typeof log.endTime === 'number' && log.endTime <= liveClockMs);

      scheduledItems.push({
        id: log._id,
        source: 'activityLog',
        rawItem: log,
        title: log.title,
        subtitle: log.source === 'voice'
          ? (isArabic ? 'مسجّل صوتياً · اضغط للتعديل' : 'Voice logged · Tap to edit')
          : log.source === 'chat'
          ? (isArabic ? 'مسجّل عبر سبونجي' : 'Logged by Spongy')
          : undefined,
        kind: isPrayerLog ? 'prayer' : log.bucket,
        timeHour: startDt.getHours(),
        timeMinute: startDt.getMinutes(),
        durationMinutes: durMins,
        startOffsetMin: offset,
        isCompleted: logCompleted,
        startTimeMs: log.startTime,
        endTimeMs: log.endTime,
        hasDuration: true,
        isPoint: false,
        color: bCol,
        bucketLabel: isArabic ? bMeta.labelAr : bMeta.labelEn,
        carveOutCount: carveOuts,
        isParallel: Boolean(log.parallelLaneGroupId),
      });
    });

    // 3. Planner items (checklists & bullet notes): on bento timeline, untimed
    // items are anchored as point nodes at their creation/anchor time just like
    // tasks; classic mode retains the unscheduled lane.
    [...checklistItems.map((i) => ({ i, kind: 'checklist' as const })), ...bulletItems.map((i) => ({ i, kind: 'bullet' as const }))].forEach(({ i, kind }) => {
      const hasExplicitDueTime = isExplicitClockTime(i.dueDate);
      const anchorMs = resolveAnchorTimestamp({
        dueDate: i.dueDate,
        creationTime: i._creationTime,
        date: i.date,
        year,
        month,
        day,
        baseStartMinutes: baseStartMin,
        isExplicitClock: isExplicitClockTime,
      });
      let offset =
        hasExplicitDueTime || anchorAllOnTimeline
          ? offsetInWindowFromTimestamp(anchorMs, effectiveWindowStartMs, totalMinutes)
          : null;

      if (offset === null && anchorAllOnTimeline && !hasExplicitDueTime) {
        offset = 0;
      }

      if (offset !== null) {
        const anchorDt = new Date(offset === 0 && !hasExplicitDueTime && anchorMs < effectiveWindowStartMs ? effectiveWindowStartMs : anchorMs);
        const hasExplicitDuration = typeof i.timerDuration === 'number' && i.timerDuration > 0;
        const duration = hasExplicitDuration
          ? Math.max(15, Math.round(i.timerDuration / 60000))
          : anchorAllOnTimeline
          ? 0
          : 30;
        const kindConf = KIND_CONFIG[kind];
        scheduledItems.push({
          id: i._id,
          source: 'plannerItem',
          rawItem: i,
          title: i.text,
          subtitle: i.content || undefined,
          kind,
          timeHour: anchorDt.getHours(),
          timeMinute: anchorDt.getMinutes(),
          durationMinutes: duration,
          startOffsetMin: offset,
          isCompleted: !!i.isCompleted,
          startTimeMs: anchorDt.getTime(),
          endTimeMs: hasExplicitDuration ? anchorDt.getTime() + i.timerDuration : undefined,
          hasDuration: hasExplicitDuration,
          isPoint: anchorAllOnTimeline && !hasExplicitDuration,
          color: kindConf?.defaultColor || colors.primary,
        });
        return;
      }

      unscheduledEntries.push({
        id: i._id,
        source: 'plannerItem',
        rawItem: i,
        title: i.text,
        done: !!i.isCompleted,
        kind,
      });
    });

    return { scheduledItems, unscheduledEntries, fuzzyLogs };
  }, [tasks, checklistItems, bulletItems, activityLogs, showPrayers, isArabic, isDarkMode, colors.primary, effectiveWindowStartMs, totalMinutes, variant, year, month, day, baseStartMin, liveClockMs]);

  const TOP_OFFSET = 12;

  // Compute collision positions, cluster widths, and columns for timeline items
  const laidOutItems = useMemo(() => {
    // 1. Sort by start time, then by longer duration first
    const sorted = [...scheduledItems].sort((a, b) => {
      const aStart = a.startOffsetMin;
      const bStart = b.startOffsetMin;
      if (aStart !== bStart) return aStart - bStart;
      return b.durationMinutes - a.durationMinutes;
    });

    interface EventNode {
      item: DayTimelineItem;
      startMin: number;
      endMin: number;
      top: number;
      height: number;
      colIndex: number;
      totalCols: number;
    }

    const nodes: EventNode[] = sorted.map((item) => {
      const itemStart = item.startOffsetMin;
      const endMin = itemStart + Math.max(15, item.durationMinutes);
      const top = itemStart * minuteHeight + TOP_OFFSET;
      const height = Math.max(34, item.durationMinutes * minuteHeight - 3);

      return {
        item,
        startMin: itemStart,
        endMin,
        top,
        height,
        colIndex: 0,
        totalCols: 1,
      };
    });

    // 2. Group into overlapping clusters
    const clusters: EventNode[][] = [];
    let currentCluster: EventNode[] = [];
    let currentClusterEnd = -1;

    nodes.forEach((node) => {
      if (currentCluster.length === 0) {
        currentCluster.push(node);
        currentClusterEnd = node.endMin;
      } else {
        if (node.startMin < currentClusterEnd) {
          // Overlaps with current cluster
          currentCluster.push(node);
          currentClusterEnd = Math.max(currentClusterEnd, node.endMin);
        } else {
          // New cluster
          clusters.push(currentCluster);
          currentCluster = [node];
          currentClusterEnd = node.endMin;
        }
      }
    });
    if (currentCluster.length > 0) {
      clusters.push(currentCluster);
    }

    // 3. For each cluster, assign columns greedily & compute total columns
    clusters.forEach((cluster) => {
      const colEndTimes: number[] = [];

      cluster.forEach((node) => {
        let assignedCol = -1;
        for (let c = 0; c < colEndTimes.length; c++) {
          if (node.startMin >= colEndTimes[c]) {
            assignedCol = c;
            colEndTimes[c] = node.endMin;
            break;
          }
        }
        if (assignedCol === -1) {
          assignedCol = colEndTimes.length;
          colEndTimes.push(node.endMin);
        }
        node.colIndex = assignedCol;
      });

      const totalCols = Math.max(1, colEndTimes.length);
      cluster.forEach((node) => {
        node.totalCols = totalCols;
      });
    });

    return nodes.map((node) => ({
      ...node.item,
      top: node.top,
      height: node.height,
      colIndex: node.colIndex,
      totalCols: node.totalCols,
    }));
  }, [scheduledItems, minuteHeight]);

  const to24 = (h: number, pm: boolean) => {
    let h24 = h;
    if (pm && h24 < 12) h24 += 12;
    if (!pm && h24 === 12) h24 = 0;
    return h24;
  };

  // Recompute the editable end time from a start (12h parts) + duration.
  const recomputeEnd = (h12: number, minute: number, pm: boolean, dur: number) => {
    const start24 = to24(h12, pm);
    const endTotal = start24 * 60 + Math.max(15, Math.round(dur));
    const endH24 = Math.floor(endTotal / 60) % 24;
    setEndHour(endH24 % 12 === 0 ? 12 : endH24 % 12);
    setEndMinute(endTotal % 60);
    setEndIsPM(endH24 >= 12);
  };

  // Editing the end time directly writes back into the duration. An end at or
  // before the start clamps to the 15-minute minimum (end snaps to start+15).
  const applyEndTime = (h12: number, minute: number, pm: boolean) => {
    const start24 = to24(selectedHour, isPM);
    const end24 = to24(h12, pm);
    const dur = end24 * 60 + minute - start24 * 60;
    if (dur < 15) {
      setItemDuration(15);
      recomputeEnd(selectedHour, selectedMinute, isPM, 15);
      return;
    }
    setItemDuration(dur);
    setEndHour(h12);
    setEndMinute(minute);
    setEndIsPM(pm);
  };

  const openAddAtTime = (hour: number, minute: number = 0, durationMin?: number) => {
    const clampedHour = ((Math.floor(hour) % 24) + 24) % 24;
    const h12 = clampedHour % 12 === 0 ? 12 : clampedHour % 12;
    const dur = durationMin && durationMin > 0 ? durationMin : 30;
    setSelectedHour(h12);
    setSelectedMinute(minute);
    setIsPM(clampedHour >= 12);
    setItemTitle('');
    setItemContextText('');
    setItemDuration(dur);
    setStartImmediately(false);
    setSelectedKind('task');
    recomputeEnd(h12, minute, clampedHour >= 12, dur);
    setModalVisible(true);
  };

  // ─── Google-Calendar-style press-and-hold drag selection ───────────────────
  // Long-press an empty slot → a selection stub appears; keep the finger down
  // and drag up/down to grow it (snapped to 15-min steps). Release → the add
  // modal opens prefilled with the dragged start time and duration. Regular
  // scrolls are untouched: the pan responder only claims the gesture once a
  // selection is active.
  const [dragSel, setDragSel] = useState<{ startMin: number; endMin: number } | null>(null);
  const dragSelRef = useRef<{ startMin: number; endMin: number } | null>(null);
  // True once the pan responder has claimed the gesture (i.e. the user is
  // actually dragging). Distinguishes "long-pressed then released" from
  // "long-pressed then dragged" so the slot's press-out handler doesn't
  // double-open the modal after a finished drag.
  const dragClaimedRef = useRef(false);
  const minuteHeightRef = useRef(minuteHeight);
  minuteHeightRef.current = minuteHeight;
  const windowRef = useRef({ startMin, totalMinutes });
  windowRef.current = { startMin, totalMinutes };

  const startDrag = useCallback((startMin: number) => {
    dragSelRef.current = { startMin, endMin: startMin + DRAG_SNAP_MINUTES };
    dragClaimedRef.current = false;
    setDragSel({ ...dragSelRef.current });
  }, []);

  const clearDrag = useCallback(() => {
    dragSelRef.current = null;
    dragClaimedRef.current = false;
    setDragSel(null);
  }, []);

  const finishDrag = useCallback(() => {
    const sel = dragSelRef.current;
    clearDrag();
    if (!sel) return;
    const start = Math.min(sel.startMin, sel.endMin);
    const end = Math.max(sel.startMin, sel.endMin);
    const dur = end - start;
    if (dur < DRAG_SNAP_MINUTES) {
      // Plain long-press without a drag → quick add at that half-hour slot.
      openAddAtTime(Math.floor(start / 60), start % 60);
      return;
    }
    openAddAtTime(Math.floor(start / 60) % 24, start % 60, dur);
  }, [clearDrag]);

  const finishDragRef = useRef(finishDrag);
  finishDragRef.current = finishDrag;
  const clearDragRef = useRef(clearDrag);
  clearDragRef.current = clearDrag;

  const timelinePanHandlers = useMemo(() => {
    const pr = PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      // Only claim the gesture while an active selection exists — normal
      // scrolling and taps fall through to the ScrollView / slots untouched.
      onMoveShouldSetPanResponderCapture: () => dragSelRef.current !== null,
      onMoveShouldSetPanResponder: () => dragSelRef.current !== null,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        dragClaimedRef.current = true;
      },
      onPanResponderMove: (_, g) => {
        const sel = dragSelRef.current;
        if (!sel) return;
        const rawEnd = sel.startMin + g.dy / minuteHeightRef.current;
        const snapped = Math.round(rawEnd / DRAG_SNAP_MINUTES) * DRAG_SNAP_MINUTES;
        const { startMin: ws, totalMinutes: wl } = windowRef.current;
        const clamped = Math.max(ws, Math.min(ws + wl, snapped));
        // Re-render only when the snapped value actually changes.
        if (clamped !== sel.endMin) {
          dragSelRef.current = { ...sel, endMin: clamped };
          setDragSel({ ...dragSelRef.current });
        }
      },
      onPanResponderRelease: () => {
        finishDragRef.current();
      },
      onPanResponderTerminate: () => {
        clearDragRef.current();
      },
    });
    return pr.panHandlers;
  }, []);

  const handleSaveItem = async () => {
    if (!itemTitle.trim()) return;

    let h24 = selectedHour;
    if (isPM && h24 < 12) h24 += 12;
    if (!isPM && h24 === 12) h24 = 0;

    // Clock times earlier than the day's start belong to the part of the
    // user's day that runs past midnight.
    const dayShift = h24 * 60 + selectedMinute < startMin ? 1 : 0;
    const targetDate = new Date(year, month, day + dayShift, h24, selectedMinute).getTime();

    if (selectedKind === 'bullet' || selectedKind === 'checklist') {
      await onAddPlannerItem({
        text: itemTitle.trim(),
        content: itemContextText.trim() || undefined,
        listType: selectedKind,
        date: selectedDateTs,
        dueDate: targetDate,
        timerDuration: itemDuration * 60 * 1000,
      });
    } else {
      // Trust the (possibly user-adjusted) duration over the raw end steppers:
      // editing the end time writes back into itemDuration, so they can't
      // disagree here.
      const isStartNow = selectedKind === 'task' && startImmediately;
      const durMs = itemDuration > 0 ? itemDuration * 60 * 1000 : 0;
      const createdId = await onAddTodo({
        text: itemTitle.trim(),
        ...(selectedKind === 'task' && isStartNow ? {} : { dueDate: targetDate }),
        date: selectedDateTs,
        type: selectedKind,
        location: selectedKind === 'appointment' ? itemContextText.trim() || undefined : undefined,
        meetingLink: selectedKind === 'meeting' ? itemContextText.trim() || undefined : undefined,
        description: selectedKind === 'task' ? itemContextText.trim() || undefined : undefined,
        ...(durMs > 0 ? { timerDuration: durMs } : {}),
        timerDirection: isStartNow ? (durMs > 0 ? 'down' : 'up') : undefined,
        status: isStartNow ? 'in_progress' : 'not_started',
        ...(isStartNow ? { timerStartTime: getServerNow() } : {}),
      });
      void createdId;
    }

    setItemTitle('');
    setItemContextText('');
    setStartImmediately(false);
    setModalVisible(false);
  };

  const formatTime12 = (hour: number, minute: number) => {
    const h = hour % 12 === 0 ? 12 : hour % 12;
    const m = minute < 10 ? `0${minute}` : minute;
    const ampm = hour >= 12 ? (isArabic ? 'م' : 'PM') : (isArabic ? 'ص' : 'AM');
    return `${h}:${m} ${ampm}`;
  };

  // Hours of the user's day, counted from its start (values above 23 wrap past midnight).
  const hoursArray = Array.from({ length: totalHours }, (_, i) => Math.floor(startMin / 60) + i);

  const [windowModalVisible, setWindowModalVisible] = useState(false);
  const [draftStartHour, setDraftStartHour] = useState(Math.floor(startMin / 60));
  const [draftLengthHours, setDraftLengthHours] = useState(Math.round(totalMinutes / 60));

  const openWindowModal = () => {
    setDraftStartHour(Math.floor(baseStartMin / 60));
    setDraftLengthHours(Math.round(baseTotalMinutes / 60));
    setWindowModalVisible(true);
  };

  const saveWindow = () => {
    onChangeDayWindow?.(normalizeDayWindow(draftStartHour * 60, draftLengthHours * 60));
    setWindowModalVisible(false);
  };

  const canvasTopRef = useRef<number | null>(null);
  const bentoNowYRef = useRef<number | null>(null);
  const reportedNowRef = useRef(false);
  const reportNow = useCallback(() => {
    if (reportedNowRef.current || !onNowOffset) return;
    if (canvasTopRef.current === null) return;
    if (variant === 'bento') {
      if (bentoNowYRef.current === null) return;
      reportedNowRef.current = true;
      onNowOffset(canvasTopRef.current + bentoNowYRef.current);
      return;
    }
    if (currentMinutesFromStart === null) return;
    reportedNowRef.current = true;
    onNowOffset(canvasTopRef.current + TOP_OFFSET + currentMinutesFromStart * minuteHeight);
  }, [onNowOffset, currentMinutesFromStart, minuteHeight, variant]);
  useEffect(() => {
    reportNow();
  }, [reportNow]);

  const handleBentoNowY = useCallback(
    (y: number) => {
      bentoNowYRef.current = y;
      reportNow();
    },
    [reportNow]
  );

  // Everything with a clock time, prayers included, for the bento board.
  const bentoItems = useMemo<BentoItem[]>(() => {
    const loggedPrayers = scheduledItems.filter((it) => it.kind === 'prayer');
    const prayerItems: BentoItem[] = (showPrayers ? prayerTimes : [])
      .map((prayer) => {
        const offset = offsetInWindow(prayer.hour, prayer.minute, { startMinutes: startMin, lengthMinutes: totalMinutes });
        if (offset === null) return null;
        const startTimeMs = new Date(year, month, day, prayer.hour, prayer.minute).getTime();
        const isDup = loggedPrayers.some(
          (lp) =>
            getPrayerKeyFromTitle(lp.title) === prayer.key ||
            (typeof lp.startTimeMs === 'number' && Math.abs(lp.startTimeMs - startTimeMs) <= 45 * 60000)
        );
        if (isDup) return null;
        return {
          id: `prayer-${prayer.key}`,
          source: 'prayer' as const,
          rawItem: prayer,
          title: isArabic ? prayer.ar : prayer.en,
          kind: 'prayer',
          timeHour: prayer.hour,
          timeMinute: prayer.minute,
          durationMinutes: 20,
          startOffsetMin: offset,
          isCompleted: !!completedPrayers[prayer.key],
          startTimeMs,
          endTimeMs: startTimeMs + 20 * 60000,
          hasDuration: true,
        };
      })
      .filter(Boolean) as BentoItem[];

    // Anchor finished untimed ("fuzzy") logs at their recorded time so they render
    // as floating icon badges over active cards OR inline [icon] title when free.
    const fuzzyOverlayItems: BentoItem[] =
      variant === 'bento'
        ? (fuzzyLogs || [])
            .map((log) => {
              const refMs =
                typeof log.startTime === 'number'
                  ? log.startTime
                  : typeof log._creationTime === 'number'
                  ? log._creationTime
                  : null;
              if (!refMs) return null;
              const off = offsetInWindowFromTimestamp(refMs, effectiveWindowStartMs, totalMinutes);
              if (off === null) return null;
              const dt = new Date(refMs);
              return {
                id: `fuzzy_${log._id}`,
                source: 'activityLog' as const,
                rawItem: log,
                title: log.title,
                subtitle: isArabic ? 'بدون مدة دقيقة' : 'Quick log',
                kind: 'fuzzy_log',
                timeHour: dt.getHours(),
                timeMinute: dt.getMinutes(),
                durationMinutes: 0,
                startOffsetMin: off,
                isCompleted: true,
                startTimeMs: refMs,
                hasDuration: false,
                isPoint: true,
              };
            })
            .filter(Boolean) as BentoItem[]
        : [];

    return [...scheduledItems, ...prayerItems, ...fuzzyOverlayItems];
  }, [scheduledItems, prayerTimes, showPrayers, completedPrayers, fuzzyLogs, variant, effectiveWindowStartMs, isArabic, startMin, totalMinutes, year, month, day]);

  const confirmDeleteItem = (item: BentoItem) => {
    if (item.source === 'prayer') return;
    Alert.alert(isArabic ? 'خيارات' : 'Options', item.title, [
      { text: isArabic ? 'إلغاء' : 'Cancel', style: 'cancel' },
      {
        text: isArabic ? 'حذف' : 'Delete',
        style: 'destructive',
        onPress: () => {
          if (item.source === 'todo') onDeleteTodo(item.rawItem._id);
          else if (item.source === 'activityLog') onDeleteActivityLog?.(item.rawItem._id);
          else onDeletePlannerItem(item.rawItem._id);
        },
      },
    ]);
  };

  const CanvasWrapper: any = isView ? View : ScrollView;
  const canvasWrapperProps = isView
    ? {
        style: [styles.canvasScroll, { height: totalTimelineHeight + TOP_OFFSET + 30, borderColor: colors.border, backgroundColor: isDarkMode ? '#12141A' : '#FAFAFC' }],
      }
    : {
        ref: timelineScrollRef,
        nestedScrollEnabled: true,
        showsVerticalScrollIndicator: false,
        style: [styles.canvasScroll, { maxHeight: 460, borderColor: colors.border, backgroundColor: isDarkMode ? '#12141A' : '#FAFAFC' }],
        contentContainerStyle: { height: totalTimelineHeight + TOP_OFFSET + 30 },
      };

  return (
    <View style={styles.container}>
      {/* ─── Timeline Header (Row 1: Title & + Add Button) ─── */}
      <View style={[styles.headerTopRow, isArabic && { flexDirection: 'row-reverse' }]}>
        <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <View style={[styles.headerIconBadge, { backgroundColor: colors.primary + '18' }]}>
            <Ionicons name="time" size={16} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
              {title || t.daySchedule || (isArabic ? 'جدول اليوم الزمني' : 'Day Schedule')}
            </Text>
            <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>
              {scheduledItems.length + unscheduledEntries.length} {isArabic ? 'حدث مجدول' : 'scheduled events'}
            </Text>
          </View>
        </View>

        {onChangeDayWindow ? (
          <LivePress
            style={[styles.windowChip, { borderColor: colors.border, backgroundColor: colors.surface }]}
            onPress={openWindowModal}
            pressScale={0.95}
          >
            <Ionicons name="sunny-outline" size={13} color={colors.primary} />
            <Text style={[styles.windowChipText, { color: colors.text }]} numberOfLines={1}>
              {totalMinutes >= 1440
                ? isArabic
                  ? `${formatClock(startMin, isArabic)} · ${Math.round(totalMinutes / 60)}س`
                  : `${formatClock(startMin, isArabic)} · ${Math.round(totalMinutes / 60)}h`
                : `${formatClock(startMin, isArabic)} → ${formatClock(startMin + totalMinutes, isArabic)}`}
            </Text>
          </LivePress>
        ) : null}

        {/* Quick Add Button (edit mode only; the view-only timeline creates by long-press) */}
        {!isView ? (
          <LivePress
            style={[styles.addBtn, { backgroundColor: colors.primary }]}
            onPress={() => openAddAtTime(new Date().getHours())}
            pressScale={0.94}
          >
            <Ionicons name="add" size={18} color={colors.primaryText} />
            <Text style={[styles.addBtnText, { color: colors.primaryText }]}>
              {isArabic ? 'إضافة' : 'Add'}
            </Text>
          </LivePress>
        ) : null}
      </View>

      <View style={[styles.headerControlsRow, isArabic && { flexDirection: 'row-reverse' }]}>
        <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}>
          <Ionicons name="finger-print-outline" size={12} color={colors.primary} />
          <Text style={[styles.hintText, { color: colors.textMuted }]} numberOfLines={1}>
            {isView
              ? (isArabic ? 'اضغط مطولاً لإضافة عنصر' : 'Hold to add to your day')
              : (isArabic ? 'اضغط مطولاً واسحب لتحديد فترة' : 'Hold & drag to block a time range')}
          </Text>
        </View>
      </View>

      {/* ─── Flexible Logged Today Strip (fuzzy-duration activityLogs) ─── */}
      {fuzzyLogs.length > 0 && (
        <View
          style={[
            styles.unscheduledBar,
            { backgroundColor: colors.surface, borderColor: colors.border, marginBottom: 6 },
            isArabic && { flexDirection: 'row-reverse' },
          ]}
        >
          <View style={[styles.unscheduledLabelWrap, isArabic && { flexDirection: 'row-reverse' }]}>
            <Ionicons name="sparkles-outline" size={13} color={isDarkMode ? '#DBD4FD' : '#6C38E9'} />
            <Text style={[styles.unscheduledLabelText, { color: colors.text }]}>
              {isArabic ? `سُجّل اليوم (${fuzzyLogs.length})` : `Logged Flexible (${fuzzyLogs.length})`}
            </Text>
          </View>
          <View style={[styles.unscheduledWrap, isArabic && { flexDirection: 'row-reverse' }]}>
            {fuzzyLogs.map((log) => {
              const col = bucketColor(log.bucket, isDarkMode);
              const isHighlighted = highlightedItemId === log._id;
              return (
                <TouchableOpacity
                  key={log._id}
                  activeOpacity={0.82}
                  onPress={() => {
                    Haptics.selectionAsync();
                    onPressActivityLog?.(log);
                  }}
                  style={[
                    styles.unscheduledPill,
                    {
                      backgroundColor: isDarkMode ? '#1E222D' : '#FFFFFF',
                      borderColor: isHighlighted ? '#A78BFA' : col + '70',
                      borderWidth: isHighlighted ? 2 : 1,
                    },
                    isArabic && { flexDirection: 'row-reverse' },
                  ]}
                >
                  <View style={[styles.unscheduledDot, { backgroundColor: col }]} />
                  <Text
                    style={[
                      styles.unscheduledPillText,
                      { color: colors.text },
                      isArabic && { textAlign: 'right' },
                    ]}
                    numberOfLines={1}
                  >
                    {log.title}
                  </Text>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, flexShrink: 0 }}>
                    {formatDurationCompact(log.durationMs || 0, isArabic)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      {/* ─── Unscheduled / All-day Lane (todos with no explicit time) ─── */}
      {variant !== 'bento' && unscheduledEntries.length > 0 && (
        <View
          style={[
            styles.unscheduledBar,
            { backgroundColor: colors.surface, borderColor: colors.border },
            isArabic && { flexDirection: 'row-reverse' },
          ]}
        >
          <View style={[styles.unscheduledLabelWrap, isArabic && { flexDirection: 'row-reverse' }]}>
            <Ionicons name="albums-outline" size={13} color={colors.primary} />
            <Text style={[styles.unscheduledLabelText, { color: colors.text }]}>
              {isArabic ? `بدون وقت (${unscheduledEntries.length})` : `Unscheduled (${unscheduledEntries.length})`}
            </Text>
          </View>
          <View style={[styles.unscheduledWrap, isArabic && { flexDirection: 'row-reverse' }]}>
            {unscheduledEntries.map((entry) => {
              const todo = entry.rawItem;
              const done = entry.done;
              const kind = entry.kind;
              const dotColor = done ? '#10B981' : KIND_CONFIG[kind]?.defaultColor || colors.primary;
              return (
                <View
                  key={entry.id}
                  style={[
                    styles.unscheduledPill,
                    {
                      backgroundColor: done ? (isDarkMode ? '#1E293B' : '#F1F5F9') : isDarkMode ? '#1E222D' : '#FFFFFF',
                      borderColor: done ? colors.border : dotColor + '50',
                    },
                    isArabic && { flexDirection: 'row-reverse' },
                  ]}
                >
                  <LivePress
                    style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}
                    onPress={() => {
                      if (entry.source === 'todo') onOpenTaskDetails?.(todo._id);
                    }}
                    pressScale={0.95}
                  >
                    <View style={[styles.unscheduledDot, { backgroundColor: dotColor }]} />
                    <Text
                      style={[
                        styles.unscheduledPillText,
                        { color: done ? colors.textMuted : colors.text },
                        done && styles.strikeText,
                        isArabic && { textAlign: 'right' },
                      ]}
                      numberOfLines={1}
                    >
                      {entry.title}
                    </Text>
                  </LivePress>
                  {entry.source === 'todo' && entry.kind === 'task' && !done && onRunTask && onPauseTask ? (
                    <TaskBlockTimer
                      task={todo}
                      color={dotColor}
                      compact={true}
                      isArabic={isArabic}
                      onRun={() => onRunTask(todo)}
                      onPause={() => onPauseTask(todo)}
                    />
                  ) : null}
                  <TouchableOpacity
                    style={[
                      styles.eventCheckCircle,
                      {
                        borderColor: done ? '#10B981' : colors.border,
                        backgroundColor: done ? '#10B981' : 'transparent',
                      },
                    ]}
                    onPress={(e) => {
                      e.stopPropagation?.();
                      if (entry.source === 'todo') onToggleTodo(todo._id, todo.status);
                      else onTogglePlannerItem(todo._id, todo.isCompleted);
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    {done && <Ionicons name="checkmark" size={10} color="#FFFFFF" />}
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        </View>
      )}

      {/* ─── Dynamic Zoomable Timeline Canvas ─── */}
      {/* The wrapper owns the drag-to-select gesture; it only claims moves
          while a long-press selection is active, so normal scrolling and taps
          pass straight through to the ScrollView and slot touchables. */}
      {variant === 'bento' ? (
        <View
          onLayout={(e) => {
            canvasTopRef.current = e.nativeEvent.layout.y;
            reportNow();
          }}
        >
          <BentoTimeline
            items={bentoItems}
            unscheduled={unscheduledEntries}
            dayWindow={{ startMinutes: startMin, lengthMinutes: totalMinutes }}
            nowOffsetMin={currentMinutesFromStart}
            nowMs={liveClockMs}
            pxPerHour={hourHeight}
            isArabic={isArabic}
            kindConfig={KIND_CONFIG}
            onOpen={(item) => {
              if (item.source === 'todo' && item.rawItem) onOpenTaskDetails?.(item.rawItem._id);
              else if (item.source === 'activityLog' && item.rawItem) onPressActivityLog?.(item.rawItem);
            }}
            onToggle={(item) => {
              if (item.source === 'todo') onToggleTodo(item.rawItem._id, item.rawItem.status);
              else if (item.source === 'activityLog' && item.rawItem)
                onToggleActivityLog?.(item.rawItem, !item.isCompleted);
              else if (item.source === 'plannerItem') onTogglePlannerItem(item.rawItem._id, item.rawItem.isCompleted);
              else if (item.source === 'prayer' && item.rawItem) togglePrayer(item.rawItem.key);
            }}
            onItemLongPress={confirmDeleteItem}
            onLongPressAt={(minuteOfDay) => openAddAtTime(Math.floor(minuteOfDay / 60), ((minuteOfDay % 60) + 60) % 60)}
            onOpenUnscheduled={(entry) => {
              if (entry.source === 'todo') onOpenTaskDetails?.(entry.rawItem._id);
            }}
            onToggleUnscheduled={(entry) => {
              if (entry.source === 'todo') onToggleTodo(entry.rawItem._id, entry.rawItem.status);
              else onTogglePlannerItem(entry.rawItem._id, entry.rawItem.isCompleted);
            }}
            onRunTask={onRunTask}
            onPauseTask={onPauseTask}
            onNowY={handleBentoNowY}
            onMoveItem={
              onMoveItem
                ? (bItem, newStartMs) => onMoveItem(bItem as unknown as DayTimelineItem, newStartMs)
                : undefined
            }
            onDragLockChange={onDragLockChange}
          />
        </View>
      ) : (
      <View
        style={{ flex: 1 }}
        {...(isView ? {} : timelinePanHandlers)}
        onLayout={(e) => {
          canvasTopRef.current = e.nativeEvent.layout.y;
          reportNow();
        }}
      >
      <CanvasWrapper {...canvasWrapperProps}>
        <View style={[styles.canvasInner, { height: totalTimelineHeight + TOP_OFFSET + 20 }]}>
          {/* 1. Hour Lines & Touchable Slots */}
          {hoursArray.map((h, idx) => {
            const topPos = idx * hourHeight + TOP_OFFSET;
            const isNoon = h === 12;
            const h12 = h % 12 === 0 ? 12 : h % 12;
            const ampm = h >= 12 ? (isArabic ? 'م' : 'PM') : (isArabic ? 'ص' : 'AM');

            return (
              <View key={`hour-${h}`} style={[styles.hourRowWrapper, { top: topPos, height: hourHeight }]}>
                {/* Left Time Label */}
                <View style={[styles.hourLabelCol, isArabic && { alignItems: 'flex-end' }]}>
                  <Text style={[styles.hourLabelText, { color: isNoon ? colors.primary : colors.textMuted }]}>
                    {`${h12} ${ampm}`}
                  </Text>
                </View>

                {/* Right Interactive Hour Grid Track */}
                <View style={styles.hourTrackCol}>
                  {/* Solid Hour Divider Line */}
                  <View style={[styles.hourDividerLine, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]} />

                  {/* Half Hour Divider Line */}
                  <View style={[styles.halfHourDividerLine, { top: hourHeight / 2, backgroundColor: isDarkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }]} />

                  {/* Top Half Slot Touch Target (:00) */}
                  <TouchableOpacity
                    style={[styles.slotTouchTarget, { top: 0, height: hourHeight / 2 }]}
                    onPress={isView ? undefined : () => openAddAtTime(h, 0)}
                    onLongPress={() => {
                      if (isView) {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        openAddAtTime(h, 0);
                      } else {
                        startDrag(h * 60);
                      }
                    }}
                    onPressOut={() => {
                      // Long-press released without dragging → quick add.
                      if (dragSelRef.current && !dragClaimedRef.current) {
                        finishDragRef.current();
                      }
                    }}
                    delayLongPress={MIN_LONG_PRESS_MS}
                    activeOpacity={0.4}
                  />

                  {/* Bottom Half Slot Touch Target (:30) */}
                  <TouchableOpacity
                    style={[styles.slotTouchTarget, { top: hourHeight / 2, height: hourHeight / 2 }]}
                    onPress={isView ? undefined : () => openAddAtTime(h, 30)}
                    onLongPress={() => {
                      if (isView) {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                        openAddAtTime(h, 30);
                      } else {
                        startDrag(h * 60 + 30);
                      }
                    }}
                    onPressOut={() => {
                      if (dragSelRef.current && !dragClaimedRef.current) {
                        finishDragRef.current();
                      }
                    }}
                    delayLongPress={MIN_LONG_PRESS_MS}
                    activeOpacity={0.4}
                  />
                </View>
              </View>
            );
          })}

          {/* 2. Slim Non-Intrusive Floating Prayer Ribbons (Accurate Dynamic Location Times) */}
          {(showPrayers ? prayerTimes : []).map((prayer) => {
            const pStartMin = offsetInWindow(prayer.hour, prayer.minute, { startMinutes: startMin, lengthMinutes: totalMinutes });
            if (pStartMin === null) return null;
            const topPos = pStartMin * minuteHeight + TOP_OFFSET;
            const isDone = !!completedPrayers[prayer.key];

            return (
              <View
                key={`prayer-ribbon-${prayer.key}`}
                style={[
                  styles.prayerRibbonContainer,
                  { top: Math.max(TOP_OFFSET - 8, topPos - 10) },
                  isArabic && { flexDirection: 'row-reverse', right: 54, left: 6 },
                ]}
                pointerEvents="box-none"
              >
                <View style={[styles.prayerLineAccent, { backgroundColor: prayer.color + '60' }]} />
                <View
                  style={[
                    styles.prayerRibbonPill,
                    {
                      backgroundColor: isDone ? (isDarkMode ? '#1E293B' : '#E2E8F0') : (isDarkMode ? '#1E1B4B' : '#EEF2FF'),
                      borderColor: isDone ? colors.border : prayer.color + '80',
                    },
                    isArabic && { flexDirection: 'row-reverse' },
                  ]}
                >
                  <MaterialCommunityIcons
                    name={prayer.icon as any}
                    size={12}
                    color={isDone ? colors.textMuted : prayer.color}
                  />
                  <Text
                    style={[
                      styles.prayerRibbonText,
                      { color: isDone ? colors.textMuted : (isDarkMode ? '#E0E7FF' : '#3730A3') },
                      isDone && styles.strikeText,
                    ]}
                  >
                    {isArabic ? prayer.ar : prayer.en} • {formatTime12(prayer.hour, prayer.minute)}
                  </Text>

                  <TouchableOpacity
                    style={[
                      styles.prayerCheckCircle,
                      {
                        backgroundColor: isDone ? '#10B981' : 'transparent',
                        borderColor: isDone ? '#10B981' : (isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)'),
                      },
                    ]}
                    onPress={() => togglePrayer(prayer.key)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    {isDone && <Ionicons name="checkmark" size={10} color="#FFFFFF" />}
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}

          {/* 3. Live "NOW" Current Time Indicator */}
          {currentMinutesFromStart !== null && (
            <View
              style={[
                styles.nowIndicatorContainer,
                { top: currentMinutesFromStart * minuteHeight + TOP_OFFSET },
                isArabic && { flexDirection: 'row-reverse', right: 54, left: 6 },
              ]}
              pointerEvents="none"
            >
              <View style={[styles.nowDot, { backgroundColor: '#EF4444' }]} />
              <View style={[styles.nowLine, { backgroundColor: '#EF4444' }]} />
              <View style={[styles.nowBadge, { backgroundColor: '#EF4444' }]}>
                <Text style={styles.nowBadgeText}>{t.now || 'NOW'}</Text>
              </View>
            </View>
          )}

          {/* 4. Proportional Duration Event Cards with Multi-Column Overlap Resolution */}
          <View
            style={[
              styles.eventsOverlay,
              isArabic ? { right: 54, left: 6 } : { left: 54, right: 6 },
            ]}
            pointerEvents="box-none"
          >
            {laidOutItems.map((item, idx) => {
              const kindConf = KIND_CONFIG[item.kind] || KIND_CONFIG.task;
              const nodeColor = item.color || kindConf.defaultColor;
              const isDone = item.isCompleted;

              const colWidthPercent = 100 / item.totalCols;
              const offsetPercent = item.colIndex * colWidthPercent;
              const gap = item.totalCols > 1 ? 2 : 0;
              const isCompactCol = item.totalCols >= 2;
              const isTallBlock = item.height >= 54;

              const isLog = item.source === 'activityLog';
              const isHighlighted = Boolean(highlightedItemId && item.id === highlightedItemId);
              const isCountdownCard =
                item.source === 'todo' &&
                item.kind === 'task' &&
                Boolean(item.hasDuration) &&
                Boolean(item.timelineGroup) &&
                !isDone;
              const greenBorder = isDarkMode ? '#4ADE80' : '#16A34A';
              const cardBgColor = isHighlighted
                ? (isDarkMode ? '#2B234A' : '#F3EEFF')
                : isCountdownCard
                ? (isDarkMode ? 'rgba(34, 197, 94, 0.05)' : 'rgba(34, 197, 94, 0.04)')
                : isLog
                ? (isDarkMode ? '#191B26' : '#FBFBFF')
                : isDone
                ? (isDarkMode ? '#1E293B' : '#F1F5F9')
                : (isDarkMode ? '#1E222D' : '#FFFFFF');

              return (
                <Reanimated.View
                  key={item.id}
                  entering={FadeInDown.duration(280).delay(Math.min(idx * 25, 250))}
                  style={[
                    styles.eventCardAbsolute,
                    {
                      top: item.top,
                      height: item.height,
                      backgroundColor: cardBgColor,
                      borderColor: isHighlighted ? '#A78BFA' : isCountdownCard ? greenBorder : (isDone && !isLog ? colors.border : nodeColor + '65'),
                      borderWidth: isHighlighted ? 2 : isCountdownCard ? 1.75 : 1,
                      borderLeftColor: isCountdownCard ? greenBorder : nodeColor,
                      borderLeftWidth: isArabic ? (isHighlighted ? 2 : isCountdownCard ? 1.75 : 1) : (isCompactCol ? 3 : 4),
                      borderRightWidth: isArabic ? (isCompactCol ? 3 : 4) : (isHighlighted ? 2 : isCountdownCard ? 1.75 : 1),
                      borderRightColor: isArabic ? (isCountdownCard ? greenBorder : nodeColor) : (isHighlighted ? '#A78BFA' : isCountdownCard ? greenBorder : nodeColor + '65'),
                      paddingHorizontal: isCompactCol ? 6 : 8,
                      paddingVertical: isTallBlock ? 6 : (isCompactCol ? 3 : 4),
                    },
                    isArabic
                      ? {
                          right: `${offsetPercent}%`,
                          width: `${colWidthPercent - gap}%`,
                        }
                      : {
                          left: `${offsetPercent}%`,
                          width: `${colWidthPercent - gap}%`,
                        },
                  ]}
                >
                  {isCountdownCard && item.timelineGroup && (
                    <View style={StyleSheet.absoluteFill} pointerEvents="none">
                      {(() => {
                        const group = item.timelineGroup!;
                        const span = Math.max(1, group.endMs - group.startMs);
                        return group.slices.map((slice, si) => {
                          if (slice.kind === 'planned_remaining') return null;
                          const topPct = Math.max(0, ((slice.startMs - group.startMs) / span) * 100);
                          const hPct = Math.max(0, ((slice.endMs - slice.startMs) / span) * 100);
                          const isPause = slice.kind === 'pause';
                          return (
                            <View
                              key={`cs_${si}`}
                              style={{
                                position: 'absolute',
                                left: 0,
                                right: 0,
                                top: `${topPct}%`,
                                height: `${hPct}%`,
                                backgroundColor: isPause
                                  ? isDarkMode
                                    ? 'rgba(148, 163, 184, 0.28)'
                                    : 'rgba(100, 116, 139, 0.22)'
                                  : isDarkMode
                                  ? 'rgba(74, 222, 128, 0.28)'
                                  : 'rgba(34, 197, 94, 0.22)',
                                borderTopWidth: isPause ? 1 : 0,
                                borderBottomWidth: isPause ? 1 : slice.isLive ? 2 : 0,
                                borderStyle: isPause ? 'dashed' : 'solid',
                                borderColor: isPause
                                  ? isDarkMode
                                    ? 'rgba(203,213,225,0.5)'
                                    : 'rgba(71,85,105,0.42)'
                                  : greenBorder,
                              }}
                            />
                          );
                        });
                      })()}
                    </View>
                  )}
                  {item.source === 'todo' && item.kind === 'task' && item.rawItem ? (
                    <TaskBlockParticles task={item.rawItem} />
                  ) : null}
                  <LivePress
                    style={[
                      styles.eventCardContent,
                      isTallBlock && { justifyContent: 'flex-start' },
                    ]}
                    onPress={() => {
                      if (item.source === 'activityLog' && item.rawItem && onPressActivityLog) {
                        Haptics.selectionAsync();
                        onPressActivityLog(item.rawItem);
                      } else if (item.source === 'todo' && item.rawItem && onOpenTaskDetails) {
                        onOpenTaskDetails(item.rawItem._id);
                      }
                    }}
                    onLongPress={() => {
                      if (item.source === 'activityLog' && item.rawItem && onDeleteActivityLog) {
                        Alert.alert(
                          isArabic ? 'خيارات السجل' : 'Log Options',
                          item.title,
                          [
                            { text: isArabic ? 'إلغاء' : 'Cancel', style: 'cancel' },
                            { text: isArabic ? 'حذف' : 'Delete', style: 'destructive', onPress: () => onDeleteActivityLog(item.rawItem._id) },
                          ]
                        );
                      } else if (item.source === 'todo') {
                        Alert.alert(
                          isArabic ? 'خيارات' : 'Options',
                          item.title,
                          [
                            { text: isArabic ? 'إلغاء' : 'Cancel', style: 'cancel' },
                            { text: isArabic ? 'حذف' : 'Delete', style: 'destructive', onPress: () => onDeleteTodo(item.rawItem._id) },
                          ]
                        );
                      } else if (item.source === 'plannerItem') {
                        Alert.alert(
                          isArabic ? 'خيارات' : 'Options',
                          item.title,
                          [
                            { text: isArabic ? 'إلغاء' : 'Cancel', style: 'cancel' },
                            { text: isArabic ? 'حذف' : 'Delete', style: 'destructive', onPress: () => onDeletePlannerItem(item.rawItem._id) },
                          ]
                        );
                      }
                    }}
                    pressScale={0.98}
                  >
                    <View style={[styles.eventHeaderRow, isArabic && { flexDirection: 'row-reverse' }, isCompactCol && { alignItems: 'flex-start' }]}>
                      <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: isTallBlock ? 'flex-start' : 'center', gap: isCompactCol ? 4 : 5, flex: 1, minWidth: 0 }}>
                        <View style={[styles.kindDot, { backgroundColor: nodeColor, width: isCompactCol ? 5 : 6, height: isCompactCol ? 5 : 6, marginTop: isTallBlock ? 5 : 0, flexShrink: 0 }]} />
                        <Text
                          style={[
                            styles.eventTitleText,
                            {
                              color: isDone ? colors.textMuted : colors.text,
                              fontSize: isCompactCol ? (item.totalCols >= 3 ? 11 : 11.5) : 12.5,
                              lineHeight: isCompactCol ? 15 : 16,
                            },
                            isDone && styles.strikeText,
                            isArabic && { textAlign: 'right' },
                          ]}
                          numberOfLines={item.height < 46 ? 1 : item.height < 80 ? 2 : 3}
                        >
                          {item.title}
                        </Text>
                      </View>

                      {!isCompactCol ? (
                        <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          <Text style={[styles.eventTimeBadgeText, { color: colors.textMuted, fontSize: 9.5 }]}>
                            {formatTime12(item.timeHour, item.timeMinute)}
                            {` (${item.durationMinutes}m)`}
                          </Text>
                          {item.source === 'todo' && item.kind === 'task' && !isDone && item.rawItem && onRunTask && onPauseTask ? (
                            <TaskBlockTimer
                              task={item.rawItem}
                              color={nodeColor}
                              compact={false}
                              onRun={() => onRunTask(item.rawItem)}
                              onPause={() => onPauseTask(item.rawItem)}
                            />
                          ) : null}
                          {isLog ? (
                            <View style={[styles.miniBadge, { backgroundColor: nodeColor + '28' }]}>
                              <Text style={{ fontSize: 8.5, fontWeight: '800', color: isDarkMode ? nodeColor : '#1E1B35' }}>
                                {item.bucketLabel}
                              </Text>
                            </View>
                          ) : (
                            <TouchableOpacity
                              style={[
                                styles.eventCheckCircle,
                                {
                                  borderColor: isDone ? '#10B981' : colors.border,
                                  backgroundColor: isDone ? '#10B981' : 'transparent',
                                  width: 16,
                                  height: 16,
                                  borderRadius: 8,
                                },
                              ]}
                              onPress={() => {
                                if (item.source === 'todo' && item.rawItem) {
                                  onToggleTodo(item.rawItem._id, item.rawItem.status);
                                } else if (item.source === 'plannerItem' && item.rawItem) {
                                  onTogglePlannerItem(item.rawItem._id, item.rawItem.isCompleted);
                                }
                              }}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                              {isDone && <Ionicons name="checkmark" size={10} color="#FFFFFF" />}
                            </TouchableOpacity>
                          )}
                        </View>
                      ) : !isLog ? (
                        <TouchableOpacity
                          style={[
                            styles.eventCheckCircle,
                            {
                              borderColor: isDone ? '#10B981' : colors.border,
                              backgroundColor: isDone ? '#10B981' : 'transparent',
                              width: 15,
                              height: 15,
                              borderRadius: 7.5,
                              flexShrink: 0,
                              marginLeft: isArabic ? 0 : 4,
                              marginRight: isArabic ? 4 : 0,
                            },
                          ]}
                          onPress={() => {
                            if (item.source === 'todo' && item.rawItem) {
                              onToggleTodo(item.rawItem._id, item.rawItem.status);
                            } else if (item.source === 'plannerItem' && item.rawItem) {
                              onTogglePlannerItem(item.rawItem._id, item.rawItem.isCompleted);
                            }
                          }}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          {isDone && <Ionicons name="checkmark" size={9} color="#FFFFFF" />}
                        </TouchableOpacity>
                      ) : null}
                    </View>

                    {isCompactCol && item.height >= 44 ? (
                      <View style={[styles.eventMetaRow, { flexWrap: 'wrap', marginTop: 4 }, isArabic && { flexDirection: 'row-reverse' }]}>
                        {isLog && item.bucketLabel ? (
                          <View style={[styles.miniBadge, { backgroundColor: nodeColor + '28' }]}>
                            <Text style={{ fontSize: 8.5, fontWeight: '800', color: isDarkMode ? nodeColor : '#1E1B35' }} numberOfLines={1}>
                              {item.bucketLabel}
                            </Text>
                          </View>
                        ) : !isLog ? (
                          <View style={[styles.miniBadge, { backgroundColor: nodeColor + '22' }]}>
                            <Ionicons name={kindConf.icon as any} size={9} color={isDarkMode ? nodeColor : '#1E1B35'} />
                            <Text style={{ fontSize: 8.5, fontWeight: '800', color: isDarkMode ? nodeColor : '#1E1B35' }} numberOfLines={1}>
                              {isArabic ? kindConf.labelAr : kindConf.labelEn}
                            </Text>
                          </View>
                        ) : null}
                        {item.totalCols <= 2 ? (
                          <Text style={[styles.eventTimeBadgeText, { color: colors.textMuted, fontSize: 8.5 }]} numberOfLines={1}>
                            {formatTime12(item.timeHour, item.timeMinute)}
                          </Text>
                        ) : null}
                        {item.source === 'todo' && item.kind === 'task' && !isDone && item.rawItem && onRunTask && onPauseTask ? (
                          <TaskBlockTimer
                            task={item.rawItem}
                            color={nodeColor}
                            compact={true}
                            onRun={() => onRunTask(item.rawItem)}
                            onPause={() => onPauseTask(item.rawItem)}
                          />
                        ) : null}
                      </View>
                    ) : null}

                    {/* Subtitle / Links if height allows */}
                    {!isCompactCol && item.height >= 48 && (!isLog || item.subtitle || item.location || item.meetingLink) ? (
                      <View style={[styles.eventMetaRow, isArabic && { flexDirection: 'row-reverse' }]}>
                        {!isLog ? (
                          <View style={[styles.miniBadge, { backgroundColor: nodeColor + '22' }]}>
                            <Ionicons name={kindConf.icon as any} size={9} color={isDarkMode ? nodeColor : '#1E1B35'} />
                            <Text style={{ fontSize: 8.5, fontWeight: '800', color: isDarkMode ? nodeColor : '#1E1B35' }} numberOfLines={1}>
                              {isArabic ? kindConf.labelAr : kindConf.labelEn}
                            </Text>
                          </View>
                        ) : null}
                        {item.meetingLink ? (
                          <View style={[styles.miniBadge, { backgroundColor: '#38BDF820' }]}>
                            <Ionicons name="videocam-outline" size={10} color="#38BDF8" />
                            <Text style={{ fontSize: 9, fontWeight: '700', color: '#38BDF8' }} numberOfLines={1}>
                              {isArabic ? 'رابط' : 'Link'}
                            </Text>
                          </View>
                        ) : null}
                        {item.location ? (
                          <View style={[styles.miniBadge, { backgroundColor: '#F59E0B20' }]}>
                            <Ionicons name="location-outline" size={10} color="#F59E0B" />
                            <Text style={{ fontSize: 9, fontWeight: '700', color: '#F59E0B' }} numberOfLines={1}>
                              {item.location}
                            </Text>
                          </View>
                        ) : null}
                        {item.subtitle && !item.location && !item.meetingLink ? (
                          <Text style={[styles.eventSubtitleText, { color: colors.textMuted }]} numberOfLines={1}>
                            {item.subtitle}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </LivePress>
                </Reanimated.View>
              );
            })}
          </View>

          {/* 5. Press-and-hold drag selection overlay (Google-Calendar style) */}
          {dragSel && (() => {
            const s = Math.min(dragSel.startMin, dragSel.endMin);
            const e = Math.max(dragSel.startMin, dragSel.endMin);
            const selTop = (s - startMin) * minuteHeight + TOP_OFFSET;
            const selHeight = Math.max(8, (e - s) * minuteHeight);
            return (
              <View
                pointerEvents="none"
                style={[
                  styles.dragSelectionBlock,
                  {
                    top: selTop,
                    height: selHeight,
                    backgroundColor: colors.primary + '26',
                    borderColor: colors.primary,
                  },
                  isArabic ? { right: 54, left: 6 } : { left: 54, right: 6 },
                ]}
              >
                <View style={[styles.dragSelectionLabel, { backgroundColor: colors.primary }, isArabic && { alignSelf: 'flex-end' }]}>
                  <Text style={styles.dragSelectionLabelText} numberOfLines={1}>
                    {formatTime12(Math.floor(s / 60) % 24, s % 60)} – {formatTime12(Math.floor(e / 60) % 24, e % 60)}
                  </Text>
                </View>
              </View>
            );
          })()}
        </View>
      </CanvasWrapper>
      </View>
      )}

      {/* ─── Day window (when this person's day starts and how long it lasts) ─── */}
      <Modal visible={windowModalVisible} transparent animationType="fade" onRequestClose={() => setWindowModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={() => setWindowModalVisible(false)} />
          <View style={[styles.modalCard, { backgroundColor: isDarkMode ? '#1A1C25' : '#FFFFFF', borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.text, marginBottom: 14 }]}>
              {isArabic ? 'يومك' : 'Your day'}
            </Text>
            {([
              { label: isArabic ? 'يبدأ عند' : 'Starts at', value: formatClock(draftStartHour * 60, isArabic), dec: () => setDraftStartHour((h) => (h + 23) % 24), inc: () => setDraftStartHour((h) => (h + 1) % 24) },
              { label: isArabic ? 'يمتد' : 'Lasts', value: `${draftLengthHours}h`, dec: () => setDraftLengthHours((h) => Math.max(4, h - 1)), inc: () => setDraftLengthHours((h) => Math.min(24, h + 1)) },
            ]).map((row) => (
              <View key={row.label} style={styles.windowRow}>
                <Text style={[styles.fieldLabel, { color: colors.textMuted, marginBottom: 0 }]}>{row.label}</Text>
                <View style={styles.windowStepper}>
                  <TouchableOpacity onPress={row.dec} style={[styles.windowStepBtn, { borderColor: colors.border }]}>
                    <Ionicons name="remove" size={16} color={colors.text} />
                  </TouchableOpacity>
                  <Text style={[styles.windowValue, { color: colors.text }]}>{row.value}</Text>
                  <TouchableOpacity onPress={row.inc} style={[styles.windowStepBtn, { borderColor: colors.border }]}>
                    <Ionicons name="add" size={16} color={colors.text} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
            {onChangeShowPrayers ? (
              <View style={[styles.windowRow, { marginTop: 4 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={[styles.fieldLabel, { color: colors.text, marginBottom: 2 }]}>
                    {isArabic ? '🕌 أيقونات أوقات الصلاة' : '🕌 Prayer icons'}
                  </Text>
                  <Text style={[styles.hintText, { color: colors.textMuted }]}>
                    {isArabic
                      ? 'أيقونات صغيرة على الجدول بدون تغيير حجم المهام'
                      : 'Tiny emoji marks on the timeline (no cards)'}
                  </Text>
                </View>
                <Switch
                  value={showPrayers}
                  onValueChange={onChangeShowPrayers}
                  trackColor={{ true: colors.primary, false: colors.border }}
                />
              </View>
            ) : null}
            <Text style={[styles.hintText, { color: colors.textMuted, marginVertical: 8 }]}>
              {draftLengthHours >= 24
                ? isArabic
                  ? `${formatClock(draftStartHour * 60, isArabic)} · ${draftLengthHours}س (يوم كامل)`
                  : `${formatClock(draftStartHour * 60, isArabic)} · ${draftLengthHours}h (full day)`
                : `${formatClock(draftStartHour * 60, isArabic)} → ${formatClock(draftStartHour * 60 + draftLengthHours * 60, isArabic)}`}
            </Text>
            <LivePress style={[styles.addBtn, { backgroundColor: colors.primary, justifyContent: 'center' }]} onPress={saveWindow} pressScale={0.96}>
              <Text style={[styles.addBtnText, { color: colors.primaryText }]}>{isArabic ? 'حفظ' : 'Save'}</Text>
            </LivePress>
          </View>
        </View>
      </Modal>

      {/* ─── Polished Add to Schedule Modal ─── */}
      <KeyboardModalSheet
        variant="dialog"
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        backdropColor="rgba(0, 0, 0, 0.65)"
        horizontalPadding={20}
      >
        <View
          style={[
            styles.modalCard,
            {
              backgroundColor: isDarkMode ? '#1B1E28' : '#FFFFFF',
              borderColor: colors.border,
              width: '100%',
              maxHeight: '100%',
              flexShrink: 1,
            },
          ]}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 10 }}
          >
              {/* Header */}
              <View style={[styles.modalHeader, isArabic && { flexDirection: 'row-reverse' }]}>
                <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                  <View style={[styles.modalIconWrap, { backgroundColor: colors.primary + '18' }]}>
                    <Ionicons name="calendar" size={18} color={colors.primary} />
                  </View>
                  <Text style={[styles.modalTitle, { color: colors.text }]}>
                    {t.addScheduleItem || (isArabic ? 'إضافة إلى الجدول' : 'Add to Schedule')}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setModalVisible(false)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                  <Ionicons name="close" size={22} color={colors.textMuted} />
                </TouchableOpacity>
              </View>

              {/* Polished Horizontal Type Pills Selector */}
              <Text style={[styles.fieldLabel, { color: colors.textMuted }, isArabic && { textAlign: 'right' }]}>
                {isArabic ? 'نوع الحدث:' : 'Event Type:'}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[styles.typePillScroll, isArabic && { flexDirection: 'row-reverse' }]}
              >
                {KIND_ORDER.map((kind) => {
                  const conf = KIND_CONFIG[kind];
                  const isSel = selectedKind === kind;
                  return (
                    <TouchableOpacity
                      key={kind}
                      style={[
                        styles.typePill,
                        {
                          backgroundColor: isSel ? conf.defaultColor + '22' : (isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'),
                          borderColor: isSel ? conf.defaultColor : 'transparent',
                        },
                      ]}
                      onPress={() => setSelectedKind(kind)}
                    >
                      <Ionicons name={conf.icon as any} size={14} color={isSel ? conf.defaultColor : colors.textMuted} />
                      <Text
                        style={[
                          styles.typePillText,
                          { color: isSel ? conf.defaultColor : colors.text },
                        ]}
                      >
                        {isArabic ? conf.labelAr : conf.labelEn}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Title Input */}
              <View style={styles.inputContainer}>
                <TextInput
                  style={[
                    styles.textInput,
                    { backgroundColor: isDarkMode ? '#13151D' : '#F4F5F7', color: colors.text, borderColor: colors.border },
                    isArabic && { textAlign: 'right' },
                  ]}
                  placeholder={isArabic ? 'ماذا تخطط لهذا الوقت؟' : 'Title / Event name...'}
                  placeholderTextColor={colors.textMuted}
                  value={itemTitle}
                  onChangeText={setItemTitle}
                  autoFocus
                />
              </View>

              {/* Contextual Input (Link / Location / Description) */}
              <View style={styles.inputContainer}>
                <TextInput
                  style={[
                    styles.textInput,
                    { backgroundColor: isDarkMode ? '#13151D' : '#F4F5F7', color: colors.text, borderColor: colors.border },
                    isArabic && { textAlign: 'right' },
                  ]}
                  placeholder={
                    selectedKind === 'meeting'
                      ? (isArabic ? 'رابط الاجتماع (Zoom / Meet...)' : 'Meeting link (Zoom/Meet)...')
                      : selectedKind === 'appointment'
                      ? (isArabic ? 'الموقع أو العنوان...' : 'Location / Room / Address...')
                      : (isArabic ? 'ملاحظات أو تفاصيل...' : 'Notes or details...')
                  }
                  placeholderTextColor={colors.textMuted}
                  value={itemContextText}
                  onChangeText={setItemContextText}
                />
              </View>

              {/* Time Selector Controls */}
              <View style={[styles.timeControlBox, { backgroundColor: isDarkMode ? '#13151D' : '#F4F5F7', borderColor: colors.border }]}>
                {/* Start Time Row */}
                <View style={[styles.timeRow, isArabic && { flexDirection: 'row-reverse' }]}>
                  <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="time-outline" size={16} color={colors.primary} />
                    <Text style={[styles.timeSectionTitle, { color: colors.text }]}>
                      {isArabic ? 'وقت البدء:' : 'Start Time:'}
                    </Text>
                  </View>

                  <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                    {/* Hour Stepper */}
                    <View style={styles.stepperGroup}>
                      <TouchableOpacity
                        style={[styles.miniStepBtn, { borderColor: colors.border }]}
                        onPress={() => {
                          const next = selectedHour > 1 ? selectedHour - 1 : 12;
                          setSelectedHour(next);
                          recomputeEnd(next, selectedMinute, isPM, itemDuration);
                        }}
                      >
                        <Ionicons name="remove" size={14} color={colors.text} />
                      </TouchableOpacity>
                      <Text style={[styles.timeValueText, { color: colors.text }]}>{selectedHour}</Text>
                      <TouchableOpacity
                        style={[styles.miniStepBtn, { borderColor: colors.border }]}
                        onPress={() => {
                          const next = selectedHour < 12 ? selectedHour + 1 : 1;
                          setSelectedHour(next);
                          recomputeEnd(next, selectedMinute, isPM, itemDuration);
                        }}
                      >
                        <Ionicons name="add" size={14} color={colors.text} />
                      </TouchableOpacity>
                    </View>

                    <Text style={{ fontWeight: '800', color: colors.text }}>:</Text>

                    {/* Minute Selector */}
                    <TouchableOpacity
                      style={[styles.minuteToggleBtn, { borderColor: colors.border }]}
                      onPress={() => {
                        const next = selectedMinute === 0 ? 15 : selectedMinute === 15 ? 30 : selectedMinute === 30 ? 45 : 0;
                        setSelectedMinute(next);
                        recomputeEnd(selectedHour, next, isPM, itemDuration);
                      }}
                    >
                      <Text style={[styles.timeValueText, { color: colors.text }]}>
                        {selectedMinute < 10 ? `0${selectedMinute}` : selectedMinute}
                      </Text>
                    </TouchableOpacity>

                    {/* AM / PM Toggle */}
                    <TouchableOpacity
                      style={[styles.amPmPill, { backgroundColor: colors.primary, borderColor: colors.primary }]}
                      onPress={() => {
                        const next = !isPM;
                        setIsPM(next);
                        recomputeEnd(selectedHour, selectedMinute, next, itemDuration);
                      }}
                    >
                      <Text style={styles.amPmText}>{isPM ? (isArabic ? 'م' : 'PM') : (isArabic ? 'ص' : 'AM')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* End Time Row — directly editable; edits write back into the duration */}
                <View style={[styles.endTimeDivider, { borderTopColor: colors.border }]} />
                <View style={[styles.timeRow, isArabic && { flexDirection: 'row-reverse' }]}>
                  <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="log-out-outline" size={16} color={colors.secondary || colors.primary} />
                    <Text style={[styles.timeSectionTitle, { color: colors.text }]}>
                      {isArabic ? 'وقت النهاية:' : 'End Time:'}
                    </Text>
                  </View>

                  <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
                    {/* Hour Stepper */}
                    <View style={styles.stepperGroup}>
                      <TouchableOpacity
                        style={[styles.miniStepBtn, { borderColor: colors.border }]}
                        onPress={() => {
                          const h12 = endHour > 1 ? endHour - 1 : 12;
                          applyEndTime(h12, endMinute, endIsPM);
                        }}
                      >
                        <Ionicons name="remove" size={14} color={colors.text} />
                      </TouchableOpacity>
                      <Text style={[styles.timeValueText, { color: colors.text }]}>{endHour}</Text>
                      <TouchableOpacity
                        style={[styles.miniStepBtn, { borderColor: colors.border }]}
                        onPress={() => {
                          const h12 = endHour < 12 ? endHour + 1 : 1;
                          applyEndTime(h12, endMinute, endIsPM);
                        }}
                      >
                        <Ionicons name="add" size={14} color={colors.text} />
                      </TouchableOpacity>
                    </View>

                    <Text style={{ fontWeight: '800', color: colors.text }}>:</Text>

                    {/* Minute Selector */}
                    <TouchableOpacity
                      style={[styles.minuteToggleBtn, { borderColor: colors.border }]}
                      onPress={() => {
                        const m = endMinute === 0 ? 15 : endMinute === 15 ? 30 : endMinute === 30 ? 45 : 0;
                        applyEndTime(endHour, m, endIsPM);
                      }}
                    >
                      <Text style={[styles.timeValueText, { color: colors.text }]}>
                        {endMinute < 10 ? `0${endMinute}` : endMinute}
                      </Text>
                    </TouchableOpacity>

                    {/* AM / PM Toggle */}
                    <TouchableOpacity
                      style={[styles.amPmPill, { backgroundColor: colors.secondary || colors.primary, borderColor: colors.secondary || colors.primary }]}
                      onPress={() => {
                        applyEndTime(endHour, endMinute, !endIsPM);
                      }}
                    >
                      <Text style={styles.amPmText}>{endIsPM ? (isArabic ? 'م' : 'PM') : (isArabic ? 'ص' : 'AM')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Duration Pills Row */}
                <View style={[styles.durationSection, isArabic && { alignItems: 'flex-end' }]}>
                  <Text style={[styles.durationLabel, { color: colors.textMuted }]}>
                    {isArabic ? 'المدة:' : 'Duration:'}
                  </Text>
                  <View style={[styles.durationPillsRow, isArabic && { flexDirection: 'row-reverse' }]}>
                    {DURATION_PRESETS.map((dur) => {
                      const isSel = itemDuration === dur;
                      const label = dur >= 60 ? `${dur / 60}h` : `${dur}m`;
                      return (
                        <TouchableOpacity
                          key={dur}
                          style={[
                            styles.durationPill,
                            {
                              backgroundColor: isSel ? colors.primary : 'transparent',
                              borderColor: isSel ? colors.primary : colors.border,
                            },
                          ]}
                          onPress={() => {
                            setItemDuration(dur);
                            recomputeEnd(selectedHour, selectedMinute, isPM, dur);
                          }}
                        >
                          <Text
                            style={[
                              styles.durationPillText,
                              { color: isSel ? colors.primaryText : colors.text },
                            ]}
                          >
                            {label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <Text style={[styles.timeRangePreview, { color: colors.primary }]}>
                    {selectedHour}:{selectedMinute < 10 ? `0${selectedMinute}` : selectedMinute} {isPM ? 'PM' : 'AM'} ➔ {endHour}:{endMinute < 10 ? `0${endMinute}` : endMinute} {endIsPM ? 'PM' : 'AM'} ({itemDuration}m)
                  </Text>
                  {(() => {
                    const start24 = to24(selectedHour, isPM);
                    const candStart = new Date(year, month, day, start24, selectedMinute).getTime();
                    const candEnd = candStart + Math.max(15, itemDuration) * 60000;
                    const hit = scheduledItems.find((it) => {
                      const itStart = it.startTimeMs ?? 0;
                      const itEnd = it.expectedEndMs ?? it.endTimeMs ?? itStart + Math.max(15, it.durationMinutes) * 60000;
                      return itStart > 0 && candStart < itEnd && candEnd > itStart;
                    });
                    if (!hit) return null;
                    const afterMs = Math.ceil((hit.expectedEndMs ?? hit.endTimeMs ?? ((hit.startTimeMs ?? candStart) + Math.max(15, hit.durationMinutes) * 60000)) / 60000) * 60000;
                    const afterDt = new Date(afterMs);
                    const afterH24 = afterDt.getHours();
                    const afterH12 = afterH24 % 12 === 0 ? 12 : afterH24 % 12;
                    const afterMin = afterDt.getMinutes();
                    const afterPM = afterH24 >= 12;
                    return (
                      <TouchableOpacity
                        activeOpacity={0.82}
                        onPress={() => {
                          setSelectedHour(afterH12);
                          setSelectedMinute(afterMin);
                          setIsPM(afterPM);
                          recomputeEnd(afterH12, afterMin, afterPM, itemDuration);
                        }}
                        style={{
                          marginTop: 8,
                          flexDirection: isArabic ? 'row-reverse' : 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: '#4ADE80',
                          backgroundColor: isDarkMode ? 'rgba(74,222,128,0.12)' : 'rgba(22,163,74,0.10)',
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{ flex: 1, fontSize: 10.5, fontWeight: '700', color: isDarkMode ? '#86EFAC' : '#166534' }}
                        >
                          {isArabic
                            ? `يتداخل مع "${hit.title}"`
                            : `Overlaps "${hit.title}"`}
                        </Text>
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: isDarkMode ? '#4ADE80' : '#15803D' }}>
                          {isArabic
                            ? `بعد ${formatTime12(afterH24, afterMin)}`
                            : `Queue ${formatTime12(afterH24, afterMin)}`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })()}
                </View>
              </View>

              {/* Make Active immediately toggle (tasks only) */}
              {selectedKind === 'task' && (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setStartImmediately((prev) => !prev);
                  }}
                  style={{
                    flexDirection: isArabic ? 'row-reverse' : 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: startImmediately ? '#C8F135' : colors.border,
                    backgroundColor: startImmediately
                      ? isDarkMode
                        ? 'rgba(200, 241, 53, 0.14)'
                        : 'rgba(200, 241, 53, 0.22)'
                      : isDarkMode
                      ? '#13151D'
                      : '#F4F5F7',
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    marginBottom: 12,
                  }}
                >
                  <View style={{ flexDirection: isArabic ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons
                      name={startImmediately ? 'play-circle' : 'play-circle-outline'}
                      size={18}
                      color={startImmediately ? (isDarkMode ? '#C8F135' : '#4D6B00') : colors.textMuted}
                    />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                      {isArabic ? 'ابدأ الآن (مهمة نشطة)' : 'Start now (make active)'}
                    </Text>
                  </View>
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: startImmediately ? '#C8F135' : 'transparent',
                      borderWidth: startImmediately ? 0 : 1.5,
                      borderColor: colors.border,
                    }}
                  >
                    {startImmediately && <Ionicons name="checkmark" size={14} color="#16270E" />}
                  </View>
                </TouchableOpacity>
              )}

              {/* Actions */}
              <View style={[styles.modalActions, isArabic && { flexDirection: 'row-reverse' }]}>
                <TouchableOpacity
                  style={[styles.cancelBtn, { borderColor: colors.border }]}
                  onPress={() => setModalVisible(false)}
                >
                  <Text style={[styles.cancelBtnText, { color: colors.textMuted }]}>
                    {isArabic ? 'إلغاء' : 'Cancel'}
                  </Text>
                </TouchableOpacity>

                <LivePress
                  style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                  onPress={handleSaveItem}
                  pressScale={0.96}
                >
                  <Text style={[styles.saveBtnText, { color: colors.primaryText }]}>
                    {isArabic ? 'حفظ في الجدول' : 'Add to Schedule'}
                  </Text>
                </LivePress>
              </View>
            </ScrollView>
        </View>
      </KeyboardModalSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 16,
    marginBottom: 20,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  headerControlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  headerIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 1,
  },
  zoomControlBar: {
    flexDirection: 'row',
    borderRadius: 9,
    borderWidth: 1,
    padding: 2,
  },
  zoomTab: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  zoomTabText: {
    fontSize: 10,
    fontWeight: '800',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 10,
  },
  addBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  hintBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 8,
  },
  hintText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  canvasScroll: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  canvasInner: {
    position: 'relative',
    width: '100%',
  },
  unscheduledWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingVertical: 2,
  },
  windowChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    marginRight: 6,
  },
  windowChipText: { fontSize: 11, fontWeight: '700' },
  windowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  windowStepper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  windowStepBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  windowValue: { minWidth: 64, textAlign: 'center', fontSize: 14, fontWeight: '800' },
  hourRowWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
  },
  hourLabelCol: {
    width: 50,
    alignItems: 'center',
    paddingTop: 2,
    borderRightWidth: 1,
    borderRightColor: 'rgba(255,255,255,0.06)',
  },
  hourLabelText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  hourTrackCol: {
    flex: 1,
    position: 'relative',
  },
  hourDividerLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 1,
  },
  halfHourDividerLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
  },
  slotTouchTarget: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 1,
  },
  unscheduledBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 8,
  },
  unscheduledLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  unscheduledLabelText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  unscheduledScroll: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  unscheduledPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 170,
    flexShrink: 1,
    minWidth: 0,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 9,
    borderWidth: 1,
  },
  unscheduledDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0,
  },
  unscheduledPillText: {
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
    minWidth: 0,
  },
  dragSelectionBlock: {
    position: 'absolute',
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    zIndex: 2,
  },
  dragSelectionLabel: {
    position: 'absolute',
    top: -10,
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    maxWidth: '100%',
  },
  dragSelectionLabelText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '900',
  },
  prayerRibbonContainer: {
    position: 'absolute',
    left: 52,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 3,
  },
  prayerLineAccent: {
    flex: 1,
    height: 1,
  },
  prayerRibbonPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 10,
    borderWidth: 1,
    marginRight: 6,
  },
  prayerRibbonText: {
    fontSize: 10,
    fontWeight: '800',
  },
  prayerCheckCircle: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  strikeText: {
    textDecorationLine: 'line-through',
    opacity: 0.6,
  },
  nowIndicatorContainer: {
    position: 'absolute',
    left: 52,
    right: 6,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 4,
  },
  nowDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  nowLine: {
    flex: 1,
    height: 1.5,
  },
  nowBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    marginRight: 8,
  },
  nowBadgeText: {
    color: '#FFFFFF',
    fontSize: 8,
    fontWeight: '900',
  },
  eventsOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    zIndex: 3,
  },
  eventCardAbsolute: {
    position: 'absolute',
    borderRadius: 10,
    borderWidth: 1,
    borderLeftWidth: 3.5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    zIndex: 3,
    overflow: 'hidden',
  },
  eventCardContent: {
    flex: 1,
    justifyContent: 'center',
  },
  eventHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  kindDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  eventTitleText: {
    fontSize: 12,
    fontWeight: '800',
    flex: 1,
  },
  eventTimeBadgeText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
  eventCheckCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  eventMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  miniBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  eventSubtitleText: {
    fontSize: 10,
    fontWeight: '500',
  },

  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 6,
  },
  typePillScroll: {
    flexDirection: 'row',
    gap: 6,
    paddingBottom: 10,
  },
  typePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  typePillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  inputContainer: {
    marginBottom: 8,
  },
  textInput: {
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
    fontWeight: '600',
    borderWidth: 1,
  },
  timeControlBox: {
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    marginVertical: 4,
  },
  endTimeDivider: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timeSectionTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  miniStepBtn: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timeValueText: {
    fontSize: 13,
    fontWeight: '800',
    minWidth: 18,
    textAlign: 'center',
  },
  minuteToggleBtn: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  amPmPill: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  amPmText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
  durationSection: {
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  durationLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    marginBottom: 6,
  },
  durationPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  durationPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1,
  },
  durationPillText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  timeRangePreview: {
    fontSize: 10.5,
    fontWeight: '800',
    marginTop: 6,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  saveBtn: {
    flex: 2,
    paddingVertical: 10,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '800',
  },
});

export default DayTimelineSchedule;
