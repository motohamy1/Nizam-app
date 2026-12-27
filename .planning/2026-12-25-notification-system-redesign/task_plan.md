# Task Plan: Notification System Deep Audit & Premium Redesign

## Goal
Diagnose every root cause behind Prodo-app's broken notification system and design a complete, production-grade replacement matching premium apps (Duolingo, Todoist, Notion) — **plan mode only, zero code edits**.

## Next Step
Present the audit findings and phased redesign plan to the user for approval before any implementation begins.

## Audit & Planning Phases (Complete)

### Phase 1: Full Codebase Notification Audit
**Status:** complete
- [x] Locate all notification, timer, reminder, background task, and backend files
- [x] Audit `utils/notifications.ts`, `utils/backgroundTask.ts`, `hooks/useNotifications.ts`
- [x] Audit `hooks/useDailyReminders.ts`, `hooks/useDeadlineReminders.ts`, `hooks/useSubtaskTimerNotifications.ts`, `hooks/useTaskTimers.ts`
- [x] Audit `app/_layout.tsx`, `app.json`, `utils/soundPreferences.ts`, `utils/timerActions.ts`, `hooks/useAuth.tsx`
- [x] Audit `hooks/useSpongyCompanion.ts`, `utils/spongyCompanion.ts`, `hooks/useSpongyPassiveSignals.ts`, `convex/spongy.ts`, `convex/crons.ts`, `convex/schema.ts`
- [x] Audit `components/QuickAddTaskModal.tsx`, `app/(tabs)/settings.tsx`, and all call sites

### Phase 2: Root-Cause Synthesis & User Scenario Mapping
**Status:** complete
- [x] Mapped all 5 user scenarios + cross-account/crash/repeating issues to exact files & lines in `findings.md`
- [x] Uncovered 7 hidden architectural bugs (placebo settings toggle, 10+ competing schedulers, triple completion alerts, iOS 64-slot exhaustion, foreground spam, tab-bound lifecycle, dead background task)

### Phase 3: Premium App Benchmark & Target Architecture
**Status:** complete
- [x] Researched 2026 Expo SDK 58 + React Native 0.88 + Convex notification stack (`@notifee/react-native`, `expo-live-activity`, `@convex-dev/expo-push-notifications`)
- [x] Designed unified target architecture below

### Phase 4: Phased Implementation Roadmap (Awaiting User Approval)
**Status:** complete

---

## Target Architecture & Phased Implementation Roadmap (NO CODE EDITED YET)

### Architectural Pillars
1. **Single Notification Orchestrator (`services/notificationOrchestrator.ts`)**:
   - Delete direct `expo-notifications` calls from all 10+ UI components/hooks (`TodoCard`, `TaskDetailModal`, `QuickAddTaskModal`, `DayTimelineSchedule`, `planner.tsx`, `useSubtaskTimerNotifications`, `useSpongyOrchestrator`, `useSpongyOfflineQueue`).
   - Mount ONE root orchestrator in `app/_layout.tsx` (never inside a tab).
   - Enforce master `notificationsEnabled` toggle, granular per-category toggles, and foreground suppression rules.
   - Enforce a **Rolling Local Budget Manager** (max 32 local slots on iOS/Android sorted by soonest trigger time) so repeating reminders never starve timers/deadlines.
2. **Account Isolation & Clean Teardown**:
   - Hook `signOut()` and `signIn()` in `hooks/useAuth.tsx` to call `orchestrator.resetForAccountChange()`: cancels all scheduled local notifications, dismisses delivered notifications, clears notification AsyncStorage keys, and unregisters the Convex push token for the old user.
