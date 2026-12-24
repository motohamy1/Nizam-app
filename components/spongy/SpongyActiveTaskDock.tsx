import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { isExplicitClockTime } from '@/utils/timerActions';
import {
  MONO_FONT,
  format24hTime,
  formatDurationCompact,
  getSpongyPalette,
} from './spongyTheme';
import type { WheelGeometry } from './spongyWheelGeometry';

interface SpongyActiveTaskDockProps {
  geometry: WheelGeometry;
  todayUnfinishedTasks: any[];
  nowMs: number;
  isArabic: boolean;
  onRunTask: (task: any) => void;
  onPauseTask: (task: any) => void;
  onCompleteTask: (task: any) => void;
  onOpenTaskDetails: (id: any) => void;
}

function formatTimerClock(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getTaskTimerDisplay(
  task: any,
  nowMs: number
): { label: string | null } {
  const duration = typeof task?.timerDuration === 'number' ? task.timerDuration : 0;
  const isCountDown = duration > 0 && task?.timerDirection !== 'up';

  if (task?.status === 'in_progress' && typeof task?.timerStartTime === 'number') {
    const elapsed = Math.max(0, nowMs - task.timerStartTime);
    if (isCountDown) {
      return { label: formatTimerClock(Math.max(0, duration - elapsed)) };
    }
    return { label: formatTimerClock(elapsed) };
  }

  if (task?.status === 'paused') {
    const pausedVal = typeof task?.timeLeftAtPause === 'number' ? task.timeLeftAtPause : undefined;
    if (isCountDown) {
      return { label: formatTimerClock(pausedVal !== undefined ? Math.max(0, pausedVal) : duration) };
    }
    if (pausedVal !== undefined && pausedVal > 0) {
      return { label: formatTimerClock(pausedVal) };
    }
    return { label: '00:00' };
  }

  return { label: null };
}

export const SpongyActiveTaskDock: React.FC<SpongyActiveTaskDockProps> = ({
  geometry,
  todayUnfinishedTasks,
  nowMs,
  isArabic,
  onRunTask,
  onPauseTask,
  onCompleteTask,
  onOpenTaskDetails,
}) => {
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const [listOpen, setListOpen] = useState(false);

  const sortedUnfinished = useMemo(() => {
    const rank = (status?: string) => {
      if (status === 'in_progress') return 0;
      if (status === 'paused') return 1;
      return 2;
    };
    return [...todayUnfinishedTasks].sort((a, b) => {
      const rDiff = rank(a.status) - rank(b.status);
      if (rDiff !== 0) return rDiff;
      const aClock = isExplicitClockTime(a.dueDate) ? a.dueDate : Infinity;
      const bClock = isExplicitClockTime(b.dueDate) ? b.dueDate : Infinity;
      if (aClock !== bClock) return aClock - bClock;
      return (b._creationTime || 0) - (a._creationTime || 0);
    });
  }, [todayUnfinishedTasks]);

  if (sortedUnfinished.length === 0) return null;

  const rowDir = isArabic ? styles.rowRtl : undefined;
  const textAlign = isArabic ? 'right' : 'left';

  return (
    <>
      <View
        pointerEvents="box-none"
        style={[
          styles.anchor,
          { top: (geometry.insetTop > 0 ? geometry.insetTop + 4 : 8) + 5 },
          isArabic ? { left: 58 } : { right: 58 },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setListOpen(true);
          }}
          accessibilityLabel={
            isArabic
              ? `مهام اليوم (${sortedUnfinished.length})`
              : `Today's tasks (${sortedUnfinished.length})`
          }
          style={[
            styles.tasksBadge,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}
        >
          <Ionicons name="list-outline" size={15} color={palette.lavender} />
          <View style={[styles.countBadge, { backgroundColor: palette.lime }]}>
            <Text style={[styles.countBadgeText, { color: palette.onLime }]}>
              {sortedUnfinished.length > 9 ? '9+' : sortedUnfinished.length}
            </Text>
          </View>
        </TouchableOpacity>
      </View>

      <Modal
        visible={listOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setListOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setListOpen(false)}
          />
          <View
            style={[
              styles.sheetCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={[styles.sheetHeader, rowDir]}>
              <View style={[styles.sheetHeaderLeft, rowDir]}>
                <Ionicons
                  name="checkmark-done-outline"
                  size={16}
                  color={palette.lavender}
                />
                <Text style={[styles.sheetTitle, { color: palette.ink }]}>
                  {isArabic
                    ? `مهام اليوم (${sortedUnfinished.length})`
                    : `Today's Tasks (${sortedUnfinished.length})`}
                </Text>
              </View>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setListOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={[
                  styles.closeBtn,
                  {
                    backgroundColor: palette.surfaceHigh,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Ionicons name="close" size={15} color={palette.inkMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.sheetList}
              contentContainerStyle={styles.sheetListContent}
              showsVerticalScrollIndicator={false}
            >
              {sortedUnfinished.map((task) => {
                const taskRunning = task.status === 'in_progress';
                const taskPaused = task.status === 'paused';
                const taskTimer = getTaskTimerDisplay(task, nowMs);
                const rowAccent = taskRunning
                  ? palette.lime
                  : taskPaused
                  ? palette.cream
                  : palette.lavender;
                const rowAccentInk = taskRunning
                  ? palette.onLime
                  : taskPaused
                  ? palette.onCream
                  : palette.onLavender;
                const timeTag = isExplicitClockTime(task.dueDate)
                  ? format24hTime(task.dueDate)
                  : isArabic
                  ? 'أي وقت'
                  : 'Anytime';

                return (
                  <Pressable
                    key={task._id}
                    onPress={() => {
                      setListOpen(false);
                      onOpenTaskDetails(task._id);
                    }}
                    style={[
                      styles.sheetRow,
                      {
                        backgroundColor: palette.surfaceHigh,
                        borderColor: taskRunning ? palette.lime : palette.border,
                      },
                      (taskRunning || taskPaused) &&
                        (isArabic
                          ? { borderRightWidth: 3, borderRightColor: rowAccent }
                          : { borderLeftWidth: 3, borderLeftColor: rowAccent }),
                      rowDir,
                    ]}
                  >
                    <View
                      style={[
                        styles.sheetRowInfo,
                        isArabic ? styles.alignEnd : styles.alignStart,
                      ]}
                    >
                      <Text
                        style={[
                          styles.sheetRowTitle,
                          { color: palette.ink, textAlign },
                        ]}
                        numberOfLines={2}
                      >
                        {task.text}
                      </Text>
                      <View style={[styles.sheetRowMeta, rowDir]}>
                        <Text
                          style={[
                            styles.sheetRowTag,
                            {
                              color:
                                taskRunning || taskPaused
                                  ? rowAccent
                                  : palette.inkMuted,
                            },
                          ]}
                        >
                          {taskRunning
                            ? isArabic
                              ? 'نشط'
                              : 'LIVE'
                            : taskPaused
                            ? isArabic
                              ? 'متوقف'
                              : 'PAUSED'
                            : timeTag}
                        </Text>
                        {taskTimer.label ? (
                          <Text
                            style={[
                              styles.sheetRowTag,
                              { color: palette.ink },
                            ]}
                          >
                            {taskTimer.label}
                          </Text>
                        ) : task.timerDuration ? (
                          <Text
                            style={[
                              styles.sheetRowTag,
                              { color: palette.inkMuted },
                            ]}
                          >
                            {formatDurationCompact(task.timerDuration, isArabic)}
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    <View style={[styles.sheetRowActions, rowDir]}>
                      <TouchableOpacity
                        activeOpacity={0.84}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          if (taskRunning) onPauseTask(task);
                          else onRunTask(task);
                        }}
                        style={[
                          styles.sheetActionBtn,
                          { backgroundColor: rowAccent },
                        ]}
                        accessibilityLabel={
                          taskRunning
                            ? isArabic
                              ? 'إيقاف مؤقت'
                              : 'Pause'
                            : taskPaused
                            ? isArabic
                              ? 'متابعة'
                              : 'Continue'
                            : isArabic
                            ? 'ابدأ'
                            : 'Start'
                        }
                      >
                        <Ionicons
                          name={taskRunning ? 'pause' : 'play'}
                          size={13}
                          color={rowAccentInk}
                        />
                      </TouchableOpacity>

                      <TouchableOpacity
                        activeOpacity={0.84}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          onCompleteTask(task);
                        }}
                        style={[
                          styles.sheetActionBtn,
                          styles.ghostPill,
                          {
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                          },
                        ]}
                        accessibilityLabel={isArabic ? 'إنهاء المهمة' : 'Finish task'}
                      >
                        <Ionicons
                          name="checkmark"
                          size={14}
                          color={palette.ink}
                        />
                      </TouchableOpacity>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    zIndex: 32,
  },
  ghostPill: {
    borderWidth: 1,
  },
  tasksBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },
  countBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontFamily: MONO_FONT,
    fontSize: 9,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  alignStart: {
    alignItems: 'flex-start',
  },
  alignEnd: {
    alignItems: 'flex-end',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(14, 15, 20, 0.48)',
  },
  sheetCard: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '68%',
    borderRadius: 22,
    borderWidth: 1,
    padding: 16,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.38,
    shadowRadius: 24,
    elevation: 16,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sheetHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetList: {
    flexGrow: 0,
  },
  sheetListContent: {
    gap: 8,
    paddingBottom: 4,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sheetRowInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  sheetRowTitle: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
  },
  sheetRowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sheetRowTag: {
    fontFamily: MONO_FONT,
    fontSize: 9.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  sheetRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  sheetActionBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
