# Nizam: Spongy Agentic Day Orchestration Spec

Status: Approved product behavior, orchestration scenarios, bot responsibilities, AI/offline architecture, and data model. Visual UI layout, styling, and UI handling are intentionally left open to be designed and implemented separately.

---

## 1. Product Shift and Dual-Mode Architecture

Nizam evolves from a manual to-do and project app into a moment-by-moment **agentic day orchestrator** called **Spongy**, while preserving full direct touch control.

### 1.1 Home Floating Switch (`Spongy` | `Normal`)
- Home (`app/(tabs)/index.tsx`) adds a floating top segmented switch toggling between **`Spongy`** (the agentic workspace) and **`Normal`** (the classic manual workspace).
- The app persists and restores whichever mode the user left active last.

### 1.2 Upgraded `Normal` Home
- **`Today's Tasks`** transitions from cards/stack into a tweaked **timeline appearance**.
- **`Features & Tools`** receives redesigned cards (breaking away from the current `CardSwap` purple styling).
- Forward-looking checklists on `Normal` remain clean: retroactive logs, breaks, and wasted-time blocks do **not** clutter `Normal`'s to-do checklist.
- When a spoken Spongy log finishes an existing planned task, that task is marked `done` everywhere (`Normal`, `Planner`, `Spaces`).

### 1.3 `Spongy` Home Capabilities (UI Layout Open)
- **Dual Mode Switching**: Home (`app/(tabs)/index.tsx`) switches between **`Spongy`** (the agentic workspace) and **`Normal`** (the manual workspace), persisting the last active mode.
- **Day Browsing**: Users can switch across past and current days (with a quick return to today) to inspect each day's logs and widgets.
- **Voice & Chat Capture**: Supports fast voice capture (short tap) and a text chat interface (long press / expandable view) with editable transcripts and conversation history.
- **Orchestration Logs**: Dedicated list of actions and logs created by **Spongy** and the **3 specialist bots (`Goals`, `Spaces`, `Streak`)**, filterable by actor. Every log entry is touchable and editable (edit title, adjust duration, change time bucket, save updating day totals, or delete with one-tap restore).
- **Dynamic Widgets Scope**: Dynamic widgets belong to `Spongy` by default; optional explicit **Pin-to-Normal** support keeps `Normal` stable unless requested.

### 1.3.1 Non-Conflicting Split: Original Manual Screens vs. the 3 Specialist Bots
All layers read and write the same Convex tables (`yearlyGoals`, `projectCategories`, `projectSubCategories`, `projects`, `todos`, `activityLogs`) so nothing duplicates or drifts out of sync.
- **Original Manual Screens (`goals-detail.tsx`, `year-detail.tsx`, `spaces.tsx`, `planner.tsx`)**:
  - Stay strictly **manual** and lightweight (remove AI goal creation from the original manual goal creation screens so each flow is simple and uncondensed).
  - Own full archival browsing, manual CRUD forms, file/link resources, checklists, and full calendar scheduling.
- **`Goals` Bot**:
  - Tracks goals involved in the user's tasks and activities, detects smart confirm-before-link goal suggestions, and hosts **easy AI Monthly/Yearly Goal Creation** (moved here exclusively from the manual Goals pages).
  - Includes a one-tap jump to the manual Goals screen.
- **`Spaces` Bot**:
  - Tracks Spaces, Sub-Categories, and Projects involved in the user's tasks and activities, detects recurring clusters with confirm-before-link suggestions, and hosts **easy AI Space/Subproject/Project Creation** (keeping the manual Spaces screen clean).
  - Includes a one-tap jump to the manual Spaces screen.
- **`Streak` Bot (renamed from `Plan`)**:
  - Owns the **Streak & Momentum Dashboard**: active streak counter, 7-day honest rhythm strip (completed days, planned free Rest Shields, and Yesterday Rescue healed days), unplanned pause allowance and anti-avoidance tracker, `15m Low-Energy Mode` pivot toggle, and Lock-Screen Companion state control.

