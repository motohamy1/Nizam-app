# Findings: Prodo-app Notification System Deep Audit

## 1. Stack & Configuration Snapshot
- **Frontend:** Expo SDK `^58.0.20`, React Native `0.88.0`, `expo-notifications` `~58.1.12`, `expo-task-manager`, `expo-dev-client` (already uses dev client / native builds, not Expo Go!).
- **Backend:** Convex `^1.32.0` (`convex/crons.ts` only runs insights; **no push notification pipeline** exists).
- **Android permissions in `app.json`:** Already declares `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`.
- **Missing native capabilities:** No `@notifee/react-native` (needed for Android Chronometer, Ongoing Foreground Service, `onlyAlertOnce`, Progress bar, BigText/Inbox styles, real custom action buttons), no `expo-live-activity` / ActivityKit (needed for iOS Lock Screen & Dynamic Island live timer), no `@convex-dev/expo-push-notifications` (needed for server-driven adaptive/behavioral push).

---

## 2. Exact Root Causes Mapped to User-Reported Scenarios

### Scenario A: "When we create a task and even start it → it immediately gives an overdue notification"
**4 compounding bugs:**
1. **`components/QuickAddTaskModal.tsx:85, 211-227`**:
   - Default `selectedDate` is `startOfDay(Date.now())` (00:00:00 today).
   - For a normal task, `dueDate` is saved as `00:00:00 today` — which is **always in the past** after midnight!
   - For a task started immediately (`startImmediately = true`), `effectiveDueDate = startNowTs = getServerNow()` — which is `<= now` 1ms later!
2. **`convex/spongy.ts:589-590`**:
   - Creating a task from an activity log ALSO sets `dueDate: startTs` (`<= now`) on a newly started `in_progress` task.
3. **`hooks/useDeadlineReminders.ts:15, 217-225`**:
   - `ACTIVE = new Set(['not_started', 'in_progress', 'paused'])` — includes `'in_progress'`! A task the user is *actively working on right now* is treated as overdue.
   - Never calls `isExplicitClockTime(todo.dueDate)` (which already exists in `utils/timerActions.ts:21`!) to distinguish a date-only midnight timestamp from an actual user-chosen deadline time.
   - Ignores `sleepCutoffHour` (extended day cutoff), unlike `useTaskTimers.ts:183`.
4. **`hooks/useDeadlineReminders.ts:269-286` (foreground resume)**:
   - Does not filter out one-shot `reminder`/`meeting`/`appointment` cards, so non-repeating reminders also fire overdue nudges on resume.

### Scenario B: "No controls appear on notification center or lock screen when running a task"
**3 compounding bugs:**
1. **Unused category**: `app/_layout.tsx:76-103` registers `NOTIFICATION_CATEGORIES.TIMER_ACTIVE` (Pause, Resume, Reset), **but ZERO code anywhere in the repo ever sends a notification with `TIMER_ACTIVE`**. Only `scheduleTimerCompletion` runs, and only when the timer *finishes* (`TIMER_COMPLETED`).
2. **Dead background handler**: `utils/backgroundTask.ts` defines `BACKGROUND_NOTIFICATION_TASK`, **but `app/_layout.tsx` never imports `backgroundTask.ts`, never calls `Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK)`, and never attaches `Notifications.addNotificationResponseReceivedListener`**. Even if a button appeared, tapping it does nothing! Furthermore, `backgroundTask.ts` creates an unauthenticated `ConvexHttpClient` with no session/auth check.
3. **Fake text buttons & frozen clock in `utils/spongyCompanion.ts:52-74`**:
   - Posts `"Pause · Done · Voice Update"` as **plain text in the notification body** instead of native action buttons!
   - Renders a static `elapsedLabel` string from the moment the `useEffect` ran — never ticks on the lock screen (no Android `Chronometer`, no iOS `Live Activity`).

