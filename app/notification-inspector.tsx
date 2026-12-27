import React, { useCallback, useEffect, useState } from 'react';
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useQuery } from 'convex/react';
import useTheme from '@/hooks/useTheme';
import { useAuth } from '@/hooks/useAuth';
import { api } from '@/convex/_generated/api';
import {
  cancelAllNotifeeNotifications,
  getAndroidExactAlarmStatus,
  openAndroidExactAlarmSettings,
} from '@/utils/notifeeBridge';
import {
  getNotificationDiagnostics,
  Notifications,
  scheduleReminderNotification,
  showOverdueDigest,
  showRunawayTimerCheckIn,
  showTaskCompletedNotification,
  syncActiveTimerLiveSurface,
} from '@/utils/notifications';
import { showNotificationToast } from '@/utils/notificationToast';
import { isLiveActivityAvailable } from '@/utils/liveActivityBridge';

const apiAny = api as any;

export default function NotificationInspectorScreen() {
  const { colors, isDarkMode } = useTheme();
  const { userId, language } = useAuth();
  const isAr = language === 'ar';
  const router = useRouter();
  const [diag, setDiag] = useState<any>(null);
  const [exactAlarm, setExactAlarm] = useState<{ supported: boolean; granted: boolean }>({
    supported: false,
    granted: true,
  });
  const [refreshing, setRefreshing] = useState(false);

  const isLocalGuest = typeof userId === 'string' && userId.startsWith('guest_');
  const profile = useQuery(
    apiAny.notifications?.getBehavioralProfile,
    userId && !isLocalGuest
      ? {
          userId,
          nowMs: Date.now(),
          timezoneOffsetMins: new Date().getTimezoneOffset(),
        }
      : 'skip'
  ) as any;

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const [d, alarm] = await Promise.all([
        getNotificationDiagnostics(),
        getAndroidExactAlarmStatus(),
      ]);
      setDiag(d);
      setExactAlarm(alarm);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const cardBg = isDarkMode ? '#181A22' : '#FFFFFF';
  const border = isDarkMode ? '#2A2D38' : '#E6E8F0';
  const textMain = isDarkMode ? '#F5F6FA' : '#11131A';
  const textSub = isDarkMode ? '#9CA3B8' : '#5B6172';

  const maxScore = Math.max(1, ...(profile?.hourlyScores || [1]));

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bg }]}>
      <View style={[styles.header, { borderBottomColor: border }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name={isAr ? 'chevron-forward' : 'chevron-back'} size={22} color={textMain} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textMain }]}>
          {isAr ? 'فحص نظام الإشعارات' : 'Notification Inspector'}
        </Text>
        <TouchableOpacity onPress={refresh} style={styles.backBtn}>
          <Ionicons name="refresh" size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      >
        {/* Health Summary */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
          <Text style={[styles.sectionTitle, { color: textMain }]}>System Health</Text>
          <Row label="OS Permission" value={String(diag?.permissionStatus || 'loading')} textMain={textMain} textSub={textSub} />
          <Row
            label="Local Slot Budget"
            value={`${diag?.scheduledCount ?? 0} / ${diag?.slotBudget ?? 32}`}
            textMain={textMain}
            textSub={textSub}
          />
          <Row
            label="Delivered in Tray"
            value={String(diag?.presentedCount ?? 0)}
            textMain={textMain}
            textSub={textSub}
          />
          <Row
            label="Notifee Native (Android)"
            value={diag?.notifeeAvailable ? 'Linked' : 'Fallback mode'}
            textMain={textMain}
            textSub={textSub}
          />
          <Row
            label="iOS Live Activity"
            value={isLiveActivityAvailable() ? 'Available' : 'Fallback mode'}
            textMain={textMain}
            textSub={textSub}
          />
          <Row
            label="Expo Push Token"
            value={diag?.pushToken ? `${diag.pushToken.slice(0, 22)}...` : 'Not registered'}
            textMain={textMain}
            textSub={textSub}
          />
          {Platform.OS === 'android' && exactAlarm.supported ? (
            <View style={styles.row}>
              <Text style={[styles.rowLabel, { color: textSub }]}>Exact Alarm (Android 14+)</Text>
              <TouchableOpacity
                onPress={() => openAndroidExactAlarmSettings()}
                style={[
                  styles.pill,
                  { backgroundColor: exactAlarm.granted ? '#22C55E22' : '#EF444422' },
                ]}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: exactAlarm.granted ? '#22C55E' : '#EF4444',
                  }}
                >
                  {exactAlarm.granted ? 'Granted' : 'Fix in Settings'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* Adaptive Behavioral Profile */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
          <Text style={[styles.sectionTitle, { color: textMain }]}>Adaptive Timing Brain</Text>
          {profile ? (
            <>
              <Row label="Learned Peak Morning" value={`${profile.peakMorningHour}:00`} textMain={textMain} textSub={textSub} />
              <Row label="Learned Peak Evening" value={`${profile.peakEveningHour}:00`} textMain={textMain} textSub={textSub} />
              <Row label="Behavior Samples (14d)" value={String(profile.sampleCount)} textMain={textMain} textSub={textSub} />
              <Row label="Streak Days" value={String(profile.streakDays)} textMain={textMain} textSub={textSub} />
              <Row label="Nudges Sent Today" value={String(profile.nudgesSentToday)} textMain={textMain} textSub={textSub} />
              <Row label="Consecutive Ignored" value={String(profile.consecutiveIgnored)} textMain={textMain} textSub={textSub} />
              <Row label="Calm Mode Backoff" value={profile.calmMode ? 'Active' : 'Off'} textMain={textMain} textSub={textSub} />
              <Row
                label="Gatekeeper State"
                value={profile.currentSuppressionReason || 'Ready to deliver'}
                textMain={textMain}
                textSub={textSub}
              />
              <View style={styles.chart}>
                {(profile.hourlyScores || []).map((score: number, h: number) => {
                  const pct = Math.max(4, Math.round((Math.max(0, score) / maxScore) * 44));
                  const isPeak = h === profile.peakMorningHour || h === profile.peakEveningHour;
                  return (
                    <View key={h} style={styles.barCol}>
                      <View
                        style={[
                          styles.bar,
                          {
                            height: pct,
                            backgroundColor: isPeak ? '#5E5CE6' : border,
                          },
                        ]}
                      />
                      {h % 6 === 0 ? (
                        <Text style={{ fontSize: 9, color: textSub }}>{h}</Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
              <Text style={[styles.previewCopy, { color: textSub }]}>
                Next Copy: {profile.recommendedCopy?.morningTitle} — {profile.recommendedCopy?.morningBody}
              </Text>
            </>
          ) : (
            <Text style={{ color: textSub, fontSize: 13 }}>
              Sign in with a synced account to inspect the learned behavioral profile.
            </Text>
          )}
        </View>

        {/* Test Triggers */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
          <Text style={[styles.sectionTitle, { color: textMain }]}>Test Every Tier</Text>
          <View style={styles.btnGrid}>
            <TestBtn
              label="Live Timer"
              onPress={() =>
                syncActiveTimerLiveSurface(
                  {
                    _id: 'test_timer',
                    text: 'Deep Work: Auth System',
                    status: 'in_progress',
                    timerStartTime: Date.now(),
                    timerDuration: 25 * 60 * 1000,
                    timerDirection: 'down',
                    projectName: 'Nizamy',
                  },
                  language
                )
              }
            />
            <TestBtn
              label="Reminder (+5s)"
              onPress={() =>
                scheduleReminderNotification('Review sprint roadmap', Date.now() + 5000, language, 'test_rem')
              }
            />
            <TestBtn
              label="Overdue Digest"
              onPress={() =>
                showOverdueDigest(
                  [
                    { id: 'd1', title: 'Ship notification redesign' },
                    { id: 'd2', title: 'Call designer about icons' },
                    { id: 'd3', title: 'Prepare weekly summary' },
                  ],
                  language
                )
              }
            />
            <TestBtn
              label="Runaway Check-In"
              onPress={() =>
                showRunawayTimerCheckIn('test_runaway', 'API Refactor', 4.5, language)
              }
            />
            <TestBtn
              label="In-App Toast"
              onPress={() =>
                showNotificationToast({
                  title: 'Focus session complete',
                  body: '25m logged to Nizamy',
                  tone: 'success',
                })
              }
            />
            <TestBtn
              label="Timer Done"
              onPress={() => showTaskCompletedNotification('Design audit', language, 'test_done')}
            />
            <TestBtn
              label="Clear All"
              danger
              onPress={async () => {
                await syncActiveTimerLiveSurface(null, language);
                await cancelAllNotifeeNotifications();
                await Notifications?.cancelAllScheduledNotificationsAsync?.().catch(() => {});
                await Notifications?.dismissAllNotificationsAsync?.().catch(() => {});
                await refresh();
              }}
            />
          </View>
        </View>

        {/* Active Channels */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
          <Text style={[styles.sectionTitle, { color: textMain }]}>
            Channels ({diag?.channels?.length ?? 0})
          </Text>
          {(diag?.channels || []).map((c: any) => (
            <View key={c.id} style={styles.listItem}>
              <Text style={[styles.itemTitle, { color: textMain }]}>{c.id}</Text>
              <Text style={[styles.itemSub, { color: textSub }]}>
                {c.name} · imp:{c.importance} · sound:{c.sound || 'silent'} · bypassDnd:{String(Boolean(c.bypassDnd))}
              </Text>
            </View>
          ))}
        </View>

        {/* Scheduled Queue */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
          <Text style={[styles.sectionTitle, { color: textMain }]}>
            Scheduled Queue ({diag?.scheduled?.length ?? 0})
          </Text>
          {(diag?.scheduled || []).length === 0 ? (
            <Text style={{ color: textSub, fontSize: 13 }}>Queue is empty.</Text>
          ) : (
            (diag?.scheduled || []).map((s: any) => (
              <View key={s.id} style={styles.listItem}>
                <Text style={[styles.itemTitle, { color: textMain }]}>{s.title || s.id}</Text>
                <Text style={[styles.itemSub, { color: textSub }]}>
                  {s.id} · {s.fireAt ? new Date(s.fireAt).toLocaleString() : 'immediate'} · {s.channelId || 'default'}
                </Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({
  label,
  value,
  textMain,
  textSub,
}: {
  label: string;
  value: string;
  textMain: string;
  textSub: string;
}) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: textSub }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: textMain }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function TestBtn({
  label,
  onPress,
  danger,
}: {
  label: string;
  onPress: () => void | Promise<any>;
  danger?: boolean;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[
        styles.testBtn,
        { backgroundColor: danger ? '#EF44441F' : '#5E5CE61F', borderColor: danger ? '#EF444455' : '#5E5CE655' },
      ]}
    >
      <Text style={{ fontSize: 12, fontWeight: '700', color: danger ? '#EF4444' : '#5E5CE6' }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: { padding: 6 },
  headerTitle: { fontSize: 16, fontWeight: '700' },
  content: { padding: 14, gap: 14, paddingBottom: 40 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', marginBottom: 2 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  rowLabel: { fontSize: 12.5 },
  rowValue: { fontSize: 12.5, fontWeight: '600', maxWidth: '58%' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    height: 62,
    paddingTop: 8,
  },
  barCol: { alignItems: 'center', flex: 1, gap: 2 },
  bar: { width: 6, borderRadius: 3 },
  previewCopy: { fontSize: 12, lineHeight: 17 },
  btnGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  testBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  listItem: { paddingVertical: 6, gap: 2 },
  itemTitle: { fontSize: 12.5, fontWeight: '700' },
  itemSub: { fontSize: 11 },
});
