import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated as RNAnimated,
  Image,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/convex/_generated/api';
import { useOfflineQuery } from '@/hooks/useOfflineQuery';
import {
  formatDayKey,
  type SpongyCatchUpItem,
  useSpongyOrchestrator,
} from '@/hooks/useSpongyOrchestrator';
import { SpongyChatDrawer } from './SpongyChatDrawer';
import { SpongyRecordingOverlay } from './SpongyRecordingOverlay';
import { MONO_FONT, getSpongyPalette } from './spongyTheme';
import { clearPendingOverlay } from '@/utils/offlineStorage';
import { shouldOpenChatAfterVoice } from '@/utils/voiceChatRouting';

const STORAGE_KEY = 'nizam_floating_spongy_pos_v1';
const HINT_KEY = 'nizam_floating_spongy_hint_seen_v2';
const SEEN_PENDING_KEY = 'nizam_floating_spongy_seen_v1';
const ORB_SIZE = 60;
const ORB_BACKING_SIZE = ORB_SIZE - 10;
const DRAG_THRESHOLD_PX = 10;
const LONG_PRESS_MS = 380;
const SPONGY_IMG = require('@/assets/images/spongy/spongy-floating.png');

interface FloatingSpongyOrbProps {
  visible?: boolean;
}

/**
 * Draggable circular Spongy AI orb floating across tabs:
 * - Tap: opens Spongy Chat & Pending AI Actions drawer in place.
 * - Long-press: launches the premium audio-reactive SpongyRecordingOverlay.
 * - Drag: move anywhere and persist position.
 * - Pulses with an expanding halo + badge whenever AI actions or catch-ups await user review.
 */
