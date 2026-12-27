import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  ScrollView,
} from 'react-native';
import {
  KeyboardController,
  KeyboardModalSheet,
  useModalAutoFocus,
} from '@/components/keyboard';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineMutation } from '@/hooks/useOfflineMutation';
import { useOfflineQuery } from '@/hooks/useOfflineQuery';
import { useTranslation } from '@/utils/i18n';
import { getServerNow } from '@/utils/offlineStorage';
import { computeSequentialDefaultStart } from '@/utils/taskTimeline';
import { formatTimeOfDay } from '@/utils/dayWindow';
import { api } from '@/convex/_generated/api';
import { Id } from '@/convex/_generated/dataModel';

type ActiveOptionType = 'date' | 'timer' | 'priority' | 'project' | 'goal' | 'subtasks' | null;

interface QuickAddTaskModalProps {
  visible: boolean;
  onClose: () => void;
  initialDate?: number;
  projectId?: string;
  isArabic?: boolean;
}

const startOfDay = (ts: number) => {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export const QuickAddTaskModal: React.FC<QuickAddTaskModalProps> = ({
  visible,
  onClose,
  initialDate,
  projectId: defaultProjectId,
  isArabic = false,
}) => {
  const insets = useSafeAreaInsets();
  const { userId, language } = useAuth();
  const { t } = useTranslation(language);
  const inputRef = useRef<any>(null);
  const subtaskInputRef = useRef<any>(null);
  const onModalShow = useModalAutoFocus(inputRef, visible);

  // Mutations
  const addTodoMutation = useOfflineMutation(api.todos.addTodo, 'todos:addTodo');

  // Queries for Projects/Spaces and Goals
  const categoriesData = useOfflineQuery<any[]>(
    'projects.getCategories',
    api.projects.getCategories,
    userId ? { userId } : 'skip'
  );
  const categories = useMemo(() => categoriesData ?? [], [categoriesData]);

  const defaultProjectMeta = useOfflineQuery<any>(
    'projects.getProjectMetadata',
    api.projects.getProjectMetadata,
    defaultProjectId ? { id: defaultProjectId } : 'skip'
  );

  const allGoalsData = useOfflineQuery<any[]>(
    'yearlyGoals.getAllGoals',
    api.yearlyGoals.getAllGoals,
    userId ? { userId } : 'skip'
  );
  const allGoals = useMemo(() => allGoalsData ?? [], [allGoalsData]);

  const existingTodosData = useOfflineQuery<any[]>(
    'todos',
    api.todos.get,
    userId ? { userId } : 'skip'
  );
  const existingTodos = useMemo(() => existingTodosData ?? [], [existingTodosData]);

  // Form State
  const [title, setTitle] = useState('');
  const [selectedDate, setSelectedDate] = useState<number>(initialDate || startOfDay(Date.now()));
  const [showDatePicker, setShowDatePicker] = useState(false);

  // Timer State (custom duration starts at 0 with no preset minutes)
  const [timerDirection, setTimerDirection] = useState<'down' | 'up'>('down');
  const [timerMs, setTimerMs] = useState<number | null>(null);
  const [customHours, setCustomHours] = useState('0');
  const [customMinutes, setCustomMinutes] = useState('0');

  // Priority State
  const [priority, setPriority] = useState<string | undefined>(undefined);

  // Project & Space State (supports choosing a space or a nested project inside it)
  const [selectedCategoryId, setSelectedCategoryId] = useState<Id<'projectCategories'> | undefined>(undefined);
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState<Id<'projectSubCategories'> | undefined>(undefined);
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>(defaultProjectId);
  const [browsingCategoryId, setBrowsingCategoryId] = useState<Id<'projectCategories'> | undefined>(undefined);
  const [browsingSubCategoryId, setBrowsingSubCategoryId] = useState<Id<'projectSubCategories'> | undefined>(undefined);

  const spaceSubCategoriesData = useOfflineQuery<any[]>(
    'projects.getSubCategories',
    api.projects.getSubCategories,
    browsingCategoryId ? { categoryId: browsingCategoryId } : 'skip'
  );
  const spaceSubCategories = useMemo(
    () => spaceSubCategoriesData ?? [],
    [spaceSubCategoriesData]
  );

  const spaceDirectProjects = useOfflineQuery<any[]>(
    'projects.getProjectsByCategory',
    api.projects.getProjectsByCategory,
    browsingCategoryId ? { categoryId: browsingCategoryId } : 'skip'
  ) || [];

  const subCategoryProjects = useOfflineQuery<any[]>(
    'projects.getProjectsBySubCategory',
    api.projects.getProjectsBySubCategory,
    browsingSubCategoryId ? { subCategoryId: browsingSubCategoryId } : 'skip'
  ) || [];

  // Goal State
  const [selectedGoalId, setSelectedGoalId] = useState<Id<'yearlyGoals'> | undefined>(undefined);

  // Subtasks State
  const [subtasks, setSubtasks] = useState<string[]>([]);
  const [newSubtaskText, setNewSubtaskText] = useState('');

  // Active Popup Option
  const [activeOption, setActiveOption] = useState<ActiveOptionType>(null);
  const [startImmediately, setStartImmediately] = useState(false);
  const [scheduleMode, setScheduleMode] = useState<'sequential' | 'concurrent'>('sequential');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const overlapInfo = useMemo(() => {
    if (timerDirection !== 'down' || !timerMs || timerMs <= 0) {
      return {
        hasOverlap: false,
        conflictingTaskTitle: null,
        suggestedStartMs: selectedDate,
        concurrentStartMs: selectedDate,
      };
    }
    return computeSequentialDefaultStart(existingTodos, selectedDate, timerMs, getServerNow());
  }, [existingTodos, selectedDate, timerMs, timerDirection]);

  // Reset form when modal opens
  useEffect(() => {
    if (visible) {
      setTitle('');
      setSelectedDate(initialDate || startOfDay(Date.now()));
      setTimerDirection('down');
      setTimerMs(null);
      setCustomHours('0');
      setCustomMinutes('0');
      setPriority(undefined);
      setSelectedCategoryId(undefined);
      setSelectedSubCategoryId(undefined);
      setSelectedProjectId(defaultProjectId);
      setBrowsingCategoryId(undefined);
      setBrowsingSubCategoryId(undefined);
      setSelectedGoalId(undefined);
      setSubtasks([]);
      setNewSubtaskText('');
      setActiveOption(null);
      setStartImmediately(false);
      setScheduleMode('sequential');
      setIsSubmitting(false);
    }
  }, [visible, initialDate, defaultProjectId]);

  useEffect(() => {
    if (visible && defaultProjectId && defaultProjectMeta && !Array.isArray(defaultProjectMeta)) {
      if (defaultProjectMeta.categoryId && !selectedCategoryId) {
        setSelectedCategoryId(defaultProjectMeta.categoryId);
        setBrowsingCategoryId(defaultProjectMeta.categoryId);
      }
      if (defaultProjectMeta.subCategoryId && !selectedSubCategoryId) {
        setSelectedSubCategoryId(defaultProjectMeta.subCategoryId);
        setBrowsingSubCategoryId(defaultProjectMeta.subCategoryId);
      }
    }
  }, [visible, defaultProjectId, defaultProjectMeta]);

  const toggleOption = (option: ActiveOptionType) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const prev = activeOption;
    const next = prev === option ? null : option;
    setActiveOption(next);
    if ((prev === 'timer' || prev === 'subtasks') && next !== prev) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
    if (next === 'project' && selectedCategoryId && !browsingCategoryId) {
      setBrowsingCategoryId(selectedCategoryId);
      setBrowsingSubCategoryId(selectedSubCategoryId);
    }
  };

  const handleAddSubtask = () => {
    const trimmed = newSubtaskText.trim();
    if (!trimmed) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSubtasks((prev) => [...prev, trimmed]);
    setNewSubtaskText('');
    subtaskInputRef.current?.focus();
  };

  const handleRemoveSubtask = (index: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSubtasks((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle || !userId || isSubmitting) return;

    KeyboardController.dismiss();

    try {
      setIsSubmitting(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      const shouldQueueSequentially =
        timerDirection === 'down' &&
        Boolean(timerMs && timerMs > 0) &&
        overlapInfo.hasOverlap &&
        scheduleMode === 'sequential' &&
        !startImmediately;
      const startNowTs = startImmediately ? getServerNow() : undefined;
      const effectiveDueDate = shouldQueueSequentially
        ? overlapInfo.suggestedStartMs
        : startImmediately && selectedDate === todayTs
        ? undefined
        : selectedDate;
      const resolvedTimerDirection = timerMs
        ? timerDirection
        : timerDirection === 'up' || startImmediately
        ? 'up'
        : undefined;

      const newTodoId = await addTodoMutation({
        userId,
        text: trimmedTitle,
        status: startImmediately ? 'in_progress' : 'not_started',
        ...(startNowTs !== undefined ? { timerStartTime: startNowTs } : {}),
        date: selectedDate,
        ...(effectiveDueDate !== undefined ? { dueDate: effectiveDueDate } : {}),
        priority: priority as any,
        categoryId: selectedCategoryId,
        subCategoryId: selectedSubCategoryId,
        projectId: selectedProjectId as any,
        goalId: selectedGoalId,
        timerDuration: timerMs || undefined,
        timerDirection: resolvedTimerDirection,
      });

      // If user added subtasks in QuickAdd, create them linked to the new parent task
      if (newTodoId && subtasks.length > 0) {
        for (const st of subtasks) {
          if (st.trim()) {
            await addTodoMutation({
              userId,
              text: st.trim(),
              status: 'not_started',
              parentId: newTodoId as any,
            });
          }
        }
      }

      handleClose();
    } catch (error) {
      console.warn('Failed to add task via QuickAddTaskModal:', error);
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    KeyboardController.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setActiveOption(null);
    onClose();
  };

  // Preset Timer Durations
  const timerPresets = [
    { label: '15m', ms: 15 * 60 * 1000 },
    { label: '25m', ms: 25 * 60 * 1000 },
    { label: '45m', ms: 45 * 60 * 1000 },
    { label: '60m', ms: 60 * 60 * 1000 },
    { label: '90m', ms: 90 * 60 * 1000 },
  ];

  // Quick Dates
  const todayTs = useMemo(() => startOfDay(Date.now()), []);
  const tomorrowTs = useMemo(() => todayTs + 86400000, [todayTs]);
  const isToday = selectedDate === todayTs;

  const formattedDateLabel = useMemo(() => {
    const d = new Date(selectedDate);
    const diffDays = Math.round((selectedDate - todayTs) / 86400000);
    if (diffDays === 0) return isArabic ? 'اليوم' : 'Today';
    if (diffDays === 1) return isArabic ? 'غداً' : 'Tomorrow';
    return d.toLocaleDateString(isArabic ? 'ar-SA' : 'en-US', { month: 'short', day: 'numeric' });
  }, [selectedDate, isArabic, todayTs]);

  // Filter goals to current month only
  const currentMonthGoals = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const targetDate = new Date(selectedDate);
    const isTargetInCurrentMonth =
      targetDate.getFullYear() === currentYear &&
      targetDate.getMonth() === currentMonth;
    const targetDay = isTargetInCurrentMonth ? targetDate.getDate() : now.getDate();

    return allGoals.filter((g: any) => {
      if (g.year !== currentYear || g.month !== currentMonth) return false;
      return g.day === undefined || g.day === targetDay;
    });
  }, [allGoals, selectedDate]);

  const browsingCategory = useMemo(
    () => categories.find((c: any) => c._id === browsingCategoryId) || null,
    [categories, browsingCategoryId]
  );

  const browsingSubCategory = useMemo(
    () => spaceSubCategories.find((s: any) => s._id === browsingSubCategoryId) || null,
    [spaceSubCategories, browsingSubCategoryId]
  );

  const hasSpaceOrProjectSelection = Boolean(
    selectedCategoryId || selectedSubCategoryId || selectedProjectId
  );

  if (!visible) return null;

  return (
    <KeyboardModalSheet
      variant="floating"
      visible={visible}
      onClose={handleClose}
      onShow={onModalShow}
      backdropColor="rgba(0, 0, 0, 0.45)"
      floatingGap={10}
      horizontalPadding={16}
    >
      {/* Floating Card Stack: Sits right on top of keyboard via UI-thread padding */}
      <View style={styles.floatingContainer}>
        {/* ======================================================== */}
        {/* OPTION POP-UP: Panel above the main capsule              */}
        {/* ======================================================== */}
        {activeOption && (
          <View style={styles.popupCard}>
              {/* Pop-up Header */}
              <View style={[styles.popupHeader, isArabic && styles.rowRtl]}>
                <View style={[styles.popupHeaderLeft, isArabic && styles.rowRtl]}>
                  <Ionicons
                    name={
                      activeOption === 'date'
                        ? 'calendar-outline'
                        : activeOption === 'timer'
                        ? 'time-outline'
                        : activeOption === 'priority'
                        ? 'flag-outline'
                        : activeOption === 'project'
                        ? 'folder-outline'
                        : activeOption === 'goal'
                        ? 'trophy-outline'
                        : 'list-outline'
                    }
                    size={16}
                    color="#C9A6F2"
                  />
                  <Text style={styles.popupTitle}>
                    {activeOption === 'date'
                      ? isArabic ? 'تحديد الموعد' : 'Set Date'
                      : activeOption === 'timer'
                      ? isArabic ? 'إعداد المؤقت' : 'Timer Settings'
                      : activeOption === 'priority'
                      ? isArabic ? 'مستوى الأولوية' : 'Priority Level'
                      : activeOption === 'project'
                      ? isArabic ? 'المشروع / المساحة' : 'Project / Space'
                      : activeOption === 'goal'
                      ? isArabic ? 'ربط بهدف' : 'Link to Goal'
                      : isArabic ? 'مهام فرعية' : 'Subtasks'}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => toggleOption(null)}
                  style={styles.popupCloseBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close" size={16} color="rgba(255, 255, 255, 0.6)" />
                </TouchableOpacity>
              </View>

              {/* Pop-up Body Content */}
              <ScrollView
                style={styles.popupBody}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {/* 1. DATE PICKER OPTION */}
                {activeOption === 'date' && (
                  <View style={[styles.chipsWrap, isArabic && styles.rowRtl]}>
                    <TouchableOpacity
                      onPress={() => {
                        setSelectedDate(todayTs);
                        toggleOption(null);
                      }}
                      style={[
                        styles.popChip,
                        selectedDate === todayTs && styles.popChipActive,
                      ]}
                    >
                      <Ionicons
                        name="sunny-outline"
                        size={14}
                        color={selectedDate === todayTs ? '#000000' : '#FFFFFF'}
                      />
                      <Text
                        style={[
                          styles.popChipText,
                          selectedDate === todayTs && styles.popChipTextActive,
                        ]}
                      >
                        {isArabic ? 'اليوم' : 'Today'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => {
                        setSelectedDate(tomorrowTs);
                        toggleOption(null);
                      }}
                      style={[
                        styles.popChip,
                        selectedDate === tomorrowTs && styles.popChipActive,
                      ]}
                    >
                      <Ionicons
                        name="calendar-outline"
                        size={14}
                        color={selectedDate === tomorrowTs ? '#000000' : '#FFFFFF'}
                      />
                      <Text
                        style={[
                          styles.popChipText,
                          selectedDate === tomorrowTs && styles.popChipTextActive,
                        ]}
                      >
                        {isArabic ? 'غداً' : 'Tomorrow'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setShowDatePicker(true)}
                      style={[styles.popChip, !isToday && selectedDate !== tomorrowTs && styles.popChipActive]}
                    >
                      <Ionicons
                        name="calendar"
                        size={14}
                        color={!isToday && selectedDate !== tomorrowTs ? '#000000' : '#FFFFFF'}
                      />
                      <Text
                        style={[
                          styles.popChipText,
                          !isToday && selectedDate !== tomorrowTs && styles.popChipTextActive,
                        ]}
                      >
                        {isArabic ? 'تاريخ آخر...' : 'Pick Date...'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* 2. TIMER OPTION */}
                {activeOption === 'timer' && (
                  <View>
                    {/* Timer Direction: Countdown vs Countup */}
                    <View style={[styles.toggleRow, isArabic && styles.rowRtl]}>
                      <TouchableOpacity
                        onPress={() => {
                          setTimerDirection('down');
                          const h = parseInt(customHours || '0', 10);
                          const m = parseInt(customMinutes || '0', 10);
                          const total = (h * 60 + m) * 60 * 1000;
                          setTimerMs(total > 0 ? total : null);
                        }}
                        style={[
                          styles.toggleBtn,
                          timerDirection === 'down' && styles.toggleBtnActive,
                        ]}
                      >
                        <Ionicons
                          name="timer-outline"
                          size={13}
                          color={timerDirection === 'down' ? '#000000' : '#FFFFFF'}
                        />
                        <Text
                          style={[
                            styles.toggleBtnText,
                            timerDirection === 'down' && styles.toggleBtnTextActive,
                          ]}
                        >
                          {isArabic ? 'تنازلي (محدد)' : 'Countdown'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={() => {
                          setTimerDirection('up');
                          setTimerMs(null);
                        }}
                        style={[
                          styles.toggleBtn,
                          timerDirection === 'up' && styles.toggleBtnActive,
                        ]}
                      >
                        <Ionicons
                          name="stopwatch-outline"
                          size={13}
                          color={timerDirection === 'up' ? '#000000' : '#FFFFFF'}
                        />
                        <Text
                          style={[
                            styles.toggleBtnText,
                            timerDirection === 'up' && styles.toggleBtnTextActive,
                          ]}
                        >
                          {isArabic ? 'تصاعدي (مفتوح)' : 'Stopwatch (Count-up)'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {/* Presets and Custom Input if Countdown */}
                    {timerDirection === 'down' && (
                      <View style={{ marginTop: 10 }}>
                        {/* Custom H:M Stepper / Inputs */}
                        <View
                          style={[
                            {
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              backgroundColor: 'rgba(255, 255, 255, 0.06)',
                              borderRadius: 14,
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                              marginBottom: 8,
                            },
                            isArabic && styles.rowRtl,
                          ]}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '600',
                              color: 'rgba(255, 255, 255, 0.75)',
                            }}
                          >
                            {isArabic ? 'مدة مخصصة:' : 'Custom duration:'}
                          </Text>

                          <View
                            style={[
                              { flexDirection: 'row', alignItems: 'center', gap: 6 },
                              isArabic && styles.rowRtl,
                            ]}
                          >
                            {/* Hours Input */}
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                              <TextInput
                                value={customHours}
                                placeholder="0"
                                placeholderTextColor="rgba(255, 255, 255, 0.4)"
                                selectTextOnFocus={true}
                                onChangeText={(text) => {
                                  const clean = text.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '').slice(0, 2);
                                  setCustomHours(clean);
                                  const h = parseInt(clean || '0', 10);
                                  const m = parseInt(customMinutes || '0', 10);
                                  const total = (h * 60 + m) * 60 * 1000;
                                  setTimerMs(total > 0 ? total : null);
                                }}
                                keyboardType="number-pad"
                                maxLength={2}
                                style={{
                                  backgroundColor: 'rgba(255, 255, 255, 0.12)',
                                  borderRadius: 8,
                                  color: '#FFFFFF',
                                  fontSize: 13,
                                  fontWeight: '700',
                                  textAlign: 'center',
                                  width: 34,
                                  height: 30,
                                  paddingVertical: 0,
                                }}
                              />
                              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11, marginLeft: 3 }}>
                                {isArabic ? 'س' : 'h'}
                              </Text>
                            </View>

                            <Text style={{ color: 'rgba(255,255,255,0.6)', fontWeight: '900' }}>:</Text>

                            {/* Minutes Input */}
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                              <TextInput
                                value={customMinutes}
                                placeholder="0"
                                placeholderTextColor="rgba(255, 255, 255, 0.4)"
                                selectTextOnFocus={true}
                                onChangeText={(text) => {
                                  const clean = text.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '').slice(0, 2);
                                  setCustomMinutes(clean);
                                  const h = parseInt(customHours || '0', 10);
                                  const m = parseInt(clean || '0', 10);
                                  const total = (h * 60 + m) * 60 * 1000;
                                  setTimerMs(total > 0 ? total : null);
                                }}
                                keyboardType="number-pad"
                                maxLength={2}
                                style={{
                                  backgroundColor: 'rgba(255, 255, 255, 0.12)',
                                  borderRadius: 8,
                                  color: '#FFFFFF',
                                  fontSize: 13,
                                  fontWeight: '700',
                                  textAlign: 'center',
                                  width: 34,
                                  height: 30,
                                  paddingVertical: 0,
                                }}
                              />
                              <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11, marginLeft: 3 }}>
                                {isArabic ? 'د' : 'm'}
                              </Text>
                            </View>
                          </View>
                        </View>

                        {/* Presets Chips */}
                        <View style={[styles.chipsWrap, isArabic && styles.rowRtl]}>
                          {timerPresets.map((preset) => {
                            const isActive = timerMs === preset.ms;
                            return (
                              <TouchableOpacity
                                key={preset.label}
                                onPress={() => {
                                  if (isActive) {
                                    setTimerMs(null);
                                    setCustomHours('0');
                                    setCustomMinutes('0');
                                  } else {
                                    setTimerMs(preset.ms);
                                    const mins = Math.floor(preset.ms / 60000);
                                    setCustomHours(Math.floor(mins / 60).toString());
                                    setCustomMinutes((mins % 60).toString());
                                  }
                                }}
                                style={[
                                  styles.popChip,
                                  isActive && styles.popChipActive,
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.popChipText,
                                    isActive && styles.popChipTextActive,
                                  ]}
                                >
                                  {preset.label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    )}
                  </View>
                )}

                {/* 3. PRIORITY OPTION */}
                {activeOption === 'priority' && (
                  <View style={[styles.chipsWrap, isArabic && styles.rowRtl]}>
                    {[
                      { key: 'Urgent', label: isArabic ? 'عاجل جداً' : 'Urgent', color: '#f43f5e' },
                      { key: 'High', label: isArabic ? 'مرتفع' : 'High', color: '#ef4444' },
                      { key: 'Medium', label: isArabic ? 'متوسط' : 'Medium', color: '#f59e0b' },
                      { key: 'Low', label: isArabic ? 'منخفض' : 'Low', color: '#3b82f6' },
                    ].map((p) => {
                      const isActive = priority === p.key;
                      return (
                        <TouchableOpacity
                          key={p.key}
                          onPress={() => {
                            setPriority(isActive ? undefined : p.key);
                            toggleOption(null);
                          }}
                          style={[
                            styles.popChip,
                            isActive && { backgroundColor: p.color, borderColor: p.color },
                          ]}
                        >
                          <Ionicons
                            name="flag"
                            size={13}
                            color={isActive ? '#FFFFFF' : p.color}
                          />
                          <Text
                            style={[
                              styles.popChipText,
                              isActive && { color: '#FFFFFF', fontWeight: '800' },
                            ]}
                          >
                            {p.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {/* 4. PROJECT / SPACE OPTION */}
                {activeOption === 'project' && (
                  <View style={styles.nestedPickerContainer}>
                    {/* Spaces Horizontal Row */}
                    <ScrollView
                      horizontal
                      keyboardShouldPersistTaps="always"
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={[styles.horizontalScroll, isArabic && styles.rowRtl]}
                    >
                      {categories && categories.length > 0 ? (
                        categories.map((cat: any) => {
                          const isBrowsing = browsingCategoryId === cat._id;
                          const isSelected = selectedCategoryId === cat._id;
                          return (
                            <TouchableOpacity
                              key={cat._id}
                              onPress={() => {
                                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                setBrowsingCategoryId(cat._id);
                                setBrowsingSubCategoryId(undefined);
                                setSelectedCategoryId(cat._id);
                                setSelectedSubCategoryId(undefined);
                                setSelectedProjectId(undefined);
                              }}
                              style={[
                                styles.popChip,
                                (isBrowsing || isSelected) && styles.popChipActive,
                              ]}
                            >
                              <Ionicons
                                name={(cat.icon || 'folder') as any}
                                size={13}
                                color={(isBrowsing || isSelected) ? '#141311' : cat.color || '#C9A6F2'}
                                style={{ flexShrink: 0 }}
                              />
                              <Text
                                numberOfLines={1}
                                ellipsizeMode="tail"
                                style={[
                                  styles.popChipText,
                                  (isBrowsing || isSelected) && styles.popChipTextActive,
                                ]}
                              >
                                {cat.name}
                              </Text>
                              <Ionicons
                                name={isBrowsing ? 'chevron-down' : isArabic ? 'chevron-back' : 'chevron-forward'}
                                size={11}
                                color={(isBrowsing || isSelected) ? '#141311' : 'rgba(255, 255, 255, 0.55)'}
                                style={{ flexShrink: 0 }}
                              />
                            </TouchableOpacity>
                          );
                        })
                      ) : (
                        <Text style={styles.emptyText}>
                          {isArabic ? 'لا توجد مساحات مضافة' : 'No spaces found'}
                        </Text>
                      )}
                    </ScrollView>

                    {/* Nested Projects / Sub-Categories inside selected Space */}
                    {browsingCategoryId && (
                      <View style={styles.nestedSection}>
                        <View style={[styles.nestedHeaderRow, isArabic && styles.rowRtl]}>
                          <View style={[styles.nestedBreadcrumb, isArabic && styles.rowRtl]}>
                            {browsingSubCategoryId && (
                              <TouchableOpacity
                                onPress={() => {
                                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                  setBrowsingSubCategoryId(undefined);
                                  setSelectedSubCategoryId(undefined);
                                  setSelectedProjectId(undefined);
                                }}
                                style={styles.nestedBackBtn}
                              >
                                <Ionicons
                                  name={isArabic ? 'chevron-forward' : 'chevron-back'}
                                  size={12}
                                  color="#C9A6F2"
                                />
                              </TouchableOpacity>
                            )}
                            <Text numberOfLines={1} ellipsizeMode="tail" style={styles.nestedSectionTitle}>
                              {browsingSubCategory
                                ? `${browsingCategory?.name || ''} / ${browsingSubCategory.name}`
                                : isArabic
                                ? `مشاريع ${browsingCategory?.name || ''}`
                                : `Projects in ${browsingCategory?.name || 'Space'}`}
                            </Text>
                          </View>

                          <View style={[styles.nestedActionGroup, isArabic && styles.rowRtl]}>
                            {hasSpaceOrProjectSelection && (
                              <TouchableOpacity
                                onPress={() => {
                                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                  setSelectedCategoryId(undefined);
                                  setSelectedSubCategoryId(undefined);
                                  setSelectedProjectId(undefined);
                                  setBrowsingCategoryId(undefined);
                                  setBrowsingSubCategoryId(undefined);
                                }}
                                style={styles.nestedClearBtn}
                              >
                                <Text style={styles.nestedClearText}>
                                  {isArabic ? 'إلغاء' : 'Clear'}
                                </Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              onPress={() => toggleOption(null)}
                              style={styles.nestedConfirmBtn}
                            >
                              <Text style={styles.nestedConfirmText}>
                                {isArabic ? 'تأكيد المساحة' : 'Use Space'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>

                        <ScrollView
                          horizontal
                          keyboardShouldPersistTaps="always"
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={[styles.horizontalScroll, isArabic && styles.rowRtl]}
                        >
                          {browsingSubCategoryId ? (
                            subCategoryProjects.length > 0 ? (
                              subCategoryProjects.map((proj: any) => {
                                const isProjActive = selectedProjectId === proj._id;
                                return (
                                  <TouchableOpacity
                                    key={proj._id}
                                    onPress={() => {
                                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                      setSelectedCategoryId(browsingCategoryId);
                                      setSelectedSubCategoryId(browsingSubCategoryId);
                                      setSelectedProjectId(isProjActive ? undefined : proj._id);
                                      if (!isProjActive) toggleOption(null);
                                    }}
                                    style={[
                                      styles.popChip,
                                      styles.nestedChip,
                                      isProjActive && styles.popChipActive,
                                    ]}
                                  >
                                    <Ionicons
                                      name={(proj.icon || 'rocket-outline') as any}
                                      size={13}
                                      color={isProjActive ? '#141311' : proj.color || '#38bdf8'}
                                      style={{ flexShrink: 0 }}
                                    />
                                    <Text
                                      numberOfLines={1}
                                      ellipsizeMode="tail"
                                      style={[
                                        styles.popChipText,
                                        isProjActive && styles.popChipTextActive,
                                      ]}
                                    >
                                      {proj.name}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })
                            ) : (
                              <Text style={styles.emptyText}>
                                {isArabic ? 'لا توجد مشاريع في هذا القسم' : 'No projects in this sub-category'}
                              </Text>
                            )
                          ) : (spaceDirectProjects.length > 0 || spaceSubCategories.length > 0) ? (
                            <>
                              {spaceDirectProjects.map((proj: any) => {
                                const isProjActive = selectedProjectId === proj._id;
                                return (
                                  <TouchableOpacity
                                    key={proj._id}
                                    onPress={() => {
                                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                      setSelectedCategoryId(browsingCategoryId);
                                      setSelectedSubCategoryId(undefined);
                                      setSelectedProjectId(isProjActive ? undefined : proj._id);
                                      if (!isProjActive) toggleOption(null);
                                    }}
                                    style={[
                                      styles.popChip,
                                      styles.nestedChip,
                                      isProjActive && styles.popChipActive,
                                    ]}
                                  >
                                    <Ionicons
                                      name={(proj.icon || 'rocket-outline') as any}
                                      size={13}
                                      color={isProjActive ? '#141311' : proj.color || '#38bdf8'}
                                      style={{ flexShrink: 0 }}
                                    />
                                    <Text
                                      numberOfLines={1}
                                      ellipsizeMode="tail"
                                      style={[
                                        styles.popChipText,
                                        isProjActive && styles.popChipTextActive,
                                      ]}
                                    >
                                      {proj.name}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}

                              {spaceSubCategories.map((sub: any) => {
                                const isSubActive = selectedSubCategoryId === sub._id;
                                return (
                                  <TouchableOpacity
                                    key={sub._id}
                                    onPress={() => {
                                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                                      setBrowsingSubCategoryId(sub._id);
                                      setSelectedCategoryId(browsingCategoryId);
                                      setSelectedSubCategoryId(sub._id);
                                      setSelectedProjectId(undefined);
                                    }}
                                    style={[
                                      styles.popChip,
                                      styles.nestedChip,
                                      isSubActive && styles.popChipActive,
                                    ]}
                                  >
                                    <Ionicons
                                      name={(sub.icon || 'layers-outline') as any}
                                      size={13}
                                      color={isSubActive ? '#141311' : sub.color || '#C9A6F2'}
                                      style={{ flexShrink: 0 }}
                                    />
                                    <Text
                                      numberOfLines={1}
                                      ellipsizeMode="tail"
                                      style={[
                                        styles.popChipText,
                                        isSubActive && styles.popChipTextActive,
                                      ]}
                                    >
                                      {sub.name}
                                    </Text>
                                    <Ionicons
                                      name={isArabic ? 'chevron-back' : 'chevron-forward'}
                                      size={11}
                                      color={isSubActive ? '#141311' : 'rgba(255, 255, 255, 0.55)'}
                                      style={{ flexShrink: 0 }}
                                    />
                                  </TouchableOpacity>
                                );
                              })}
                            </>
                          ) : (
                            <Text style={styles.emptyText}>
                              {isArabic ? 'تم اختيار المساحة • لا توجد مشاريع بداخلها' : 'Space selected • No projects inside'}
                            </Text>
                          )}
                        </ScrollView>
                      </View>
                    )}
                  </View>
                )}

                {/* 5. GOAL OPTION (Current Month Goals Only) */}
                {activeOption === 'goal' && (
                  <ScrollView
                    horizontal
                    keyboardShouldPersistTaps="always"
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={[styles.horizontalScroll, isArabic && styles.rowRtl]}
                  >
                    {currentMonthGoals.length > 0 ? (
                      currentMonthGoals.map((g: any) => {
                        const isActive = selectedGoalId === g._id;
                        return (
                          <TouchableOpacity
                            key={g._id}
                            onPress={() => {
                              setSelectedGoalId(isActive ? undefined : g._id);
                              toggleOption(null);
                            }}
                            style={[
                              styles.popChip,
                              isActive && styles.popChipActive,
                            ]}
                          >
                            <Ionicons
                              name="trophy"
                              size={13}
                              color={isActive ? '#000000' : '#f59e0b'}
                              style={{ flexShrink: 0 }}
                            />
                            <Text
                              numberOfLines={1}
                              ellipsizeMode="tail"
                              style={[
                                styles.popChipText,
                                isActive && styles.popChipTextActive,
                                { maxWidth: 150 },
                              ]}
                            >
                              {g.text}
                            </Text>
                          </TouchableOpacity>
                        );
                      })
                    ) : (
                      <Text style={styles.emptyText}>
                        {isArabic ? 'لا توجد أهداف للشهر الحالي' : 'No goals for this month'}
                      </Text>
                    )}
                  </ScrollView>
                )}

                {/* 6. SUBTASKS OPTION */}
                {activeOption === 'subtasks' && (
                  <View>
                    {subtasks.length > 0 && (
                      <ScrollView
                        style={styles.subtasksList}
                        contentContainerStyle={{ gap: 6 }}
                        keyboardShouldPersistTaps="always"
                        nestedScrollEnabled
                        showsVerticalScrollIndicator={false}
                      >
                        {subtasks.map((st, idx) => (
                          <View
                            key={idx}
                            style={[styles.subtaskRow, isArabic && styles.rowRtl]}
                          >
                            <Ionicons name="ellipse-outline" size={13} color="#C9A6F2" />
                            <Text
                              style={[
                                styles.subtaskText,
                                isArabic && { textAlign: 'right' },
                              ]}
                            >
                              {st}
                            </Text>
                            <TouchableOpacity
                              onPress={() => handleRemoveSubtask(idx)}
                              style={styles.subtaskDeleteBtn}
                            >
                              <Ionicons name="close-circle" size={15} color="rgba(255, 255, 255, 0.4)" />
                            </TouchableOpacity>
                          </View>
                        ))}
                      </ScrollView>
                    )}

                    <View style={[styles.subtaskInputRow, isArabic && styles.rowRtl]}>
                      <TextInput
                        ref={subtaskInputRef}
                        value={newSubtaskText}
                        onChangeText={setNewSubtaskText}
                        placeholder={isArabic ? 'اكتب مهمة فرعية...' : 'Type a subtask...'}
                        placeholderTextColor="rgba(255, 255, 255, 0.4)"
                        style={[
                          styles.subtaskTextInput,
                          isArabic && { textAlign: 'right' },
                        ]}
                        returnKeyType="done"
                        onSubmitEditing={handleAddSubtask}
                      />
                      <TouchableOpacity
                        onPress={handleAddSubtask}
                        disabled={!newSubtaskText.trim()}
                        style={[
                          styles.subtaskAddBtn,
                          !newSubtaskText.trim() && { opacity: 0.4 },
                        ]}
                      >
                        <Ionicons name="add" size={16} color="#FFFFFF" />
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </ScrollView>
            </View>
          )}

          {/* ======================================================== */}
          {/* MAIN QUICK TASK CAPSULE (Matching Reference UI!) */}
          {/* ======================================================== */}
          <View style={styles.mainCapsule}>
            {/* Top: Task Title Text Input */}
            <TextInput
              ref={inputRef}
              value={title}
              onChangeText={setTitle}
              placeholder={isArabic ? 'ما الذي تريد إنجازه؟' : 'What needs doing?'}
              placeholderTextColor="rgba(255, 255, 255, 0.40)"
              style={[
                styles.titleInput,
                isArabic && { textAlign: 'right' },
              ]}
              multiline={true}
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />

            {/* Inline sequential queue notice (zero popup friction) */}
            {timerDirection === 'down' && Boolean(timerMs && timerMs > 0) && overlapInfo.hasOverlap && (
              <View style={[styles.queueNotice, isArabic && styles.rowRtl]}>
                <Ionicons
                  name={scheduleMode === 'sequential' && !startImmediately ? 'git-commit-outline' : 'layers-outline'}
                  size={14}
                  color={scheduleMode === 'sequential' && !startImmediately ? '#4ADE80' : '#FBBF24'}
                />
                <Text style={[styles.queueNoticeText, isArabic && { textAlign: 'right' }]} numberOfLines={1}>
                  {scheduleMode === 'sequential' && !startImmediately
                    ? (() => {
                        const dt = new Date(overlapInfo.suggestedStartMs);
                        const mins = dt.getHours() * 60 + dt.getMinutes();
                        return isArabic
                          ? `مجدولة بعد "${overlapInfo.conflictingTaskTitle || ''}" · ${formatTimeOfDay(mins, true)}`
                          : `Queued after "${overlapInfo.conflictingTaskTitle || ''}" · ${formatTimeOfDay(mins, false)}`;
                      })()
                    : isArabic
                    ? `بالتوازي مع "${overlapInfo.conflictingTaskTitle || ''}"`
                    : `Running alongside "${overlapInfo.conflictingTaskTitle || ''}"`}
                </Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    if (scheduleMode === 'sequential' && !startImmediately) {
                      setScheduleMode('concurrent');
                    } else {
                      setScheduleMode('sequential');
                      setStartImmediately(false);
                    }
                  }}
                  style={styles.queueTogglePill}
                >
                  <Text style={styles.queueToggleText}>
                    {scheduleMode === 'sequential' && !startImmediately
                      ? isArabic
                        ? 'في نفس الوقت'
                        : 'Run same time'
                      : isArabic
                      ? 'بعدها'
                      : 'Queue after'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Bottom Row: Icons (without text) on Left + Submit Button on Right */}
            <View style={[styles.toolsRow, isArabic && styles.rowRtl]}>
              {/* Left: Row of clean icons without text */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="always"
                style={styles.iconsScroll}
                contentContainerStyle={[styles.iconsGroup, isArabic && styles.iconsGroupRtl]}
              >
                {/* 1. Date Icon */}
                <TouchableOpacity
                  onPress={() => toggleOption('date')}
                  hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                  style={[
                    styles.iconBtn,
                    activeOption === 'date' && styles.iconBtnActive,
                    !isToday && styles.iconBtnHighlighted,
                  ]}
                  accessibilityLabel="Date"
                >
                  <Ionicons
                    name="calendar-outline"
                    size={19}
                    color={!isToday ? '#10b981' : activeOption === 'date' ? '#C9A6F2' : 'rgba(255, 255, 255, 0.70)'}
                  />
                  {!isToday && <View style={[styles.activeDot, { backgroundColor: '#10b981' }]} />}
                </TouchableOpacity>

                {/* 2. Timer / Clock Icon */}
                <TouchableOpacity
                  onPress={() => toggleOption('timer')}
                  hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                  style={[
                    styles.iconBtn,
                    activeOption === 'timer' && styles.iconBtnActive,
                    Boolean(timerMs || timerDirection === 'up') && styles.iconBtnHighlighted,
                  ]}
                  accessibilityLabel="Timer"
                >
                  <Ionicons
                    name="time-outline"
                    size={19}
                    color={Boolean(timerMs || timerDirection === 'up') ? '#ff8a00' : activeOption === 'timer' ? '#C9A6F2' : 'rgba(255, 255, 255, 0.70)'}
                  />
                  {Boolean(timerMs || timerDirection === 'up') && (
                    <View style={[styles.activeDot, { backgroundColor: '#ff8a00' }]} />
                  )}
                </TouchableOpacity>

                {/* 3. Priority Flag Icon */}
                <TouchableOpacity
                  onPress={() => toggleOption('priority')}
                  hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                  style={[
                    styles.iconBtn,
                    activeOption === 'priority' && styles.iconBtnActive,
                    priority ? styles.iconBtnHighlighted : null,
                  ]}
                  accessibilityLabel="Priority"
                >
                  <Ionicons
                    name={priority ? 'flag' : 'flag-outline'}
                    size={19}
                    color={
                      priority === 'Urgent'
                        ? '#f43f5e'
                        : priority === 'High'
                        ? '#ef4444'
                        : priority === 'Medium'
                        ? '#f59e0b'
                        : priority === 'Low'
                        ? '#3b82f6'
                        : activeOption === 'priority'
                        ? '#C9A6F2'
                        : 'rgba(255, 255, 255, 0.70)'
                    }
                  />
                </TouchableOpacity>

                {/* 4. Folder / Space Icon */}
                <TouchableOpacity
                  onPress={() => toggleOption('project')}
                  hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                  style={[
                    styles.iconBtn,
                    activeOption === 'project' && styles.iconBtnActive,
                    hasSpaceOrProjectSelection ? styles.iconBtnHighlighted : null,
                  ]}
                  accessibilityLabel="Project"
                >
                  <Ionicons
                    name={hasSpaceOrProjectSelection ? 'folder' : 'folder-outline'}
                    size={19}
                    color={hasSpaceOrProjectSelection ? '#38bdf8' : activeOption === 'project' ? '#C9A6F2' : 'rgba(255, 255, 255, 0.70)'}
                  />
                  {hasSpaceOrProjectSelection && (
                    <View style={[styles.activeDot, { backgroundColor: '#38bdf8' }]} />
                  )}
                </TouchableOpacity>

                {/* 5. Goal Icon */}
                <TouchableOpacity
                  onPress={() => toggleOption('goal')}
                  hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                  style={[
                    styles.iconBtn,
                    activeOption === 'goal' && styles.iconBtnActive,
                    selectedGoalId ? styles.iconBtnHighlighted : null,
                  ]}
                  accessibilityLabel="Goal"
                >
                  <Ionicons
                    name={selectedGoalId ? 'trophy' : 'trophy-outline'}
                    size={18}
                    color={selectedGoalId ? '#f59e0b' : activeOption === 'goal' ? '#C9A6F2' : 'rgba(255, 255, 255, 0.70)'}
                  />
                  {selectedGoalId && (
                    <View style={[styles.activeDot, { backgroundColor: '#f59e0b' }]} />
                  )}
                </TouchableOpacity>

                {/* 6. Subtasks Icon */}
                <TouchableOpacity
                  onPress={() => toggleOption('subtasks')}
                  hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
                  style={[
                    styles.iconBtn,
                    activeOption === 'subtasks' && styles.iconBtnActive,
                    subtasks.length > 0 ? styles.iconBtnHighlighted : null,
                  ]}
                  accessibilityLabel="Subtasks"
                >
                  <Ionicons
                    name="list-outline"
                    size={19}
                    color={subtasks.length > 0 ? '#10b981' : activeOption === 'subtasks' ? '#C9A6F2' : 'rgba(255, 255, 255, 0.70)'}
                  />
                  {subtasks.length > 0 && (
                    <View style={styles.badgeCount}>
                      <Text style={styles.badgeCountText}>{subtasks.length}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              </ScrollView>

              {/* Right: Start Now toggle + Circular Submit Button (↑) */}
              <View style={[styles.rightActionsGroup, isArabic && styles.rowRtl]}>
                <TouchableOpacity
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setStartImmediately((prev) => {
                      const next = !prev;
                      if (next) setScheduleMode('concurrent');
                      return next;
                    });
                  }}
                  style={[
                    styles.startNowPill,
                    startImmediately && styles.startNowPillActive,
                    isArabic && styles.rowRtl,
                  ]}
                  activeOpacity={0.82}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: startImmediately }}
                  accessibilityLabel={isArabic ? 'ابدأ الآن' : 'Start now'}
                >
                  <Ionicons
                    name={startImmediately ? 'play' : 'play-outline'}
                    size={13}
                    color={startImmediately ? '#16270E' : 'rgba(255, 255, 255, 0.78)'}
                  />
                  <Text
                    style={[
                      styles.startNowPillText,
                      startImmediately && styles.startNowPillTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    {isArabic ? 'الآن' : 'Now'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleSubmit}
                  disabled={!title.trim() || isSubmitting}
                  style={[
                    styles.submitBtn,
                    title.trim() ? (startImmediately ? styles.submitBtnLive : styles.submitBtnReady) : styles.submitBtnDisabled,
                  ]}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={startImmediately ? 'play' : 'arrow-up'}
                    size={startImmediately ? 17 : 20}
                    color={title.trim() ? (startImmediately ? '#16270E' : '#FFFFFF') : 'rgba(255, 255, 255, 0.35)'}
                  />
                </TouchableOpacity>
              </View>
            </View>
          </View>
      </View>

      {/* Custom Date Picker Modal */}
      {showDatePicker && (
        <DateTimePicker
          value={new Date(selectedDate)}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={(event, date) => {
            setShowDatePicker(Platform.OS === 'ios');
            if (date && (Platform.OS === 'ios' || event.type === 'set')) {
              setSelectedDate(startOfDay(date.getTime()));
              toggleOption(null);
            }
          }}
        />
      )}
    </KeyboardModalSheet>
  );
};

const styles = StyleSheet.create({
  floatingContainer: {
    width: '100%',
    maxHeight: '100%',
    flexShrink: 1,
  },
  popupCard: {
    flexShrink: 1,
    backgroundColor: '#1E1F25',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    padding: 14,
    marginBottom: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 12,
  },
  popupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  popupHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  popupTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#C9A6F2',
    letterSpacing: -0.2,
  },
  popupCloseBtn: {
    padding: 2,
  },
  popupBody: {
    width: '100%',
    flexShrink: 1,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  popChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: 190,
    overflow: 'hidden',
  },
  popChipActive: {
    backgroundColor: '#C9A6F2',
    borderColor: '#C9A6F2',
  },
  popChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.85)',
    flexShrink: 1,
  },
  popChipTextActive: {
    color: '#141311',
    fontWeight: '800',
  },
  nestedPickerContainer: {
    gap: 8,
  },
  nestedSection: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    paddingTop: 8,
    gap: 6,
  },
  nestedHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  nestedBreadcrumb: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    minWidth: 0,
  },
  nestedBackBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(201, 166, 242, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  nestedSectionTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.65)',
    flexShrink: 1,
  },
  nestedActionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  nestedClearBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
  },
  nestedClearText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#fca5a5',
  },
  nestedConfirmBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: 'rgba(56, 189, 248, 0.18)',
  },
  nestedConfirmText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#7dd3fc',
  },
  nestedChip: {
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
    borderColor: 'rgba(56, 189, 248, 0.22)',
  },
  horizontalScroll: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  emptyText: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.45)',
    fontStyle: 'italic',
    paddingVertical: 6,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 8,
  },
  toggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.10)',
  },
  toggleBtnActive: {
    backgroundColor: '#C9A6F2',
    borderColor: '#C9A6F2',
  },
  toggleBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.8)',
  },
  toggleBtnTextActive: {
    color: '#141311',
    fontWeight: '800',
  },
  subtasksList: {
    gap: 6,
    marginBottom: 8,
    maxHeight: 120,
  },
  subtaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  subtaskText: {
    flex: 1,
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  subtaskDeleteBtn: {
    padding: 2,
  },
  subtaskInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  subtaskTextInput: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
    fontSize: 12,
    color: '#FFFFFF',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  subtaskAddBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#C9A6F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mainCapsule: {
    backgroundColor: '#17181C',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 16,
  },
  titleInput: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
    minHeight: 38,
    maxHeight: 140,
    textAlignVertical: 'top',
    padding: 0,
    marginBottom: 10,
  },
  queueNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.35)',
    backgroundColor: 'rgba(74, 222, 128, 0.08)',
  },
  queueNoticeText: {
    flex: 1,
    minWidth: 0,
    fontSize: 11,
    fontWeight: '700',
    color: '#DCFCE7',
  },
  queueTogglePill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    flexShrink: 0,
  },
  queueToggleText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  toolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  iconsScroll: {
    flex: 1,
    minWidth: 0,
  },
  iconsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexGrow: 1,
  },
  iconsGroupRtl: {
    flexDirection: 'row-reverse',
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  iconBtnActive: {
    backgroundColor: 'rgba(201, 166, 242, 0.18)',
  },
  iconBtnHighlighted: {
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
  },
  activeDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  badgeCount: {
    position: 'absolute',
    top: 1,
    right: 1,
    backgroundColor: '#10b981',
    borderRadius: 8,
    minWidth: 14,
    height: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeCountText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#000000',
  },
  rightActionsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  startNowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    flexShrink: 0,
  },
  startNowPillActive: {
    backgroundColor: '#C8F135',
    borderColor: '#C8F135',
  },
  startNowPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: 'rgba(255, 255, 255, 0.80)',
  },
  startNowPillTextActive: {
    color: '#16270E',
  },
  submitBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  submitBtnReady: {
    backgroundColor: '#8E2CAC',
    shadowColor: '#8E2CAC',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 4,
  },
  submitBtnLive: {
    backgroundColor: '#C8F135',
    shadowColor: '#C8F135',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 4,
  },
  submitBtnDisabled: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
});

export default QuickAddTaskModal;
