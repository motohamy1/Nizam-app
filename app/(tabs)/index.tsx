import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery } from 'convex/react';
import {
  ActivityIndicator,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { createHomeStyles } from "@/assets/styles/home.styles";
import { useOfflineMutation } from "@/hooks/useOfflineMutation";
import { useGuardedSubmit } from "@/hooks/useSubmitGuard";
import { useOfflineQuery } from "@/hooks/useOfflineQuery";
import useTheme from "@/hooks/useTheme";
import { useAuth } from "@/hooks/useAuth";
import { useTranslation } from "@/utils/i18n";
import { getServerNow } from "@/utils/offlineStorage";
import { useDailyReminders } from "@/hooks/useDailyReminders";
import { useDeadlineReminders } from "@/hooks/useDeadlineReminders";
import { useScreenGuide } from "@/hooks/useScreenGuide";
import { useTaskTimers } from "@/hooks/useTaskTimers";
import { computeRepeatOccurrence, RepeatPeriod } from "@/utils/notifications";

import {
  HomeTopWidget,
  FeatureSheet,
  HomeTimelineWidget,
  HomeFeatureKey,
  LIME_ACCENT,
  BAR_WIDGET_COLOR,
  SECTION_VIOLET,
} from "@/components/home";

import { CardSwapItem } from "@/components/CardSwap";
import FeatureBounceCards from "@/components/home/FeatureBounceCards";
import {
  HomeMode,
  HomeModeSwitch,
  LiquidNotchHeader,
  LiquidTabPager,
  SpongyHomeView,
} from "@/components/spongy";
import { fillColor, modeColor, textOn } from "@/utils/colorUtils";
import ActionModal from "@/components/ActionModal";
import ChecklistItemModal from "@/components/ChecklistItemModal";
import ScreenGuide, { GuideTip } from "@/components/ScreenGuide";
import TaskDetailModal from "@/components/TaskDetailModal";
import { QuickAddTaskModal } from "@/components/QuickAddTaskModal";
import TimerModal from "@/components/TimerModal";
import { startUpdate, pauseUpdate } from '@/utils/timerActions';

import {
  ChecklistCard,
  UpcomingEventsCard,
  MonthlyOverviewCard,
  InsightsCard,
  EventManagementModal,
  EventData,
  UpcomingEventDisplay,
} from "@/components/ScrollStack";

import { api } from "../../convex/_generated/api";
import { Id } from '../../convex/_generated/dataModel';
import { getEffectiveTaskDay, resolveSleepCutoffHour, startOfDay } from '@/utils/taskDateUtils';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const months_en = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const months_ar = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
];