### 1.4 Cross-Tab Quick Access
- Quick invoke from `Planner`, `Notes`, or `Spaces` captures voice/text without losing the user's place (exact trigger UI deferred to the UI implementation).

### 1.5 Phased Rollout
- Visual UI layout, design system tokens, animations, and UI handling for `Spongy` and upgraded `Normal` are intentionally deferred to external UI design and implementation.
- Phase 1 covers backend/data/orchestration logic for `Spongy | Normal` Home, Day Orchestration, 1-pass Gemini audio tool-calling, offline queue, and separating AI goal/space creation out of manual screens into the `Goals` and `Spaces` bots; subsequent phases extend the same data model across `Planner`, `Insights`, `Notes`, and `Spaces`.

---

## 2. Unified Day Orchestration and 4-Bucket Time Model

The app records **what actually happened** across the user's day, independent of whether a task was planned ahead of time or logged afterward.

### 2.1 Four Time Buckets
1. **`Planned Focus`**: Deliberate work on tasks, projects, or goals.
2. **`Reactive / Unplanned Work`**: Firefighting, urgent client replies, ad-hoc support, or necessary errands. Never confused with lazy drift.
3. **`Rest & Breaks`**: Intentional recovery, meals, walks, or prayer windows.
4. **`True Wasted / Drift`**: Unintentional scrolling, distractions, or lost time.

### 2.2 Automatic Day Record Signals
Without requiring the user to speak first, the day record captures all real in-app actions with timestamps:
- Task timer starts, pauses, completions, and auto-completions.
- Task and checklist completions.
- Voice and text notes created.
- Goal milestone completions and project updates.
- Optional prayer time windows (`utils/prayerTimes.ts`).
- Automatic detection of **silent multi-hour gaps** and **runaway active timers**.