export const FloatingSpongyOrb: React.FC<FloatingSpongyOrbProps> = ({
  visible = true,
}) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { isDarkMode } = useTheme();
  const palette = getSpongyPalette(isDarkMode);
  const { userId, language } = useAuth();
  const isArabic = language === 'ar';

  const todayDayKey = useMemo(() => formatDayKey(Date.now()), []);
  const spongy = useSpongyOrchestrator(
    visible ? userId : null,
    todayDayKey,
    language
  );

  const defaultX = isArabic ? 16 : width - ORB_SIZE - 16;
  const defaultY = height - insets.bottom - 164;

  const pan = useRef(new RNAnimated.ValueXY({ x: defaultX, y: defaultY })).current;
  const posRef = useRef({ x: defaultX, y: defaultY });
  const dragStartRef = useRef({ x: defaultX, y: defaultY });
  const movedRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressedRef = useRef(false);
  const pulseAnim = useRef(new RNAnimated.Value(1)).current;
  const haloAnim = useRef(new RNAnimated.Value(0)).current;

  const [isDragging, setIsDragging] = useState(false);
  const [transientPill, setTransientPill] = useState<string | null>(null);
  const [orbOnLeft, setOrbOnLeft] = useState(isArabic);
  const [showFirstHint, setShowFirstHint] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [revisingPlanMsgId, setRevisingPlanMsgId] = useState<string | null>(null);
  const [recordingOverlayOpen, setRecordingOverlayOpen] = useState(false);
  const openChatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [seenStore, setSeenStore] = useState<{
    userId: string;
    keys: string[];
  } | null>(null);

  useEffect(() => {
    return () => {
      if (openChatTimerRef.current) {
        clearTimeout(openChatTimerRef.current);
      }
    };
  }, []);

  const liveTodos = useOfflineQuery<any[]>(
    'todos',
    api.todos.get,
    chatOpen && userId ? { userId } : 'skip'
  );

  const todosById = useMemo(() => {
    const map: Record<string, any> = {};
    for (const t of liveTodos || []) {
      if (t?._id) map[String(t._id)] = t;
    }
    return map;
  }, [liveTodos]);

  const todoStatusById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of liveTodos || []) {
      if (t?._id && t?.status) map[String(t._id)] = String(t.status);
    }
    return map;
  }, [liveTodos]);

  const pendingKeys = useMemo(() => {
    const keys = new Set<string>();
    const summary = spongy.catchUpItems;
    if (summary) {
      for (const item of [
        ...summary.runawayTimers,
        ...summary.autoCompleted,
        ...summary.overdueToday,
        ...summary.yesterdayUnfinished,
      ]) {
        keys.add(`catchup:${item._id}`);
      }
    }
    const msgs = spongy.snapshot?.messages || [];
    for (const msg of msgs) {
      if (msg.role !== 'spongy') continue;
      if (Array.isArray(msg.suggestedLinks)) {
        msg.suggestedLinks.forEach((s: any, idx: number) => {
          if (!s.resolved) keys.add(`link:${msg._id}:${s.id ?? idx}`);
        });
      }
      if (msg.overlapChoice && !msg.overlapChoice.resolvedMode) {
        keys.add(`overlap:${msg._id}`);
      }
    }
    return Array.from(keys);
  }, [spongy.catchUpItems, spongy.snapshot?.messages]);

  const seenLoaded = !userId || seenStore?.userId === userId;
  const seenPendingKeys = useMemo(
    () =>
      new Set<string>(
        seenLoaded && seenStore?.userId === userId ? seenStore.keys : []
      ),
    [seenLoaded, seenStore, userId]
  );

  const pendingActionCount = useMemo(
    () => pendingKeys.filter((key) => !seenPendingKeys.has(key)).length,
    [pendingKeys, seenPendingKeys]
  );

  useEffect(() => {
    if (!userId) return;
    let active = true;
    AsyncStorage.getItem(`${SEEN_PENDING_KEY}:${userId}`)
      .then((raw) => {
        if (!active) return;
        let keys: string[] = [];
        try {
          const parsed = raw ? JSON.parse(raw) : [];
          keys = Array.isArray(parsed) ? parsed : [];
        } catch {
          keys = [];
        }
        setSeenStore((prev) => {
          if (prev && prev.userId === userId) {
            return {
              userId,
              keys: Array.from(new Set([...keys, ...prev.keys])),
            };
          }
          return { userId, keys };
        });
      })
      .catch(() => {
        if (!active) return;
        setSeenStore((prev) =>
          prev && prev.userId === userId ? prev : { userId, keys: [] }
        );
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const markPendingSeen = useCallback(() => {
    if (!userId || pendingKeys.length === 0) return;
    setSeenStore({ userId, keys: pendingKeys });
    AsyncStorage.setItem(
      `${SEEN_PENDING_KEY}:${userId}`,
      JSON.stringify(pendingKeys)
    ).catch(() => {});
  }, [pendingKeys, userId]);

  useEffect(() => {
    if (!visible && spongy.recorder.isRecording) {
      spongy.cancelVoiceCapture().catch(() => {});
      setRecordingOverlayOpen(false);
    }
  }, [visible, spongy.recorder.isRecording, spongy.cancelVoiceCapture]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(HINT_KEY)
      .then((seen) => {
        if (active && !seen) setShowFirstHint(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const dismissHint = useCallback(() => {
    if (!showFirstHint) return;
    setShowFirstHint(false);
    AsyncStorage.setItem(HINT_KEY, '1').catch(() => {});
  }, [showFirstHint]);

  const clampPos = (x: number, y: number) => {
    const minX = 10;
    const maxX = Math.max(minX, width - ORB_SIZE - 10);
    const minY = insets.top + 14;
    const maxY = Math.max(minY, height - insets.bottom - ORB_SIZE - 78);
    return {
      x: Math.min(maxX, Math.max(minX, x)),
      y: Math.min(maxY, Math.max(minY, y)),
    };
  };

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          const clamped = clampPos(parsed.x, parsed.y);
          posRef.current = clamped;
          pan.setValue(clamped);
          setOrbOnLeft(clamped.x < width / 2);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);

  const hasPendingActions = seenLoaded && pendingActionCount > 0;
  const isRec = spongy.recorder.isRecording;
  const isProc = spongy.isProcessing;

  useEffect(() => {
    if (isRec || isProc) {
      const loop = RNAnimated.loop(
        RNAnimated.sequence([
          RNAnimated.timing(pulseAnim, {
            toValue: 1.09,
            duration: 480,
            useNativeDriver: true,
          }),
          RNAnimated.timing(pulseAnim, {
            toValue: 1,
            duration: 480,
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
      haloAnim.setValue(0);
      return () => loop.stop();
    }

    if (hasPendingActions) {
      const pulseLoop = RNAnimated.loop(
        RNAnimated.sequence([
          RNAnimated.timing(pulseAnim, {
            toValue: 1.07,
            duration: 850,
            useNativeDriver: true,
          }),
          RNAnimated.timing(pulseAnim, {
            toValue: 1,
            duration: 850,
            useNativeDriver: true,
          }),
        ])
      );
      haloAnim.setValue(0);
      const haloLoop = RNAnimated.loop(
        RNAnimated.timing(haloAnim, {
          toValue: 1,
          duration: 1700,
          useNativeDriver: true,
        })
      );
      pulseLoop.start();
      haloLoop.start();
      return () => {
        pulseLoop.stop();
        haloLoop.stop();
      };
    }

    pulseAnim.setValue(1);
    haloAnim.setValue(0);
    return undefined;
  }, [isRec, isProc, hasPendingActions, pulseAnim, haloAnim]);

  const showNotice = useCallback((text: string) => {
    setTransientPill(text);
    setTimeout(() => {
      setTransientPill((curr) => (curr === text ? null : curr));
    }, 3600);
  }, []);

  const startVoiceFlow = useCallback(async () => {
    dismissHint();
    if (!userId) {
      router.push('/(tabs)?homeMode=spongy' as any);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    const started = await spongy.startVoiceCapture();
    if (started) {
      setRecordingOverlayOpen(true);
    }
  }, [dismissHint, router, spongy, userId]);

  const handleSendRecording = useCallback(async () => {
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
    if (!res) return;
    if (shouldOpenChatAfterVoice(res, Boolean(revId))) {
      if (openChatTimerRef.current) clearTimeout(openChatTimerRef.current);
      openChatTimerRef.current = setTimeout(() => {
        setChatOpen(true);
      }, 300);
      return;
    }
    const count = Array.isArray(res.receiptItems) ? res.receiptItems.length : 0;
    if (count > 0) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showNotice(
        isArabic ? `✓ ${count} عملية` : `✓ ${count} op${count > 1 ? 's' : ''} applied`
      );
    } else if (res.offline) {
      showNotice(isArabic ? 'حُفظ أوفلاين' : 'Saved offline');
    } else if (res.reply) {
      showNotice(res.reply.slice(0, 64));
    }
  }, [isArabic, revisingPlanMsgId, showNotice, spongy]);

  const handleCancelRecording = useCallback(async () => {
    await spongy.cancelVoiceCapture();
    setRevisingPlanMsgId(null);
    setRecordingOverlayOpen(false);
  }, [spongy]);

  const handlePauseToggle = useCallback(() => {
    if (spongy.recorder.isPaused) {
      spongy.recorder.resumeRecording();
    } else {
      spongy.recorder.pauseRecording();
    }
  }, [spongy.recorder]);

  const handleTapRef = useRef<() => void>(() => {});
  handleTapRef.current = () => {
    dismissHint();
    if (!userId) {
      router.push('/(tabs)?homeMode=spongy' as any);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (spongy.recorder.isRecording) {
      setRecordingOverlayOpen(true);
      return;
    }
    markPendingSeen();
    setChatOpen(true);
  };

  const handleLongPressRef = useRef<() => void>(() => {});
  handleLongPressRef.current = () => {
    startVoiceFlow();
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > DRAG_THRESHOLD_PX || Math.abs(g.dy) > DRAG_THRESHOLD_PX,
      onPanResponderGrant: () => {
        dragStartRef.current = { ...posRef.current };
        movedRef.current = false;
        longPressedRef.current = false;
        longPressTimerRef.current = setTimeout(() => {
          if (!movedRef.current) {
            longPressedRef.current = true;
            handleLongPressRef.current();
          }
        }, LONG_PRESS_MS);
      },
      onPanResponderMove: (_, g) => {
        if (
          !movedRef.current &&
          (Math.abs(g.dx) > DRAG_THRESHOLD_PX || Math.abs(g.dy) > DRAG_THRESHOLD_PX)
        ) {
          movedRef.current = true;
          setIsDragging(true);
          if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
        }
        if (movedRef.current) {
          const next = clampPos(
            dragStartRef.current.x + g.dx,
            dragStartRef.current.y + g.dy
          );
          pan.setValue(next);
          posRef.current = next;
        }
      },
      onPanResponderRelease: () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        setIsDragging(false);
        if (movedRef.current) {
          const saved = clampPos(posRef.current.x, posRef.current.y);
          posRef.current = saved;
          pan.setValue(saved);
          setOrbOnLeft(saved.x < width / 2);
          AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(saved)).catch(() => {});
        } else if (!longPressedRef.current) {
          handleTapRef.current();
        }
      },
      onPanResponderTerminate: () => {
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        setIsDragging(false);
      },
    })
  ).current;

  const handleCatchUpLogDone = useCallback(
    async (item: SpongyCatchUpItem, durationMinutes: number) => {
      if (!userId) return;
      const durMs = durationMinutes * 60000;
      const endMs = item.dueDate ? Math.min(Date.now(), item.dueDate + durMs) : Date.now();
      const startMs = item.dueDate && item.dueDate < endMs ? item.dueDate : endMs - durMs;
      await spongy.mutations.logActivity({
        userId,
        dayKey: todayDayKey,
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
    },
    [spongy.mutations, todayDayKey, userId]
  );

  const handleCatchUpConfirmDone = useCallback(
    async (item: SpongyCatchUpItem) => {
      if (!userId) return;
      await spongy.mutations.confirmAutoCompleted({
        userId,
        todoId: item._id as any,
        nowMs: Date.now(),
      });
    },
    [spongy.mutations, userId]
  );

  const handleCatchUpMoveLater = useCallback(
    async (item: SpongyCatchUpItem) => {
      const nextDue = Date.now() + 2 * 3600000;
      await spongy.mutations.updateTodo({
        id: item._id as any,
        dueDate: nextDue,
        date: nextDue,
      });
    },
    [spongy.mutations]
  );

  const handleCatchUpMoveTomorrow = useCallback(
    async (item: SpongyCatchUpItem) => {
      const base = item.dueDate ? new Date(item.dueDate) : new Date();
      const tomorrow = new Date(Date.now() + 86400000);
      tomorrow.setHours(base.getHours() || 10, base.getMinutes() || 0, 0, 0);
      await spongy.mutations.updateTodo({
        id: item._id as any,
        dueDate: tomorrow.getTime(),
        date: tomorrow.getTime(),
      });
    },
    [spongy.mutations]
  );

  const handleConfirmLinkFromReceipt = useCallback(
    (suggestion: any, messageId: string) => {
      if (!suggestion?.activityLogId || !suggestion?.entityId) return;
      spongy.mutations.confirmLink({
        activityLogId: suggestion.activityLogId,
        entityKind: suggestion.entityKind,
        entityId: suggestion.entityId,
        messageId,
        suggestionId: suggestion.id,
      });
    },
    [spongy.mutations]
  );

  if (!visible) return null;

  const ringColor = isRec
    ? palette.rose
    : isProc
    ? palette.lavender
    : isDragging
    ? palette.lime
    : hasPendingActions
    ? '#F59E0B'
    : palette.lavender;

  const statusText = isProc && !recordingOverlayOpen
    ? isArabic
      ? 'جارٍ التنفيذ…'
      : 'Dispatching…'
    : transientPill
    ? transientPill
    : showFirstHint
    ? isArabic
      ? 'اضغط محادثة · مطوّل صوت · اسحب للنقل'
      : 'Tap: chat · Hold: voice · Drag: move'
    : null;

  const haloScale = haloAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.52],
  });
  const haloOpacity = haloAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.65, 0],
  });

  return (
    <>
      {!recordingOverlayOpen && (
      <RNAnimated.View
        pointerEvents="box-none"
        style={[
          styles.anchor,
          {
            transform: [{ translateX: pan.x }, { translateY: pan.y }],
          },
        ]}
      >
        <View
          pointerEvents="box-none"
          style={[
            styles.row,
            { flexDirection: orbOnLeft ? 'row' : 'row-reverse' },
          ]}
        >
          <View style={styles.orbWrap}>
            {hasPendingActions && !isRec && !isProc && (
              <RNAnimated.View
                pointerEvents="none"
                style={[
                  styles.pulseHalo,
                  {
                    borderColor: '#F59E0B',
                    opacity: haloOpacity,
                    transform: [{ scale: haloScale }],
                  },
                ]}
              />
            )}

            <View
              pointerEvents="none"
              style={[
                styles.orbBacking,
                {
                  backgroundColor: palette.accent,
                  shadowColor: ringColor,
                },
              ]}
            />

            <RNAnimated.View
              {...panResponder.panHandlers}
              style={[
                styles.orb,
                {
                  transform: [{ scale: isDragging ? 1.06 : pulseAnim }],
                },
              ]}
            >
              <Image
                source={SPONGY_IMG}
                style={styles.orbImg}
                resizeMode="contain"
              />
              {isRec && (
                <View style={[styles.liveDot, { backgroundColor: palette.rose }]} />
              )}
            </RNAnimated.View>

            {hasPendingActions && !isRec && (
              <View pointerEvents="none" style={styles.actionBadge}>
                <Text style={styles.actionBadgeText}>
                  {pendingActionCount > 9 ? '9+' : String(pendingActionCount)}
                </Text>
              </View>
            )}
          </View>

          {Boolean(statusText) && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => handleTapRef.current()}
              style={[
                styles.pill,
                {
                  backgroundColor: palette.surface,
                  borderColor: isProc ? palette.lavender : palette.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: palette.ink },
                ]}
                numberOfLines={1}
              >
                {statusText}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </RNAnimated.View>
      )}

      <SpongyRecordingOverlay
        visible={recordingOverlayOpen}
        isRecording={isRec}
        isPaused={spongy.recorder.isPaused}
        isProcessing={isProc || (recordingOverlayOpen && !isRec)}
        duration={spongy.recorder.duration}
        audioLevelShared={spongy.recorder.audioLevelShared}
        isArabic={isArabic}
        onPauseToggle={handlePauseToggle}
        onCancel={handleCancelRecording}
        onSend={handleSendRecording}
      />

      {chatOpen && (
        <SpongyChatDrawer
          visible
          onClose={() => setChatOpen(false)}
          messages={spongy.snapshot?.messages || []}
          queuedItems={spongy.offlineQueue.queuedItems}
          isProcessing={isProc}
          isArabic={isArabic}
          onSendText={(txt) => spongy.sendTextCapture(txt)}
          onUpdateTranscript={(id, transcript) =>
            spongy.mutations.updateTranscript({ id, transcript })
          }
          onUndoItem={(messageId, receiptItemId) =>
            spongy.mutations.undoReceipt({ messageId, receiptItemId })
          }
          onConfirmLink={handleConfirmLinkFromReceipt}
          onConfirmPlan={async (messageId, actions) => {
            await spongy.confirmPendingPlan(messageId, actions);
          }}
          onCancelPlan={async (messageId) => {
            await spongy.cancelPendingPlan(messageId);
          }}
          onRevisePlanByVoice={async (messageId) => {
            setChatOpen(false);
            setRevisingPlanMsgId(messageId);
            setTimeout(() => startVoiceFlow(), 180);
          }}
          onRevisePlanByText={async (messageId, editedTranscript) => {
            await spongy.sendTextCapture(editedTranscript, {
              previewMode: true,
              revisingMessageId: messageId,
            });
          }}
          todoStatusById={todoStatusById}
          todosById={todosById}
          hasTodosLoaded={liveTodos !== undefined}
          onActivateReceiptTarget={(item) => {
            if (!item?.targetId) return;
            if (item.kind === 'activity_log') {
              spongy.activateLog(item.targetId);
            } else if (item.kind === 'todo_created') {
              const matched = todosById[String(item.targetId)];
              if (matched && (matched.status === 'in_progress' || matched.status === 'done')) {
                return;
              }
              clearPendingOverlay(String(item.targetId));
              spongy.mutations.startTimer({ id: item.targetId });
            }
          }}
          onCompleteReceiptTarget={(item, todo) => {
            if (!item?.targetId) return;
            const actualDurationMs =
              todo &&
              typeof todo.timerDuration === 'number' &&
              todo.timerDuration > 0 &&
              todo.timerDirection !== 'up'
                ? todo.timerDuration
                : undefined;
            spongy.mutations.updateTodoStatus({
              id: item.targetId,
              status: 'done',
              ...(actualDurationMs ? { actualDurationMs } : {}),
            });
          }}
          onResolveOverlap={(messageId, newLogId, existingLogId, mode) =>
            spongy.mutations.resolveOverlap({
              messageId,
              newLogId,
              existingLogId,
              mode,
            })
          }
          catchUpSummary={spongy.catchUpItems}
          onCatchUpLogDone={handleCatchUpLogDone}
          onCatchUpMoveLater={handleCatchUpMoveLater}
          onCatchUpMoveTomorrow={handleCatchUpMoveTomorrow}
          onCatchUpStillWorking={(todoId) =>
            spongy.mutations.reconcileOvertime({
              userId,
              dayKey: todayDayKey,
              todoId,
              nowMs: Date.now(),
            })
          }
          onCatchUpConfirmDone={handleCatchUpConfirmDone}
          onStartVoice={startVoiceFlow}
        />
      )}
    </>
  );
};

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    top: 0,
    left: 0,
    zIndex: 999,
  },
  row: {
    alignItems: 'center',
    gap: 8,
  },
  orbWrap: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseHalo: {
    position: 'absolute',
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    borderWidth: 2.5,
  },
  orbBacking: {
    position: 'absolute',
    top: (ORB_SIZE - ORB_BACKING_SIZE) / 2,
    left: (ORB_SIZE - ORB_BACKING_SIZE) / 2,
    width: ORB_BACKING_SIZE,
    height: ORB_BACKING_SIZE,
    borderRadius: ORB_BACKING_SIZE / 2,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.42,
    shadowRadius: 10,
    elevation: 10,
  },
  orb: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbImg: {
    width: ORB_SIZE,
    height: ORB_SIZE,
  },
  liveDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  actionBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: '#F59E0B',
    borderWidth: 2,
    borderColor: '#111510',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.45,
    shadowRadius: 4,
    elevation: 12,
  },
  actionBadgeText: {
    color: '#111510',
    fontSize: 10,
    fontWeight: '900',
  },
  pill: {
    maxWidth: 220,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 6,
  },
  pillText: {
    fontFamily: MONO_FONT,
    fontSize: 10.5,
    fontWeight: '700',
  },
});