### Scenario C: "Sometimes I see logs notification — don't know where it comes from"
**Exact culprit: `hooks/useSpongyCompanion.ts` + `utils/spongyCompanion.ts` + `convex/spongy.ts:1020`**:
1. `app/_layout.tsx:72` mounts `useSpongyCompanion` globally.
2. `convex/spongy.ts:1020` defaults `companionEnabled` to **`true` for every account (including brand-new accounts)**.
3. Every time `snapshot`, `streakRhythm`, or `todos` updates in Convex, `useSpongyCompanion` calls `syncSpongyCompanion(...)` which calls `Notifications.scheduleNotificationAsync({ identifier: 'spongy-persistent-companion', content: { title: 'Today: 0m focus', body: 'Voice Log · Start Focus' }, trigger: null })`.
4. Because `trigger: null` specifies **NO `channelId`**, Android routes it to Expo's default fallback channel (which can alert/heads-up/buzz repeatedly on every Convex reactive update!), surfacing unsolicited `"Voice Log · Start Focus"` notifications out of nowhere.

### Scenario D: "Static 12-hour daily notifications, no learning from user behavior (like Duolingo)"
**Exact culprits: `utils/notifications.ts:641-728` & `hooks/useDailyReminders.ts`**:
1. Hardcoded `hour: 9, minute: 0` (`daily_morning_9am`) and `hour: 20, minute: 0` (`daily_evening_8pm`) using `SchedulableTriggerInputTypes.DAILY`.
2. Accepts `language` param and **completely ignores it** (hardcoded English strings: `'Good Morning! 🌅'`, `'Evening Summary 🌙'`).
3. **Stale frozen counts**: A `DAILY` local trigger repeats the exact text baked in when the app was last opened — even if the user finished all tasks or didn't open the app for days.
4. **Zero behavioral engine**: Never looks at the user's `dayStartMinutes` / `dayLengthMinutes`, historical active hours (which Convex ALREADY collects in `activityLogs` & `todos.completedAt`!), streak risk, or whether the user already engaged today.
5. **No server-side push**: Local `DAILY` triggers cannot be suppressed when the user is already active or dynamically personalized from fresh backend state.

### Scenario E: "Ugly notification UI"
1. **`app.json:63-75`**: `expo-notifications` plugin has **no `icon`** (Android monochrome 24dp silhouette) and **no `color`** (brand accent hex). Result: generic gray square/default system icon and unstyled tint.
2. **Plain single-line text notifications**: No Android `BigTextStyle`, `InboxStyle`, `Chronometer`, progress bar, `onlyAlertOnce`, or `subText`; no iOS `Live Activities`, Dynamic Island, `subtitle`, `interruptionLevel`, or `relevanceScore`.
3. **Inconsistent copy & emoji clutter**: Raw concatenation like `'Time for: "' + title + '"'`, mixed emojis (`⚠️`, `🎯`, `⏰`, `🌅`, `🌙`), hardcoded English in daily summaries.

### Scenario F: "Crashes, repeating, inconsistency — even on a new account"
1. **Zero cleanup on account switch/logout (`hooks/useAuth.tsx:136-152`)**: `signOut()` and `signIn()` NEVER call `cancelAllScheduledNotificationsAsync()`, `dismissAllNotificationsAsync()`, or clear `OVERDUE_NUDGED_V1` / `spongy_nudge_count_v1`. Old account's OS schedules haunt the new account!
2. **10+ uncoordinated notification call sites**:
   - `useTaskTimers` (Home tab), `useSubtaskTimerNotifications` (mounted inside **every `TodoCard`** AND `TaskDetailModal`!), `useDeadlineReminders`, `useDailyReminders`, `useSpongyCompanion`, `useSpongyOrchestrator`, `useSpongyOfflineQueue`, `QuickAddTaskModal`, `DayTimelineSchedule`, `planner.tsx`, `TaskDetailModal`, `TodoCard`.
   - `TodoCard` mounts `useSubtaskTimerNotifications` N times simultaneously while `useTaskTimers` ALSO schedules subtasks → concurrent cancel/schedule races.