const Index = () => {
  const router = useRouter();
  const { homeMode: requestedHomeMode } = useLocalSearchParams<{ homeMode?: string }>();
  const insets = useSafeAreaInsets();
  const { userId, language } = useAuth();
  const { t, isArabic } = useTranslation(language);
  const { colors, isDarkMode } = useTheme();

  // Convex Queries & Mutations
  const todos = useOfflineQuery<any[]>('todos', api.todos.get, userId ? { userId } : 'skip');
  const linkedChildren = useOfflineQuery<any[]>('todos.getLinkedChildren', api.todos.getLinkedChildren, userId ? { userId } : 'skip');
  const deleteTodo = useOfflineMutation(api.todos.deleteTodo, "todos:deleteTodo");
  const updateStatus = useOfflineMutation(api.todos.updateStatus, "todos:updateStatus");
  const addTodoMutation = useOfflineMutation(api.todos.addTodo, "todos:addTodo");
  const updateTodoMutation = useOfflineMutation(api.todos.updateTodo, "todos:updateTodo");
  const setTimerMutation = useOfflineMutation(api.todos.setTimer, "todos:setTimer");
  const setTimerRunState = useOfflineMutation(api.todos.setTimerRunState, "todos:setTimerRunState");

  // Yearly goals for monthly card
  const currentYear = new Date().getFullYear();
  const currentMonthIdx = new Date().getMonth();
  const currentMonthName = isArabic ? months_ar[currentMonthIdx] : months_en[currentMonthIdx];
  const yearlyGoals = useOfflineQuery<any[]>(
    'yearlyGoals.getGoals',
    api.yearlyGoals.getGoals,
    userId ? { userId, year: currentYear } : 'skip'
  ) || [];

  // Daily insights for focus topics and wellbeing
  const dailyInsights = useOfflineQuery(
    'insights.daily',
    api.insights.getLatestInsights,
    userId ? { userId, period: "day" } : 'skip'
  );

  // Local State
  const [isGlobalActionModalVisible, setGlobalActionModalVisible] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<Id<"todos"> | null>(null);
  const [editingTaskSection, setEditingTaskSection] = useState<'subtask' | undefined>(undefined);
  const [sortActive, setSortActive] = useState('');
  const [isTaskModalVisible, setIsTaskModalVisible] = useState(false);
  const [isEventModalVisible, setIsEventModalVisible] = useState(false);
  const [isChecklistItemModalVisible, setIsChecklistItemModalVisible] = useState(false);
  const [editingChecklistItemId, setEditingChecklistItemId] = useState<Id<"todos"> | null>(null);
  const [checklistItemSession, setChecklistItemSession] = useState(0);
  const [eventToEdit, setEventToEdit] = useState<EventData | null>(null);
  const [isFocusTimerModalVisible, setFocusTimerModalVisible] = useState(false);
  const [activeFeature, setActiveFeature] = useState<HomeFeatureKey | null>(null);

  const [todayStart, setTodayStart] = useState(() => startOfDay(Date.now()));
  const [selectedDate, setSelectedDate] = useState(todayStart);
  const [homeMode, setHomeMode] = useState<HomeMode>('spongy');
  const effectiveHomeMode: HomeMode =
    requestedHomeMode === 'normal' || requestedHomeMode === 'spongy'
      ? requestedHomeMode
      : homeMode;
  const [activeFeatureCardId, setActiveFeatureCardId] = useState<string>('checklist');

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem('nizam_home_mode_v1')
      .then((saved) => {
        if (active && !requestedHomeMode && (saved === 'spongy' || saved === 'normal')) {
          setHomeMode(saved);
          router.setParams({ homeMode: saved });
        }
      })
      .catch(() => {});
    AsyncStorage.getItem('nizam_home_feature_card_v1')
      .then((savedId) => {
        if (active && savedId) {
          setActiveFeatureCardId(savedId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [requestedHomeMode]);

  const handleChangeHomeMode = useCallback(async (next: HomeMode) => {
    setHomeMode(next);
    router.setParams({ homeMode: next });
    await AsyncStorage.setItem('nizam_home_mode_v1', next).catch(() => {});
    if (next === 'normal') {
      requestAnimationFrame(() => {
        scrollViewRef.current?.scrollTo({ y: 0, animated: false });
      });
    }
  }, []);

  useEffect(() => {
    if (requestedHomeMode !== 'spongy' && requestedHomeMode !== 'normal') return;
    AsyncStorage.setItem('nizam_home_mode_v1', requestedHomeMode).catch(() => {});
  }, [requestedHomeMode]);

  const pinnedNormalWidgets = useQuery(
    (api as any).spongy?.getPinnedNormalWidgets,
    userId ? { userId } : 'skip'
  ) as any[] | undefined;

  const spongyMemories = useQuery(
    (api as any).spongy?.getMemories,
    userId ? { userId } : 'skip'
  ) as Array<{ key?: string; value?: string }> | undefined;

  const sleepCutoffHour = useMemo(() => {
    const entry = spongyMemories?.find((m) => m.key === 'sleep_cutoff');
    return resolveSleepCutoffHour(entry?.value);
  }, [spongyMemories]);

  useFocusEffect(
    useCallback(() => {
      const currentToday = startOfDay(Date.now());
      setTodayStart((prev) => {
        if (prev !== currentToday) {
          setSelectedDate((sel) => (sel === prev ? currentToday : sel));
          return currentToday;
        }
        return prev;
      });
    }, [])
  );

  const scrollViewRef = useRef<any>(null);
  const homeStyles = createHomeStyles(colors, isArabic);
  const { showGuide, dismissGuide } = useScreenGuide('home');
  useTaskTimers(todos, updateStatus, linkedChildren as any[], setTimerMutation, language, sleepCutoffHour);
  useDailyReminders(todos, language);
  useDeadlineReminders(todos, language);

  const homeTips: GuideTip[] = isArabic ? [
    { icon: 'add-circle-outline', title: 'أضف مهمة', description: 'اضغط على زر + الدائري بالأسفل لإضافة مهمة جديدة بسرعة.', accentColor: '#dbd4fd' },
    { icon: 'timer-outline', title: 'مؤقت ذكي', description: 'اضغط على أيقونة الساعة لتحديد مدة المهمة وموعدها.', accentColor: '#defef9' },
    { icon: 'hand-left-outline', title: 'الميزات السريعة', description: 'تصفح كروت CardSwap في المنتصف للوصول للقوائم والمواعيد.', accentColor: '#f6e5c9' },
  ] : [
    { icon: 'add-circle-outline', title: 'Add a Task', description: 'Tap the circular + button at the bottom to quickly create a task.', accentColor: '#dbd4fd' },
    { icon: 'timer-outline', title: 'Smart Timer', description: 'Tap the clock icon on any task to set a duration and due date.', accentColor: '#defef9' },
    { icon: 'hand-left-outline', title: 'Quick Features', description: 'Swipe through CardSwap cards in the center to access checklists & events.', accentColor: '#f6e5c9' },
  ];

  // Normalized Todos (Top-level tasks only)
  const normalizedTodos = useMemo(() => {
    if (!todos) return [];
    return todos
      .filter(t => !t.parentId && (!t.type || t.type === 'task'))
      .map(t => ({
        ...t,
        status: t.status || ((t as any).isCompleted ? 'done' : 'not_started')
      }));
  }, [todos]);

  // Upcoming Events from Todos
  const upcomingEvents: UpcomingEventDisplay[] = useMemo(() => {
    if (!todos) return [];
    const nowTs = Date.now();
    return todos
      .filter(t =>
        !t.parentId && (
        t.type === 'reminder' ||
        t.type === 'meeting' ||
        t.type === 'appointment' ||
        Boolean(t.meetingLink) ||
        Boolean(t.location) ||
        (t.dueDate && t.dueDate >= todayStart && t.type !== 'task'))
      )
      .map(t => {
        let displayTime = t.dueDate || t.date || nowTs;
        if (t.repeatPeriod && t.repeatPeriod !== 'none' && t.dueDate) {
          const count = Math.max(1, t.repeatCount || 1);
          for (let i = 0; i < count; i++) {
            const occ = computeRepeatOccurrence(t.dueDate, t.repeatPeriod as RepeatPeriod, i);
            if (occ >= nowTs - 60000) {
              displayTime = occ;
              break;
            }
          }
        }
        return {
          _id: t._id,
          title: t.text,
          date: displayTime,
          startTime: displayTime,
          endTime: t.dueDate,
          location: t.location,
          meetingLink: t.meetingLink,
          priority: t.priority,
          type: t.type,
          description: t.description,
          repeatPeriod: t.repeatPeriod,
          repeatCount: t.repeatCount,
          status: t.status || (t.isCompleted ? 'done' : 'not_started'),
        };
      })
      .sort((a, b) => (a.startTime || a.date || 0) - (b.startTime || b.date || 0));
  }, [todos, todayStart]);

  // Monthly Overview Stats
  const { monthDoneCount, monthTotalCount, activeMonthlyGoals } = useMemo(() => {
    const monthStart = new Date(currentYear, currentMonthIdx, 1).getTime();
    const nextMonthStart = new Date(currentYear, currentMonthIdx + 1, 1).getTime();

    let done = 0;
    let total = 0;

    normalizedTodos.forEach(t => {
      const effectiveDay = getEffectiveTaskDay(t, todayStart, sleepCutoffHour);
      if (effectiveDay >= monthStart && effectiveDay < nextMonthStart) {
        total++;
        if (t.status === 'done') done++;
      }
    });

    const activeGoals = yearlyGoals.filter(g => !g.isCompleted).length;

    return {
      monthDoneCount: done,
      monthTotalCount: Math.max(total, done),
      activeMonthlyGoals: activeGoals,
    };
  }, [normalizedTodos, yearlyGoals, currentYear, currentMonthIdx, todayStart, sleepCutoffHour]);

  // Productivity & Streak Stats
  const { streakCount } = useMemo(() => {
    const completedTimestamps = normalizedTodos
      .filter(t => t.status === 'done' && t.completedAt)
      .map(t => getEffectiveTaskDay(t, todayStart, sleepCutoffHour));

    const uniqueDays = Array.from(new Set(completedTimestamps)).sort((a, b) => b - a);

    let streak = 0;
    let checkDay = todayStart;

    if (uniqueDays.includes(checkDay)) {
      streak++;
      checkDay -= 86400000;
    } else {
      checkDay -= 86400000;
    }

    while (uniqueDays.includes(checkDay)) {
      streak++;
      checkDay -= 86400000;
    }

    return {
      streakCount: Math.max(streak, 1),
    };
  }, [normalizedTodos, todayStart, sleepCutoffHour]);

  const pScores: Record<string, number> = { 'Urgent': 3, 'High': 2, 'Medium': 1, 'Low': 0 };
  const byPriority = (a: any, b: any) => {
    if (sortActive === 'date') return (a.dueDate || 0) - (b.dueDate || 0);
    const pDiff = (pScores[b.priority || ''] ?? -1) - (pScores[a.priority || ''] ?? -1);
    if (pDiff !== 0) return pDiff;
    const inProgDiff = (b.status === 'in_progress' ? 1 : 0) - (a.status === 'in_progress' ? 1 : 0);
    if (inProgDiff !== 0) return inProgDiff;
    return (b._creationTime || 0) - (a._creationTime || 0);
  };

  // Day Task Counts for DateBar
  const dayTaskCounts = useMemo(() => {
    const counts = new Map<number, number>();
    normalizedTodos.forEach(t => {
      const a = getEffectiveTaskDay(t, todayStart, sleepCutoffHour);
      counts.set(a, (counts.get(a) || 0) + 1);
    });
    return counts;
  }, [normalizedTodos, todayStart, sleepCutoffHour]);

  // Checklist items for the selected day
  const { todayChecklistTasks, checklistDoneCount, checklistTotalCount } = useMemo(() => {
    const linkedCountByParent = new Map<string, number>();
    (linkedChildren || []).forEach((c: any) => {
      if (c.parentId) linkedCountByParent.set(c.parentId, (linkedCountByParent.get(c.parentId) || 0) + 1);
    });

    const dayChecklistRaw = (todos || []).filter(t => {
      if (t.parentId) return false;
      const a = getEffectiveTaskDay(t, todayStart, sleepCutoffHour);
      return a === selectedDate && t.type === 'checklist';
    });

    const checklistTasks = dayChecklistRaw.map(task => ({
      _id: task._id,
      text: task.text,
      status: task.status || ((task as any).isCompleted ? 'done' : 'not_started'),
      priority: task.priority,
      dueDate: task.dueDate,
      kind: 'checklist' as const,
      linkedCount: linkedCountByParent.get(task._id) || 0,
    }));

    const done = checklistTasks.filter(t => t.status === 'done').length;

    return {
      todayChecklistTasks: checklistTasks,
      checklistDoneCount: done,
      checklistTotalCount: checklistTasks.length,
    };
  }, [todos, selectedDate, todayStart, linkedChildren, sleepCutoffHour]);

  // Tasks for the selected date (unfinished first by priority, completed tasks at the back)
  const currentDayTasks = useMemo(() => {
    return normalizedTodos
      .filter(t => getEffectiveTaskDay(t, todayStart, sleepCutoffHour) === selectedDate)
      .sort((a, b) => {
        const doneDiff = (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0);
        if (doneDiff !== 0) return doneDiff;
        return byPriority(a, b);
      });
  }, [normalizedTodos, selectedDate, todayStart, sortActive, sleepCutoffHour]);

  const handleEditTask = (id: Id<"todos">, section?: 'subtask') => {
    setEditingTaskId(id);
    setEditingTaskSection(section);
  };

  const handleToggleTaskStatus = (id: Id<"todos">, currentStatus: string) => {
    const nextStatus = currentStatus === 'done' ? 'not_started' : 'done';
    updateStatus({ id, status: nextStatus });
  };

  const openChecklistItemModal = (id: Id<"todos"> | null) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setEditingChecklistItemId(id);
    setChecklistItemSession((s) => s + 1);
    setIsChecklistItemModalVisible(true);
  };

  // Task Actions
  const handleRunTask = (task: any) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (task.timerDuration || task.timerDirection === 'up') {
      setTimerRunState({ updates: [startUpdate(task)] });
    } else {
      updateStatus({ id: task._id, status: 'in_progress' });
    }
  };

  const handlePauseTask = (task: any) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (task.timerDuration || task.timerDirection === 'up') {
      const update = pauseUpdate(task);
      if (update) {
        setTimerRunState({ updates: [update] });
        return;
      }
    }
    updateStatus({ id: task._id, status: 'paused' });
  };

  // Open Day Planner in tabs
  const handleOpenDayPlanner = (dayTimestamp: number) => {
    const d = new Date(dayTimestamp);
    const year = d.getFullYear();
    const month = d.getMonth();
    const day = d.getDate();

    router.push({
      pathname: '/(tabs)/planner',
      params: {
        year: year.toString(),
        month: month.toString(),
        day: day.toString(),
        from: 'home',
      }
    });
  };

  // Event handlers
  const handleOpenEventModal = (evt?: UpcomingEventDisplay) => {
    if (evt) {
      setEventToEdit({
        _id: evt._id,
        title: evt.title,
        date: evt.date,
        startTime: evt.startTime,
        endTime: evt.endTime,
        location: evt.location,
        meetingLink: evt.meetingLink,
        priority: evt.priority,
        type: evt.type === 'meeting' || evt.type === 'appointment' ? evt.type : 'reminder',
        description: evt.description,
        repeatPeriod: (evt.repeatPeriod as EventData['repeatPeriod']) || 'none',
        repeatCount: evt.repeatCount || 1,
      });
    } else {
      setEventToEdit(null);
    }
    setIsEventModalVisible(true);
  };

  const handleSaveEvent = async (evt: EventData) => {
    const itemType = evt.type || 'reminder';
    const repeatOn = !!evt.repeatPeriod && evt.repeatPeriod !== 'none';
    const hadRepeat =
      !!eventToEdit?.repeatPeriod && (eventToEdit.repeatPeriod as string) !== 'none';
    const repeatFields: Record<string, unknown> = repeatOn
      ? {
          repeatPeriod: evt.repeatPeriod,
          repeatCount: Math.max(1, Math.min(60, evt.repeatCount || 1)),
        }
      : evt._id && hadRepeat
        ? { repeatPeriod: '' }
        : {};

    try {
      const { requestPermissionsAsync, ensureNotificationChannels } = await import('@/utils/notifications');
      await ensureNotificationChannels();
      await requestPermissionsAsync();
    } catch {}

    if (evt._id) {
      import('@/utils/notifications').then(n =>
        n.cancelReminderSeries(String(evt._id))
      ).catch(() => {});
    }

    let savedId = evt._id;
    if (evt._id) {
      await updateTodoMutation({
        id: evt._id,
        text: evt.title,
        type: itemType,
        date: evt.date,
        dueDate: evt.startTime,
        location: evt.location,
        meetingLink: evt.meetingLink,
        description: evt.description,
        priority: evt.priority,
        ...repeatFields,
      });
    } else {
      if (!userId) return;
      const res = await addTodoMutation({
        userId,
        text: evt.title,
        type: itemType,
        date: evt.date,
        dueDate: evt.startTime,
        location: evt.location,
        meetingLink: evt.meetingLink,
        description: evt.description,
        priority: evt.priority,
        status: 'not_started',
        ...repeatFields,
      });
      savedId = typeof res === 'string' ? res : (res as any)?._id;
    }


  };

  const handleDeleteEvent = async (id: Id<"todos">) => {
    try {
      const { cancelReminderSeries } = await import('@/utils/notifications');
      await cancelReminderSeries(String(id));
    } catch {}
    await deleteTodo({ id });
  };

  const handleToggleEventDone = useGuardedSubmit(async (id: Id<"todos">, currentStatus?: string) => {
    const nextStatus = currentStatus === 'done' ? 'not_started' : 'done';
    if (nextStatus === 'done') {
      try {
        const { cancelReminderSeries } = await import('@/utils/notifications');
        await cancelReminderSeries(String(id));
      } catch {}
    }
    await updateStatus({ id, status: nextStatus });
  });

  const handleStartFocusTimer = () => {
    setFocusTimerModalVisible(true);
  };

  const handleSaveFocusTimer = async (durationInMs: number, dueDate?: number, date?: number) => {
    const topTask = currentDayTasks[0];
    if (!topTask) return;
    try {
      await setTimerMutation({
        id: topTask._id,
        duration: durationInMs,
        ...(dueDate !== undefined ? { dueDate } : {}),
        ...(date !== undefined ? { date } : {}),
      });
      await setTimerRunState({
        updates: [{ id: topTask._id, status: 'in_progress', timerStartTime: getServerNow() }],
      });
    } catch (err) {
      console.warn('Failed to start focus timer', err);
    }
  };

  // ─── CardSwap Items Definition for Other Features (Warm Creamy Off-White #FAF7EE with Violet & Lime) ───
  const swapFeaturesList: CardSwapItem[] = useMemo(() => [
    {
      id: 'checklist',
      title: isArabic ? 'قائمة المهام' : "Today's Checklist",
      subtitle: checklistTotalCount > 0 
        ? (isArabic ? `${checklistDoneCount} من ${checklistTotalCount} مكتملة` : `${checklistDoneCount} of ${checklistTotalCount} completed`)
        : (isArabic ? 'اضغط لإضافة عناصر للقائمة' : 'Tap to add checklist items'),
      icon: 'checkbox-outline',
      badge: checklistTotalCount > 0 ? `${checklistDoneCount}/${checklistTotalCount}` : undefined,
      accentColor: '#AFE607',
      backgroundColor: '#FAF7EE',
      gradientColors: ['#FAF7EE', '#F5F1E4', '#FAF7EE'] as const,
      textureSource: require('@/assets/images/grain.png'),
      borderColor: 'rgba(109, 40, 217, 0.16)',
      iconColor: '#6D28D9',
      textColor: '#2E1065',
      subtextColor: 'rgba(46, 16, 101, 0.72)',
      wireframe: false,
    },
    {
      id: 'reminders',
      title: isArabic ? 'المواعيد والتذكيرات' : 'Upcoming Reminders',
      subtitle: upcomingEvents.length > 0 
        ? (isArabic ? `${upcomingEvents.length} مواعيد وتذكيرات قادمة` : `${upcomingEvents.length} upcoming events`)
        : (isArabic ? 'لا توجد تذكيرات اليوم' : 'No reminders scheduled'),
      icon: 'notifications-outline',
      badge: upcomingEvents.length > 0 ? `${upcomingEvents.length}` : undefined,
      accentColor: '#AFE607',
      backgroundColor: '#FAF7EE',
      gradientColors: ['#FAF7EE', '#F5F1E4', '#FAF7EE'] as const,
      textureSource: require('@/assets/images/grain.png'),
      borderColor: 'rgba(109, 40, 217, 0.16)',
      iconColor: '#6D28D9',
      textColor: '#2E1065',
      subtextColor: 'rgba(46, 16, 101, 0.72)',
      wireframe: false,
    },
    {
      id: 'monthly',
      title: isArabic ? 'نظرة عامة على الشهر' : 'Monthly Overview',
      subtitle: isArabic ? `${monthDoneCount} من ${monthTotalCount} مهام مكتملة` : `${monthDoneCount} of ${monthTotalCount} tasks done`,
      icon: 'calendar-outline',
      badge: activeMonthlyGoals > 0 ? `${activeMonthlyGoals} ${isArabic ? 'أهداف' : 'goals'}` : undefined,
      accentColor: '#AFE607',
      backgroundColor: '#FAF7EE',
      gradientColors: ['#FAF7EE', '#F5F1E4', '#FAF7EE'] as const,
      textureSource: require('@/assets/images/grain.png'),
      borderColor: 'rgba(109, 40, 217, 0.16)',
      iconColor: '#6D28D9',
      textColor: '#2E1065',
      subtextColor: 'rgba(46, 16, 101, 0.72)',
      wireframe: false,
    },
    {
      id: 'insights',
      title: isArabic ? 'تحليلات ورؤى ذكية' : 'AI Insights & Wellbeing',
      subtitle: isArabic ? 'رؤى مخصصة لتحسين إنتاجيتك' : 'Personalized productivity insights',
      icon: 'sparkles-outline',
      accentColor: '#AFE607',
      backgroundColor: '#FAF7EE',
      gradientColors: ['#FAF7EE', '#F5F1E4', '#FAF7EE'] as const,
      textureSource: require('@/assets/images/grain.png'),
      borderColor: 'rgba(109, 40, 217, 0.16)',
      iconColor: '#6D28D9',
      textColor: '#2E1065',
      subtextColor: 'rgba(46, 16, 101, 0.72)',
      wireframe: false,
    },
  ], [isArabic, checklistTotalCount, checklistDoneCount, upcomingEvents.length, monthDoneCount, monthTotalCount, activeMonthlyGoals]);

  const activeFeatureCardIndex = useMemo(() => {
    const idx = swapFeaturesList.findIndex((item) => item.id === activeFeatureCardId);
    return idx >= 0 ? idx : 0;
  }, [swapFeaturesList, activeFeatureCardId]);

  const handleFeatureCardIndexChange = useCallback(
    (idx: number) => {
      const card = swapFeaturesList[idx];
      if (!card) return;
      setActiveFeatureCardId(card.id);
      AsyncStorage.setItem('nizam_home_feature_card_v1', card.id).catch(() => {});
    },
    [swapFeaturesList]
  );

  const handleSelectFeature = (key: HomeFeatureKey) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (key === 'timer') {
      handleStartFocusTimer();
    } else {
      setActiveFeature(key);
    }
  };

  const featureSheetTitle = useMemo(() => {
    switch (activeFeature) {
      case 'checklist':
        return isArabic ? 'قائمة المهام اليومية' : "Today's Checklist";
      case 'reminders':
        return isArabic ? 'المواعيد والتذكيرات' : 'Upcoming Reminders & Events';
      case 'monthly':
        return isArabic ? 'نظرة عامة على الشهر' : 'Monthly Overview';
      case 'insights':
        return isArabic ? 'تحليلات ورؤى ذكية' : 'AI Insights & Wellbeing';
      default:
        return '';
    }
  }, [activeFeature, isArabic]);

  return (
    <KeyboardAvoidingView 
      style={[styles.container, { backgroundColor: colors.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <StatusBar style={effectiveHomeMode === 'spongy' ? (isDarkMode ? 'light' : 'dark') : 'dark'} />

      <LiquidNotchHeader
        mode={effectiveHomeMode}
        isDarkMode={isDarkMode}
        isArabic={isArabic}
      >
        <HomeModeSwitch
          mode={effectiveHomeMode}
          onChangeMode={handleChangeHomeMode}
          isArabic={isArabic}
          variant="notch"
        />
      </LiquidNotchHeader>

      {/* Loading state before userId is resolved */}
      {!userId ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.secondary} />
        </View>
      ) : (
        <LiquidTabPager
          activeIndex={effectiveHomeMode === 'spongy' ? 0 : 1}
          onIndexChange={(idx) => {
            handleChangeHomeMode(idx === 0 ? 'spongy' : 'normal');
          }}
          isArabic={isArabic}
          backgroundColor={colors.bg}
          veilColor={isDarkMode ? 'rgba(14, 15, 20, 0.28)' : 'rgba(30, 27, 53, 0.12)'}
          edgeColorA={isDarkMode ? '#00E8DE' : '#6C38E9'}
          edgeColorB={isDarkMode ? '#C084FC' : '#00E8DE'}
          sheenColor={isDarkMode ? '#FFFFFF' : '#FAF7EE'}
          firstPage={
            <View style={styles.container}>
              <SpongyHomeView
                userId={userId}
                isArabic={isArabic}
                language={language}
                todos={todos}
              />
            </View>
          }
          secondPage={
            <View style={[styles.container, { backgroundColor: colors.bg }]}>
              {/* Top Safe Area / Status Bar backdrop matching #8b53fe */}
              <View
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: insets.top,
                  backgroundColor: BAR_WIDGET_COLOR,
                  zIndex: 10,
                  pointerEvents: 'none',
                }}
              />

              {todos === undefined ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="large" color={colors.secondary} />
                </View>
              ) : (
                <>
                  <ScrollView
                    ref={scrollViewRef}
                    contentContainerStyle={[
                      styles.scrollContent,
                      { paddingBottom: insets.bottom + 120 },
                    ]}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                    nestedScrollEnabled={true}
                    scrollEventThrottle={16}
                  >
                    {/* Top Overscroll fill ensuring pull-down always shows seamless #8b53fe */}
                    <View
                      style={{
                        position: 'absolute',
                        top: -600,
                        left: 0,
                        right: 0,
                        height: 600,
                        backgroundColor: BAR_WIDGET_COLOR,
                      }}
                    />

                    {/* 1. UPPER WIDGET (Header & DateBar) */}
                    <HomeTopWidget
                      selectedDate={selectedDate}
                      todayStart={todayStart}
                      onSelectDate={setSelectedDate}
                      onOpenDayPlanner={handleOpenDayPlanner}
                      homeStyles={homeStyles}
                      isArabic={isArabic}
                      taskCounts={dayTaskCounts}
                    />

                    {/* 2. FEATURES & TOOLS: BounceCards pile (cream, violet & lime) */}
                    <View style={styles.cardSwapSection}>
                      <View style={[styles.sectionHeader, isArabic && styles.rowRtl]}>
                        <View style={[styles.sectionTitleGroup, isArabic && styles.rowRtl]}>
                          <Ionicons name="apps-outline" size={17} color={isDarkMode ? SECTION_VIOLET : '#8B53FE'} />
                          <Text style={[styles.sectionTitle, { color: isDarkMode ? SECTION_VIOLET : '#8B53FE' }]}>
                            {isArabic ? 'الميزات والأدوات' : 'Features & Tools'}
                          </Text>
                        </View>
                        <Text style={[styles.sectionHint, { color: isDarkMode ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)' }]}>
                          {isArabic ? 'اسحب للتنقل • اضغط للفتح' : 'Swipe to browse • Tap to open'}
                        </Text>
                      </View>

                      <FeatureBounceCards
                        items={swapFeaturesList}
                        isArabic={isArabic}
                        activeIndex={activeFeatureCardIndex}
                        onActiveIndexChange={handleFeatureCardIndexChange}
                        onSelect={(id) => handleSelectFeature(id as HomeFeatureKey)}
                      />
                    </View>

                    {/* Optional explicitly Pinned-to-Normal Spongy Widgets */}
                    {pinnedNormalWidgets && pinnedNormalWidgets.length > 0 && (
                      <View style={styles.pinnedSection}>
                        {pinnedNormalWidgets.map((w) => (
                          <View
                            key={w._id}
                            style={[
                              styles.pinnedCard,
                              { backgroundColor: colors.surface, borderColor: colors.border },
                            ]}
                          >
                            <Ionicons name="pin" size={14} color={modeColor('#e5f19d', isDarkMode)} />
                            <Text style={[styles.pinnedTitle, { color: colors.text }]} numberOfLines={1}>
                              {w.title}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}

                    {/* 3. TODAY'S TIMELINE: primary way to track the day (view-only, long-press to create) */}
                    <HomeTimelineWidget
                      selectedDate={selectedDate}
                      isToday={selectedDate === todayStart}
                      tasks={currentDayTasks}
                      isArabic={isArabic}
                      t={t}
                      onRunTask={handleRunTask}
                      onPauseTask={handlePauseTask}
                      onOpenTaskDetails={(id) => handleEditTask(id)}
                    />
                  </ScrollView>

                  {/* Floating Call-To-Action Button — Fully Circular with Icon Only */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                      setIsTaskModalVisible(true);
                    }}
                    style={[
                      styles.floatingCta,
                      isArabic ? { left: 22 } : { right: 22 },
                      { bottom: insets.bottom + 76 },
                    ]}
                  >
                    <Ionicons name="add" size={28} color="#FFFFFF" />
                  </TouchableOpacity>
                </>
              )}
            </View>
          }
        />
      )}

      {/* Feature Sheet Modal for Checklist, Reminders, Monthly, Insights */}
      <FeatureSheet
        visible={activeFeature !== null}
        onClose={() => setActiveFeature(null)}
        isArabic={isArabic}
      >
        {activeFeature === 'checklist' && (
          <ChecklistCard
            tasks={todayChecklistTasks}
            doneCount={checklistDoneCount}
            totalCount={checklistTotalCount}
            onToggleTask={handleToggleTaskStatus}
            onOpenTaskDetail={(id) => handleEditTask(id)}
            onQuickManage={() => setGlobalActionModalVisible(true)}
            onScrollToTasksSection={() => {
              setActiveFeature(null);
            }}
            onAddNewTask={() => {
              setActiveFeature(null);
              setTimeout(() => setIsTaskModalVisible(true), 140);
            }}
            onAddChecklistItem={() => openChecklistItemModal(null)}
            onOpenChecklistItem={(id) => openChecklistItemModal(id)}
            streakScore={streakCount}
            notesCount="186"
          />
        )}

        {activeFeature === 'reminders' && (
          <UpcomingEventsCard
            events={upcomingEvents}
            onOpenEventModal={handleOpenEventModal}
            onToggleDone={handleToggleEventDone}
          />
        )}

        {activeFeature === 'monthly' && (
          <MonthlyOverviewCard
            monthName={currentMonthName}
            year={currentYear}
            completedTasks={monthDoneCount}
            totalTasks={monthTotalCount}
            activeGoalsCount={activeMonthlyGoals}
            onPress={() => {
              setActiveFeature(null);
              router.push('/(tabs)/planner');
            }}
          />
        )}

        {activeFeature === 'insights' && (
          <InsightsCard
            insights={dailyInsights}
            onPress={() => {
              setActiveFeature(null);
              router.push('/(tabs)/insights');
            }}
          />
        )}
      </FeatureSheet>

      {/* Minimalist Task Creation Modal (Restored) */}
      <QuickAddTaskModal
        visible={isTaskModalVisible}
        onClose={() => setIsTaskModalVisible(false)}
        initialDate={selectedDate}
        isArabic={isArabic}
      />

      {/* Task Edit Modal (for existing tasks) */}
      <TaskDetailModal 
        key={editingTaskId ? `edit-task-${editingTaskId}` : 'edit-task-closed'}
        visible={editingTaskId !== null}
        onClose={() => { setEditingTaskId(null); setEditingTaskSection(undefined); }}
        todoId={editingTaskId}
        initialSection={editingTaskSection}
      />

      {/* Checklist Item Modal */}
      <ChecklistItemModal
        visible={isChecklistItemModalVisible}
        onClose={() => { setIsChecklistItemModalVisible(false); setEditingChecklistItemId(null); }}
        itemId={editingChecklistItemId}
        session={checklistItemSession}
        initialDate={selectedDate}
        candidateTasks={normalizedTodos.map(task => ({ _id: task._id, text: task.text, status: task.status }))}
        onOpenTask={(id) => handleEditTask(id)}
      />

      {/* Event Management Modal */}
      <EventManagementModal
        visible={isEventModalVisible}
        onClose={() => setIsEventModalVisible(false)}
        initialDate={selectedDate}
        eventToEdit={eventToEdit}
        onSaveEvent={handleSaveEvent}
        onDeleteEvent={handleDeleteEvent}
      />

      {/* Focus Timer Modal */}
      <TimerModal
        visible={isFocusTimerModalVisible}
        onClose={() => setFocusTimerModalVisible(false)}
        onSave={handleSaveFocusTimer}
        initialDate={selectedDate}
      />

      {/* Screen Guide Tooltips */}
      <ScreenGuide
        visible={showGuide}
        tips={homeTips}
        onDismiss={dismissGuide}
        isArabic={isArabic}
      />
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    flexGrow: 1,
  },
  cardSwapSection: {
    marginTop: 14,
    marginBottom: 16,
    alignItems: 'center',
    width: '100%',
  },
  sectionHeader: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    marginBottom: 6,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  sectionHint: {
    fontSize: 11,
    fontWeight: '600',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  pinnedSection: {
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 16,
  },
  pinnedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  pinnedTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  floatingCta: {
    position: 'absolute',
    backgroundColor: '#8B53FE',
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 999,
    shadowColor: '#8B53FE',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 10,
  },
});

export default Index;