### 2.3 Awake-Session Day Window and Morning Gap Check
- **Pre-Start Calm State**: Before the user's day starts, today sits in a quiet "Waiting for you" state with zero nagging or lost-gap warnings.
- **Explicit or Implicit Start**: The user can say "Start my day" / "I just woke up", or jump directly into logging work (anchoring today's start time to the first logged block with an editable chip).
- **Learned Wake Baseline + 3-Way Morning Gap Check**: Spongy stores the user's typical wake time in Memory (seeded during intro or learned over a few days). If the first log arrives more than ~60 minutes past the usual wake baseline without a prior start, Spongy saves the new log AND asks: *"Where did [wake time] to [first log] go?"* with voice reply or 3 quick taps:
  - **Slept in / Started late**
  - **Offline errands or work**
  - **Lost / Wasted time**
  Selecting errands or wasted time logs that block directly onto today's record so mornings cannot hide behind a late check-in.
- **Explicit Wrap-Up and Sleep Cutoff**: The day closes when the user says "Done for today" or at their personal sleep cutoff.
- **Night-Owl Continuity**: Post-midnight work completed *before sleep* stays attached to that active awake day rather than splitting a continuous 11 PM to 2 AM session across two calendar dates. (Replaces the fixed 7:00 AM rule in `utils/taskDateUtils.ts` with the user's awake-session cutoff.)

### 2.4 Honest Wasted-Time Mirror (Zero Punishment)
- Logging `True Wasted / Drift` **never** subtracts productivity score points or breaks streaks.
- Drift blocks display honestly on `Spongy`, `Planner`'s 24-hour timeline (`components/DayTimelineSchedule.tsx`), and `Insights` (`app/(tabs)/insights.tsx`).
- Spongy responds with **rebound orchestration**: realistic adjustment of remaining expectations plus a small reset suggestion (for example, a 15-minute easy win).

### 2.5 Day Off / Pause Day and Anti-Avoidance Guardrails
- Activating Day Off / Pause Day triggers:
  - **Streak Shield**: freezes active streaks for the day.
  - **Quiet Mode**: silences proactive nudges until tomorrow.
  - **Fair Insights**: excludes the day off from lowering weekly averages.
  - **One-Tap Task Shift**: offers to move flexible tasks to tomorrow while preserving fixed appointments and reminders.
- **Anti-Avoidance Intelligence**:
  - Planned weekly rest days (stored in Spongy Memory, e.g., Fridays) are always free and guilt-free.
  - Unplanned pauses receive a small healthy allowance (e.g., 1 per week or 3 per month with full Streak Shield).
  - Repeating unplanned pauses (e.g., exceeding allowance, 2+ days in a row, or pausing whenever a heavy project is due) triggers an **honest pattern call-out**, pauses automatic free streak shields, and proposes a **15-Minute Low-Energy Minimum Day** pivot to protect real momentum before allowing a full shutdown.

---

## 3. Advanced Real-World Time Scenarios

### 3.1 Two-Way Timer Drift (Overtime and Early Finish)
- Right now `hooks/useTaskTimers.ts` flips countdown tasks to `done` at `00:00`.
- **Overtime Bridge**: Record `autoCompletedAt` on countdown expiry and expose a one-tap **`+ Still Working`** button on the Notification Center companion. If the user later says *"The task that finished earlier, I actually just wrapped up now (minus a 20m break)"*, Spongy computes `now - autoCompletedAt - breaks/detours`, adds the net overtime to the task's recorded duration, updates `completedAt`, and logs the `20m` break as its own block.
- **Early Finish Trim**: If the user set 2 hours on Task A, finished in 45 minutes without tapping the phone, and moved into Task B, Spongy shrinks Task A to `45m` and assigns the remaining `1h 15m` to Task B (or free time).
- **Runaway Timer Reconciliation**: Spoken truth trims forgotten multi-hour live timers back to real duration and logs subsequent blocks cleanly with Undo.

### 3.2 Elastic Time-Range Envelopes
- Users can log work as a **clock range** (`13:00 to 17:00 Backend Refactor`) instead of running an up/down timer.
- **Exact Clock Carve-Outs**: *"Took a call 2:30 to 3:00, wasted 3:00 to 3:20 scrolling"* splits the timeline visually into `1:00-2:30 Backend`, `2:30-3:00 Call`, `3:00-3:20 Wasted`, `3:20-5:00 Backend`.
- **Fuzzy Duration Carve-Outs**: *"During that 1-to-5 block I spent 40m helping Sarah fix CSS, took a 20m break, and wasted 25m on YouTube"* automatically deducts `1h 25m` from Backend Refactor (leaving `2h 35m` net focus), credits `40m CSS Fix` as reactive/productive work, and logs `20m Break` + `25m Drift` inside the window without forcing invented clock minutes.
- **Late Retroactive Edits**: Users can carve additional breaks or detours into an earlier range hours later.
- **Fuzzy Standalone Durations**: *"Spent 2 hours on design"* logs as a clean duration block without forcing fake start/end clock hours.
- **Overlapping Clock Blocks**: Saves the new block and presents a 1-tap toggle on the receipt (**Trim overlap** vs. **Keep both**).

### 3.3 Scope Explosion Splitting
- When a small planned task balloons mid-flight (e.g., fixing a webhook uncovered schema migration work), Spongy keeps the parent task, breaks out completed discoveries as **done subtasks credited today** (with their full spent time), and carries forward only the unfinished remainder to tomorrow.

### 3.4 Retroactive Yesterday Rescue and Streak Healing
- Spongy can reach back into yesterday's record to reverse a false post-cutoff `not_done`, place late pre-sleep work on yesterday's timeline, and **automatically heal** any streak broken overnight.
- Partial overnight work splits cleanly: completed hours credited to yesterday, remaining continuation placed on today.

### 3.5 Parallel Multitasking Lanes
- Intentional overlaps (e.g., listening to a system design lecture during a 45-minute commute, or answering client emails while a build compiles for 30 minutes) render **side by side** in parallel lanes.
- Wall-clock awake hours stay mathematically honest (`45m` elapsed, never `90m`), while the learning/work project still receives full effort credit (`+45m`).

### 3.6 Forward Live Triage and Timed Check-Ins
- Users can ask before acting: *"I have 35 minutes before my meeting and low energy, what should I do?"* or *"Check on me at 5 PM."*
- Spongy matches or slices an achievable block to fit available time and energy, launches the live session on the Notification Center companion, and schedules a targeted check-in when the window closes.

---

## 4. Zero-Setup Hierarchy, Multi-Intent, Widgets and Memory

### 4.1 Confirm-Before-Linking (Zero Silent Guesses)
- **Inferred / Unmentioned Entities**: Spongy **never** silently links an activity to a project, subcategory, or goal when the user did not name it. It saves the activity unlinked first and displays a confirmation chip explaining the match or pattern (e.g., *"Matches 'Nizam Auth' (3 related sessions) - Link?"*).
- **Pattern Promotion & Retroactive Batch Linking**: Casual one-off errands do not trigger nagging chips. Once the user explicitly names substantial work or 2+ related unlinked logs appear, Spongy offers one tap to create the Project/Subcategory/Goal and retroactively link the earlier sessions.
- **Explicit Commands**: If the user directly says *"Log 1 hour on Nizam Auth"* and `Nizam Auth` exists, Spongy links it immediately (with Undo on the receipt). If `Nizam Auth` does not exist yet, Spongy asks with a one-tap create chip before creating the hierarchy node.

### 4.2 One-Breath Multi-Intent Orchestration
- A single voice or chat message can create/update all domains at once: Activity Logs, Tasks, Timers, Alarms/Reminders, Voice/Text Notes, Goal Milestones, and UI Widgets.
- Responds with one combined **Receipt Widget** displaying every applied change, each with individual **Edit** and **Undo** controls.

### 4.3 Native Dynamic Widgets (Touch + Voice Parity)
- Built as native animated React Native widgets (no runtime arbitrary AI-generated HTML/WebView mini-apps).
- Core catalog: accomplishment recaps, time blocks, morning gap check, wasted-time/drift reflections, active session HUD, goal momentum, streak shield / low-energy pivot, and flexible custom personal trackers (e.g., reading minutes, client vs. product split, launch countdown).
- **Two-Tier Lifespan**:
  - *Daily Moment Widgets*: scoped to their specific date (replayed anytime via the **Day Wheel**), starting clean each new morning.
  - *Ongoing Pinned Trackers*: persist across days until unpinned by the user or Spongy.
- **Full Touch + Voice Parity**: Users can tap, edit, reorder (long-press drag), unpin, or reset any widget by hand; Spongy respects manual adjustments.

### 4.4 Transparent Spongy Memory
- Seeded by a **30-second skippable intro** on first flip to `Spongy` (wake window, sleep cutoff, weekly rest day, top priority), backed by quiet progressive learning if skipped.
- Stores durable user facts, adaptive rules, custom tracker definitions, and UI/view preferences.
- Fully exposed in a **Spongy Memory** panel where every entry can be viewed, edited, or deleted.

---

## 5. Proactivity, Persistent Companion, Gemini Audio and Offline

### 5.1 Persistent Notification Center Companion
- Remains pinned in the phone's Notification Center / Lock Screen until explicitly disabled inside **Settings**.
- *Platform behavior*: Android supports persistent ongoing notifications 24/7. iOS Live Activities stay pinned for Apple's active window (8 to 12 hours per session) and automatically refresh on app interaction.
- **State-Adaptive Controls**:
  - *Before Day Start*: "Ready when you are" + **`Start My Day`**, **`Day Off`**, **`Voice Note`**.
  - *Day Active (Idle)*: Today's focus total + **`Voice Log`**, **`Start Focus`**.
  - *Session Running*: Live activity timer + **`Pause`**, **`Done`**, **`+ Still Working`** (when auto-completed), **`Voice Update`**.

### 5.2 Persona, Language Matching and Anti-Annoyance Cap
- **Tone**: Warm, sharp, direct teammate; zero guilt, zero lectures.
- **UI-First Responses**: Spawns/morphs visual widgets immediately with haptics plus a concise 1 to 2 line text reply (optional spoken voice readout toggle).
- **Automatic Bilingual Mirroring**: Replies naturally in Arabic, English, or mixed Arabic + English technical terms matching the user's message, regardless of the static app UI language setting.
- **Push Cap**: Outside the pinned companion, proactive push nudges are strictly capped at **2 to 3 high-signal moments per day** (never before Day Start, never on Days Off, never during sleep cutoff).

### 5.3 1-Pass Gemini Multimodal Audio + Tool-Calling
- Primary pipeline sends raw audio directly to **Gemini Flash** (Convex action) with workspace context (project names, active tasks, today's blocks, bilingual vocabulary).
- Returns **both** a visible, user-editable verbatim transcript **and** structured tool calls in one pass (faster and more accurate on Arabic/English code-switching than a separate STT hop).
- Keeps existing Groq Whisper (`convex/audio.ts`) strictly as an automatic fallback if Gemini errors out.

### 5.4 Offline Capture Queue
- Voice and text messages sent offline save locally with their **original client timestamp** and display *"Saved offline, Spongy will organize this once connected"*.
- On reconnect, queued captures replay idempotently using `localId`, run through Gemini, and slot activities into the exact original times of day.

---

## 6. Proposed Convex Data Model Extensions

All new client-creatable tables follow the repository's existing `localId` offline idempotency convention (`convex/schema.ts`, `convex/idempotency.ts`).

| Table | Purpose | Key Fields |
| :--- | :--- | :--- |
| `daySessions` | Tracks each awake day's boundary, rest mode, and reconciliation state | `userId`, `dayKey` (YYYY-MM-DD of awake day), `startedAt`, `startSource` (`explicit` \| `implicit`), `closedAt`, `wakeBaselineMins`, `sleepCutoffMins`, `morningGapStatus` (`none` \| `pending` \| `resolved`), `mode` (`normal` \| `low_energy` \| `day_off_planned` \| `day_off_unplanned`), `streakShieldUsed`, `avoidanceFlagged`, `localId` |
| `activityLogs` | Unified ledger of what actually happened (planned, reactive, rest, drift) | `userId`, `dayKey`, `title`, `bucket` (`planned_focus` \| `reactive_work` \| `rest` \| `drift`), `startTime` (optional for fuzzy durations), `endTime` (optional), `durationMs`, `isFuzzyDuration`, `parallelLaneGroupId` (optional), `parentEnvelopeId` (optional for range carve-outs), `source` (`voice` \| `chat` \| `timer` \| `auto_app` \| `manual`), `linkedTodoId` (optional), `linkedProjectId` (optional), `linkedGoalId` (optional), `linkStatus` (`none` \| `suggested` \| `confirmed` \| `explicit`), `autoCompletedAt` (optional), `reconciledFromDriftMs` (optional), `undoBatchId` (optional), `localId` |
| `spongyWidgets` | Dynamic native widgets (moment cards and pinned ongoing trackers) | `userId`, `widgetType`, `title`, `scope` (`day` \| `pinned`), `dayKey` (optional when `scope === 'day'`), `pinToNormal`, `order`, `configJson`, `isHidden`, `localId` |
| `spongyMemories` | Transparent user-editable facts, rules, and preferences | `userId`, `kind` (`wake_baseline` \| `sleep_cutoff` \| `rest_day` \| `priority` \| `rule` \| `preference` \| `fact`), `key`, `value`, `source` (`intro` \| `conversation` \| `inferred`), `isUserConfirmed`, `updatedAt`, `localId` |
| `spongyMessages` | Voice/chat turns, editable transcripts, offline queue, and undo receipts | `userId`, `dayKey`, `role` (`user` \| `spongy`), `text`, `audioStorageId` (optional), `transcript` (optional), `recordedAt`, `syncStatus` (`queued_offline` \| `processing` \| `applied` \| `failed`), `receiptItems` (array of `{ id, kind, summary, targetId, undone, canUndo }`), `suggestedLinks` (array of confirm-to-link chips), `localId` |

### Existing Table Additions (Minimal)
- `todos`: add optional `autoCompletedAt` (`v.optional(v.number())`), `actualDurationMs` (`v.optional(v.number())`), and `originDayKey` (`v.optional(v.string())`) to power bidirectional timer drift and awake-session night-owl continuity without breaking existing tasks.
