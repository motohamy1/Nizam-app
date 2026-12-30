import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { useAuth } from '@/hooks/useAuth';
import { useOfflineQuery } from '@/hooks/useOfflineQuery';
import { useOfflineMutation } from '@/hooks/useOfflineMutation';
import { useDayWindow } from '@/hooks/useDayWindow';
import { formatDayKey, type SpongyActivityLog } from '@/hooks/useSpongyOrchestrator';
import { ActivityLogEditModal } from '@/components/spongy/ActivityLogEditModal';
import DayTimelineSchedule from '@/components/DayTimelineSchedule';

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
  /** Locks parent vertical scroll while a user drags a timeline card. */
  onDragLockChange?: (locked: boolean) => void;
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
  onDragLockChange,
}) => {
  const { userId } = useAuth();
  const { dayWindow, setDayWindow, showPrayers, setShowPrayers } = useDayWindow();
  const wrapperY = useRef(0);
  const [editingActivityLog, setEditingActivityLog] = useState<SpongyActivityLog | null>(null);

  const d = new Date(selectedDate);
  const dayKey = useMemo(() => formatDayKey(selectedDate), [selectedDate]);
  const homeDayTimeline = useQuery(
    (api as any).spongy?.getDayActivityTimeline,
    userId ? { userId, dayKey } : 'skip'
  ) as { logs?: SpongyActivityLog[] } | undefined;

  const updateActivityLogMut = useMutation((api as any).spongy?.updateActivityLog);
  const softDeleteActivityLogMut = useMutation((api as any).spongy?.softDeleteActivityLog);
  const activateActivityLogMut = useMutation((api as any).spongy?.activateActivityLog);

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
  const updateTodo = useOfflineMutation(api.todos.updateTodo, 'todos:updateTodo');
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
        activityLogs={homeDayTimeline?.logs || []}
        onPressActivityLog={(log) => setEditingActivityLog(log)}
        onToggleActivityLog={(log, nextCompleted) => {
          if (!log?._id) return;
          Promise.resolve(updateActivityLogMut({ id: log._id, isCompleted: nextCompleted })).catch(() => {});
          if (log.linkedTodoId) {
            updateStatus({
              id: log.linkedTodoId as any,
              status: nextCompleted ? 'done' : 'not_started',
            });
          }
        }}
        onDeleteActivityLog={(id) => softDeleteActivityLogMut({ id })}
        onDragLockChange={onDragLockChange}
        onMoveItem={async (item, newStartMs) => {
          if (item.source === 'todo' && item.rawItem?._id) {
            await updateTodo({
              id: item.rawItem._id,
              dueDate: newStartMs,
              date: newStartMs,
            });
          } else if (item.source === 'activityLog' && item.rawItem?._id) {
            const durMs =
              typeof item.rawItem.durationMs === 'number' && item.rawItem.durationMs > 0
                ? item.rawItem.durationMs
                : 30 * 60000;
            await updateActivityLogMut({
              id: item.rawItem._id,
              startTime: newStartMs,
              endTime: newStartMs + durMs,
              isFuzzyDuration: false,
            });
          }
        }}
      />
      <ActivityLogEditModal
        log={editingActivityLog}
        onClose={() => setEditingActivityLog(null)}
        isArabic={isArabic}
        onSave={(patch) => updateActivityLogMut(patch)}
        onDelete={(id) => softDeleteActivityLogMut({ id })}
        onMakeActive={async (log) => {
          if (!userId || !log?._id) return;
          await activateActivityLogMut({
            userId,
            logId: log._id,
            dayKey,
            nowMs: Date.now(),
          });
        }}
      />
    </View>
  );
};

export default HomeTimelineWidget;