3. **Triple completion notifications**: `TodoCard.tsx:303,370` & `TaskDetailModal.tsx:1163,1255` call `showTaskCompletedNotification(title, lang)` **without `taskId`**, while `useTaskTimers.ts:168` ALSO calls it (with `taskId`), AND the OS fires `scheduleTimerCompletion` at the same moment!
4. **iOS 64-notification hard cap blown**: `MAX_REPEAT_COUNT = 60` (`utils/notifications.ts:18`) lets a single repeating reminder consume 61 of iOS's 64 total local notification slots, silently dropping all other reminders and timers!
5. **Placebo Settings toggle**: `settings.tsx:149` toggles `notificationsEnabled` in Convex, `useAuth.tsx:177` exposes it, and **zero notification hooks ever read it**.
6. **Foreground spam**: `setNotificationHandler` in `utils/notifications.ts:346` unconditionally sets `shouldShowBanner: true, shouldPlaySound: true`, interrupting users even while actively using the app.
7. **Tab-bound lifecycle**: `useTaskTimers`, `useDailyReminders`, and `useDeadlineReminders` live in `app/(tabs)/index.tsx` instead of the root layout, causing stale state if the user navigates elsewhere.

---

## 3. How Premium Apps Do It (2026 Benchmark)

| Capability | Duolingo / Todoist / Notion / AI Chat Apps | Prodo-app Today | Target Architecture |
|---|---|---|---|
| **Single Source of Truth** | One centralized Notification Engine / Reconciler | 10+ scattered hooks & components calling `expo-notifications` directly | Single root `NotificationOrchestrator` + strict event bus |
| **Running Timer Controls** | Android Foreground Service + native `Chronometer` + real Pause/Resume/Done buttons; iOS Live Activity + Dynamic Island | Static text pretending to be buttons; dead background task | `@notifee/react-native` (Android Chronometer + Foreground Service + `onBackgroundEvent`) + `expo-live-activity` (iOS Live Activities) |
| **Overdue Intelligence** | Only fires for *explicit* deadlines with clock time, never for `in_progress` tasks, respects grace window & active day | Fires immediately on creation & start because `dueDate = startOfDay` or `now` | Separate `scheduledDate` vs `explicitDeadlineAt`; never overdue while `in_progress`; grace buffer + user-day cutoff |
| **Adaptive Timing (Duolingo)** | Server-driven push via Bandit / Habit-Window scoring (learns user's peak open/completion hour, suppresses if already active today, respects quiet hours & fatigue cap) | Static 9 AM / 8 PM local `DAILY` trigger with stale counts & English-only text | Convex + `@convex-dev/expo-push-notifications` + Behavioral Timing Engine using `activityLogs` & `todos.completedAt` |
| **Visual Polish** | Monochrome status icon, brand accent color, clean typography, Inbox/BigText/Progress styles, silent updates (`onlyAlertOnce`) | No icon/color in `app.json`, noisy default channels, raw emoji strings | Branded monochrome icon + accent color, Notifee rich layouts, silent ongoing channel, localized copy |
| **Account Hygiene** | Wipe local schedules & unregister push token on logout/switch | Nothing cleared on `signOut`/`signIn` | Full OS schedule + tray + AsyncStorage + push token reset on account change |
| **OS Budget Safety** | Rolling horizon window (next 7–14 days, max ~20–30 local slots) replenished on app open / silent push | `MAX_REPEAT_COUNT = 60` blows iOS 64-slot limit immediately | Rolling scheduler (max 32 total local slots prioritized by soonest timestamp) |

---

## 4. Additional Notification Bugs Discovered (Deep-Dive Pass 2)

1. **Android Sound Setting Silently Fails (`utils/notifications.ts:311-315`)**:
   - `updateNotificationSoundPreference()` calls `deleteNotificationChannelAsync(id)` and immediately recreates the **same** `channelId` (`tasks_v2`, etc.). Android 8+ permanently caches channel sound per ID (even after deletion), so changing notification sound in Settings does not take effect on Android unless the channel ID is versioned/rotated per sound or handled cleanly via Notifee channel groups/versioned IDs.

2. **Google Play Rejection Risk + Android 14+ Exact Alarm Drift (`app.json:27-28`)**:
   - Declares BOTH `SCHEDULE_EXACT_ALARM` and `USE_EXACT_ALARM`. Google Play rejects non-alarm-clock/non-calendar apps declaring `USE_EXACT_ALARM`.
   - On Android 14+, `SCHEDULE_EXACT_ALARM` is denied by default and never checked/requested in runtime UX, so timers/reminders can be delayed 5–15+ minutes by Android Doze mode.

3. **Zero Tap-to-Open Deep-Linking (`app/_layout.tsx`)**:
   - No `addNotificationResponseReceivedListener` and no `getLastNotificationResponseAsync` (cold start). Tapping *any* notification just opens the Home tab instead of routing to the specific task, reminder, note, or planner day.

4. **Missing Arabic/English i18n Keys (`utils/i18n.ts` vs `utils/notifications.ts`)**:
   - `deadlineNotifTitle`, `deadlineNotifBody`, `overdueNotifTitle`, and `overdueNotifBody` do not exist in `utils/i18n.ts`. Arabic users always see English fallback strings for deadline/overdue notifications, plus hardcoded English in morning/evening summaries.

5. **OS Banner Spam on Manual "Done" Tap (`components/TodoCard.tsx:370`, `TaskDetailModal.tsx:1163, 1255`)**:
   - Manually tapping "Done" inside the app fires `showTaskCompletedNotification(...)`, triggering an OS notification banner + sound while the user is actively looking at the card they just tapped.

6. **Stuck App Icon Badge (`utils/notifications.ts:350`)**:
   - `shouldSetBadge: true` is enabled globally, but `setBadgeCountAsync(0)` is never called anywhere—leaving stale unread badge numbers on the app icon indefinitely.

7. **Clock Skew & Midnight Staleness**:
   - `useSubtaskTimerNotifications.ts:28` uses raw `Date.now()` while `useTaskTimers.ts:56` uses `getServerNow()`, causing parent/subtask timer notification drift and reschedule loops when device clock differs from server.
   - `useSpongyCompanion.ts:35` caches `todayDayKey` in `useMemo(..., [])` once at mount—if the app stays open across midnight, it stays stuck on yesterday's dayKey until force-killed.

8. **Inconsistent Immediate-Trigger Payloads & Swallowed Crashes**:
   - `showOverdueNudge` / `showTaskCompletedNotification` pass `trigger: { channelId }` without a trigger `type`, while `spongyCompanion.ts` passes `trigger: null` without a `channelId`. Combined with `.catch(() => {})` everywhere, platform-specific failures on iOS/Android go completely undetected.

---

## 5. 10x Deep Blind Spots & Category-Defining Architecture

### Deeper Systemic Blind Spots (Beyond Surface Bugs)
1. **No Delivery/Interaction Feedback Loop (Blind Firing):** The app fires notifications into a black hole—it never records *sent*, *opened*, *dismissed*, *action-tapped*, or *ignored*. Without a telemetry loop (`notificationEvents` table), no algorithm can ever learn when a user actually responds vs. swipes away in annoyance.
2. **No Multi-Device / Cross-Surface Dismissal:** If a user completes a task on another device or via Spongy voice, or dismisses an alert, nothing silently clears stale notifications via silent push.
3. **No Notification Trust / Interruption Budget:** Every notification currently fights at `AndroidImportance.MAX` + `bypassDnd: true` (`tasks_v2`, `reminders_v2`, `overdue_v2` ALL bypass Do Not Disturb!). Bypassing DND for routine task alerts destroys user trust and causes users to revoke OS permission permanently.
4. **Offline-First Temp-ID Handoff Gaps:** Creating/editing/deleting a task offline and syncing later can leave orphaned `temp_*` schedules or fire twice during sync reconciliation.
5. **No In-App Notification Center / Digest Inbox:** If a user swipes away a notification or was in Focus Mode, the context is gone forever—unlike Notion/Linear/Todoist which keep an in-app inbox with one-tap snooze/act.
6. **Zero Android OEM Reliability Handling:** Samsung, Xiaomi, Oppo, Huawei aggressively kill background schedules unless the app guides users cleanly (only when needed) and backs critical reminders with server-side high-priority FCM push fallback.
7. **Zero Notification Diagnostics / Simulator:** One reason previous fixes kept breaking is there is no hidden Developer Notification Inspector screen showing: live OS scheduled queue, active channels, exact-alarm status, push token health, and dry-run simulation of every trigger type.

### 7 Breakthrough Capabilities (Built on Data Nizam Already Has)
1. **Context-Aware Interruption Gatekeeper (Zero-Annoyance Engine):**
   - Uses Nizam's **Day Window (`dayStartMinutes` / `dayLengthMinutes`)**, **Prayer Times (`showPrayerTimes`)**, **Day-Off mode (`day_off_planned`/`unplanned`)**, **Active Focus Timer**, and **Foreground state** as hard suppression gates.
   - Never interrupts during prayer windows, during an active deep-work timer, on a planned day off, or outside the user's biological day.
2. **Duolingo-Grade Adaptive Timing Engine (Contextual Bandit / Per-Hour Score):**
   - Learns a 24-hour **Responsiveness Profile** per user from: `activityLogs` timestamps, `todos.completedAt`, app-open times, and `notificationEvents` (opened vs. dismissed/ignored).
   - Picks the highest-probability hour for each nudge type (Morning Launchpad, Midday Momentum, Evening Wind-Down, Streak Rescue).
   - **Auto-backoff:** 3 ignored nudges in a row → shifts to low-frequency "calm mode" automatically instead of nagging.
3. **Spongy AI Micro-Copy (Zero Robotic Templates):**
   - Instead of `"You have 3 tasks scheduled for today"`, generates short, warm, bilingual (EN/AR) contextual copy tied to the user's actual top priority, linked Yearly Goal, or streak (e.g., *"25m on 'Ship Auth' gets you 1 step closer to Q4 Launch — start now?"*), with instant deterministic fallback when offline.
4. **Zero-Friction Lock-Screen Control Deck (Android + iOS):**
   - **Active Timer:** Live native ticking timer (Android Notifee Foreground Service Chronometer + progress bar; iOS Live Activity + Dynamic Island) with **Pause / Resume**, **Done**, **+5m**, and **Next Subtask** buttons that work even when the app is killed.
   - **Smart Reminders & Deadlines:** Real **Done**, **Start Focus**, and **Snooze (+15m / +1h / Tomorrow)** actions directly from the notification—no app launch required.
   - **Runaway Timer Guard:** If a count-up timer has been running > 3–4 hours with no interaction, sends a gentle check-in (*"Still working on 'Design Review' (3h 12m)?"* → **Still Going** / **Wrap Up**).
5. **Intelligent Notification Tiers (Calm Technology):**
   - **Tier 1 (Time-Sensitive / Critical):** Explicit user-set reminders, timer completion alarms. (High priority, custom sound, never `bypassDnd` unless user explicitly opts in.)
   - **Tier 2 (Ambient Live Surface):** Active timer chronometer / Live Activity. (Silent, `onlyAlertOnce: true`, zero buzz on updates.)
   - **Tier 3 (Smart Nudges & Digests):** Adaptive daily brief, streak rescue, goal alignment pulse. (Bundled/grouped, respects quiet hours & fatigue cap.)
   - **Tier 4 (In-App Only):** Manual task completion, sync status, minor confirmations. (Subtle haptics + in-app toast—never OS notification tray!)
6. **Granular User Controls & Quiet-Hours UX in Settings:**
   - Replace the single broken switch with clean category toggles (Timers, Reminders, Smart Daily Nudges, Streak Rescue, Prayer-Window Quiet Mode), working sound previews (with versioned Android channel IDs), and an "Exact Timing" health indicator on Android 14+.
7. **Built-In Notification Inspector & Self-Healing Reconciler:**
   - Single deterministic `NotificationReconciler` that diffs desired vs. actual OS scheduled notifications (idempotent, 32-slot rolling horizon, account-scoped).
   - Hidden dev/debug panel in Settings to inspect the live OS queue, test every notification style/action on-device, and verify zero duplicates before shipping.