3. **Smart Deadline vs. Scheduled-Date Semantics**:
   - Never treat a date-only midnight timestamp (`00:00:00`) or `startNowTs` as an overdue deadline.
   - Use an explicit `hasExplicitDeadline` / `isExplicitClockTime` rule (and stop setting `dueDate = startOfDay` or `startNowTs` when the user didn't pick a deadline time).
   - Never mark an `in_progress` task as overdue while the user is actively working on it.
   - Respect `sleepCutoffHour` and add a short grace window (e.g., 2 minutes) before an overdue nudge.
4. **Real Lock-Screen Controls & Live Timer UI (Android + iOS)**:
   - **Remove** the broken `spongy-persistent-companion` fake-text notification (fixes the mystery "Voice Log" notification immediately).
   - **Android (`@notifee/react-native`)**:
     - Dedicated silent `active_timer_v3` channel (`AndroidImportance.LOW`, `onlyAlertOnce: true`, no sound/vibration on updates).
     - Ongoing Foreground Service notification with native `showChronometer: true`, `chronometerDirection: 'down' | 'up'`, `timestamp` (target end or start epoch), optional progress bar, and real native action buttons: **Pause / Resume**, **Done**, **+5m**.
     - Wire `notifee.onBackgroundEvent` and `notifee.onForegroundEvent` directly to authenticated timer actions (persisting auth/userId in SecureStore so background actions work even when the app is killed).
   - **iOS (`expo-live-activity` / ActivityKit)**:
     - Lock Screen Live Activity & Dynamic Island widget with native SwiftUI `Text(timerInterval: ...)` + AppIntent buttons (Pause / Resume / Done) so the clock ticks natively at 0 JS cost.
5. **Adaptive Behavioral Timing Engine (Duolingo-style) via Convex Push**:
   - Install `@convex-dev/expo-push-notifications` in Convex; register Expo Push Tokens per user/device.
   - Replace hardcoded 9 AM / 8 PM local `DAILY` triggers with a server-side Convex cron (hourly sweep) + **User Behavior Model** computed from existing `activityLogs`, `todos.completedAt`, `dayStartMinutes`, `dayLengthMinutes`, and `language`:
     - **Peak Activity Window**: Learns the user's top active hour(s) over a rolling 14-day window (fallback to `dayStartMinutes + 30m` for new users).
     - **Smart Suppression**: Never sends a nudge if the user already opened the app or completed a task in the last 3 hours, or is currently in an active timer, or is on a planned `day_off`, or is inside quiet hours.
     - **Dynamic, Localized Copy**: Fresh real-time task/streak context in Arabic or English, never stale cached counts.
     - **Fatigue Cap**: Max 1–2 proactive nudges per day; backs off automatically if ignored 3 days in a row (Duolingo's "we'll pause reminders for a bit" pattern).
6. **Premium Notification Visual Design**:
   - Add dedicated monochrome Android status bar `icon` and brand `color` in `app.json`.
   - Use Notifee rich styles (`BigTextStyle` for task context, `InboxStyle` for multi-task digests, `Progress` + `Chronometer` for active timers).
   - Clean, human, bilingual (EN/AR) copy hierarchy: concise title, contextual subtitle (`Project · 25m`), zero redundant emojis.
   - Foreground-aware handler: when app is open, show subtle in-app toast/banner instead of jarring OS heads-up alerts (except critical timer completion).

### Implementation Phases (For Execution After Approval)
- **Step 1 (Stabilize & Stop the Bleeding — Pure JS/TS, no native rebuild):**
  - Fix `QuickAddTaskModal` & `convex/spongy.ts` `dueDate` semantics; fix `useDeadlineReminders` (`isExplicitClockTime`, exclude `in_progress`, respect `sleepCutoffHour`).
  - Disable/remove the unsolicited `spongy-persistent-companion` notification firing on `trigger: null`.
  - Wire `notificationsEnabled` toggle + `signOut`/`signIn` full notification reset.
  - Consolidate all 10+ scattered call sites into a single root `NotificationOrchestrator` with rolling 32-slot budget and deduplicated completion alerts.
- **Step 2 (Premium UI + Real Android Lock-Screen Timer Controls — Native build via Dev Client):**
  - Configure monochrome notification `icon` & brand `color` in `app.json`.
  - Add `@notifee/react-native`; implement Ongoing Foreground Service with native Chronometer + working Pause/Resume/Done/+5m background actions.
  - Upgrade all notification templates to rich Notifee styles (`BigText`, `Inbox`, clean EN/AR copy, foreground-aware suppression).
- **Step 3 (iOS Live Activities & Dynamic Island — Native iOS build):**
  - Add `expo-live-activity` / `@bacons/apple-targets` SwiftUI widget extension for Lock Screen & Dynamic Island live timer + controls.
- **Step 4 (Duolingo-style Adaptive Behavioral Push — Convex Backend):**
  - Install `@convex-dev/expo-push-notifications`, store user push tokens & timezone/quiet-hours/engagement telemetry.
  - Build hourly Convex behavioral scheduler (learned peak windows, streak rescue, smart suppression, fatigue backoff) and remove static 9 AM / 8 PM local daily triggers.
- **Step 5 (Real-Device Verification Matrix):**
  - Verify on physical Android + iOS devices across all scenarios (new task + immediate start, running timer lock-screen controls when app killed, account switch isolation, settings master toggle, Arabic/English parity, 24h adaptive push behavior).

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| Plan mode only (zero app code edits) | Explicitly requested by user |
| Use `@notifee/react-native` for Android rich/chronometer/ongoing UI | `expo-notifications` lacks native Android Chronometer, Ongoing Foreground Service, `onlyAlertOnce`, and rich styles |
| Use `expo-live-activity` for iOS lock-screen timer | iOS does not support Android-style ongoing chronometer notifications; ActivityKit is the native standard |
| Use `@convex-dev/expo-push-notifications` for adaptive daily nudges | Local `DAILY` triggers cannot be personalized, suppressed when active, or dynamically timed from real backend telemetry |

## Errors Encountered
| Error | Attempt | Resolution |
|-------|---------|------------|
| Initial recursive file search stalled scanning `node_modules` | 1 | Cancelled task and switched to targeted directory listing |
