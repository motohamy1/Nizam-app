import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQuery } from '@/hooks/useOfflineQuery';
import { useOfflineMutation } from '@/hooks/useOfflineMutation';
import { useDayWindow } from '@/hooks/useDayWindow';
import DayTimelineSchedule from '@/components/DayTimelineSchedule';
import { formatDayKey, type SpongyActivityLog } from '@/hooks/useSpongyOrchestrator';
import { ActivityLogEditModal } from '@/components/spongy/ActivityLogEditModal';

export const PURPLE_ACCENT = '#A084E8';
export const SECTION_VIOLET = '#C084FC';

interface HomeTimelineWidgetProps {
  selectedDate: number;
  isToday: boolean;
  tasks: any[];
  isArabic: boolean;
  t: any;
  onRunTask: (task: any) => void;
  onPauseTask: (task: any) => void;
  onOpenTaskDetails: (id: any) => void;
  /** Called once with the y position (inside the page scroll) of the NOW line. */
  onScrollToNow?: (y: number) => void;
}

/** The home page's primary day view: a view-only Timeline that scrolls with the page. */
export const HomeTimelineWidget: React.FC<HomeTimelineWidgetProps> = ({
  selectedDate,
  isToday,
  tasks,
  isArabic,
  t,
  onRunTask,
  onPauseTask,
  onOpenTaskDetails,
  onScrollToNow,
}) => {
  const { userId } = useAuth();
  const { dayWindow, setDayWindow, showPrayers, setShowPrayers } = useDayWindow();
  const wrapperY = useRef(0);
  const [editingLog, setEditingLog] = useState<SpongyActivityLog | null>(null);

  const selectedDayKey = useMemo(() => formatDayKey(selectedDate), [selectedDate]);
  const dayTimeline = useQuery(
    (api as any).spongy?.getDayActivityTimeline,
    userId ? { userId, dayKey: selectedDayKey } : 'skip'
  ) as { logs?: SpongyActivityLog[] } | undefined;

  const updateActivityLog = useMutation((api as any).spongy?.updateActivityLog);
  const softDeleteActivityLog = useMutation((api as any).spongy?.softDeleteActivityLog);

  const d = new Date(selectedDate);
  const checklistItems = useOfflineQuery<any[]>(
    'home.plannerItems_checklist',
    api.projects.getPlannerItems,
    userId ? { userId, date: selectedDate, listType: 'checklist' } : 'skip'
  );
  const bulletItems = useOfflineQuery<any[]>(
    'home.plannerItems_bullet',
    api.projects.getPlannerItems,
    userId ? { userId, date: selectedDate, listType: 'bullet' } : 'skip'
  );

  const updateStatus = useOfflineMutation(api.todos.updateStatus, 'todos:updateStatus');
  const addTodo = useOfflineMutation(api.todos.addTodo, 'todos:addTodo');
  const deleteTodo = useOfflineMutation(api.todos.deleteTodo, 'todos:deleteTodo');
  const addPlannerItem = useOfflineMutation(api.projects.addPlannerItem, 'projects:addPlannerItem');
  const updatePlannerItem = useOfflineMutation(api.projects.updatePlannerItem, 'projects:updatePlannerItem');
  const deletePlannerItem = useOfflineMutation(api.projects.deletePlannerItem, 'projects:deletePlannerItem');

  const handleNowOffset = useCallback(
    (y: number) => {
      if (isToday) onScrollToNow?.(wrapperY.current + y);
    },
    [isToday, onScrollToNow]
  );

  return (
    <View
      style={{ marginTop: 18 }}
      onLayout={(e) => {
        wrapperY.current = e.nativeEvent.layout.y;
      }}
    >
      <DayTimelineSchedule
        mode="view"
        variant="bento"
        title={isArabic ? 'جدول اليوم' : isToday ? "Today's Timeline" : 'Day Timeline'}
        year={d.getFullYear()}
        month={d.getMonth()}
        day={d.getDate()}
        selectedDateTs={selectedDate}
        tasks={tasks}
        checklistItems={checklistItems || []}
        bulletItems={bulletItems || []}
        toggleItems={[]}
        isArabic={isArabic}
        t={t}
        dayWindow={dayWindow}
        onChangeDayWindow={setDayWindow}
        showPrayers={showPrayers}
        onChangeShowPrayers={setShowPrayers}
        onToggleTodo={(id, currentStatus) =>
          updateStatus({ id, status: currentStatus === 'done' ? 'not_started' : 'done' })
        }
        onTogglePlannerItem={(id, isCompleted) => updatePlannerItem({ id, isCompleted: !isCompleted })}
        onDeleteTodo={(id) => deleteTodo({ id })}
        onDeletePlannerItem={(id) => deletePlannerItem({ id })}
        onAddTodo={async (payload) => {
          if (!userId) return;
          return await addTodo({ userId, ...payload });
        }}
        onAddPlannerItem={async (payload) => {
          if (!userId) return;
          return await addPlannerItem({ userId, ...payload });
        }}
        onOpenTaskDetails={onOpenTaskDetails}
        onRunTask={onRunTask}
        onPauseTask={onPauseTask}
        onNowOffset={handleNowOffset}
        activityLogs={dayTimeline?.logs || []}
        onPressActivityLog={(log) => setEditingLog(log)}
        onDeleteActivityLog={(id) => softDeleteActivityLog({ id })}
      />
      <ActivityLogEditModal
        log={editingLog}
        onClose={() => setEditingLog(null)}
        isArabic={isArabic}
        onSave={(patch) => updateActivityLog(patch)}
        onDelete={(id) => softDeleteActivityLog({ id })}
      />
    </View>
  );
};

export default HomeTimelineWidget;
