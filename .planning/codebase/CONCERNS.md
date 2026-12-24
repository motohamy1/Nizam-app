# Codebase Concerns

**Analysis Date:** 2026-12-24

## Tech Debt

**Two parallel offline-mutation implementations coexist:**
- Issue: The application has one full queue/sync implementation under `hooks/` and `utils/offlineStorage.ts`, plus a legacy implementation under `src/hooks/` and `src/utils/asyncStorage.ts`. Their queue formats, retry behavior, temp-ID handling, and cache behavior differ.
- Files: `hooks/useOfflineMutation.ts`, `hooks/useSyncManager.ts`, `utils/offlineStorage.ts`, `src/hooks/useOfflineMutation.ts`, `src/hooks/useSyncManager.ts`, `src/utils/asyncStorage.ts`
- Impact: Offline mutations can be queued in the wrong store or processed with inconsistent semantics. Fixing a sync bug in only one path leaves the other path broken.
- Fix approach: Consolidate imports and consumers on `hooks/useOfflineMutation.ts`, `hooks/useSyncManager.ts`, and `utils/offlineStorage.ts`; remove or explicitly re-export the legacy `src/` implementations after migration.

**Periodic sync is a nonfunctional scaffold:**
- Issue: `utils/periodicSyncManager.ts` logs sync attempts but does not call Convex, fetch remote data, or obtain the current user. `getCurrentUserId()` always returns `null`, and todo/project remote fetches are hard-coded to empty arrays.
- Files: `utils/periodicSyncManager.ts:68-93`, `utils/periodicSyncManager.ts:143-205`, `utils/periodicSyncManager.ts:296-305`
- Impact: Code labeled as background and manual sync does not sync any data. It can report successful completion while no pending mutations have reached the server.
- Fix approach: Integrate the queue-based sync implementation already in `hooks/useSyncManager.ts`, or replace this class with a real Convex batch sync and remove the unused scaffold.

**Large modules concentrate many responsibilities:**
- Issue: Core files are thousands of lines and combine UI, state, persistence, domain logic, and rendering. The largest examples are `convex/spongy.ts`, `components/DayTimelineSchedule.tsx`, `app/(tabs)/spaces.tsx`, `app/(tabs)/planner.tsx`, `components/TaskDetailModal.tsx`, and `app/note-detail.tsx`.
- Files: `convex/spongy.ts`, `components/DayTimelineSchedule.tsx`, `app/(tabs)/spaces.tsx`, `app/(tabs)/planner.tsx`, `components/TaskDetailModal.tsx`, `app/note-detail.tsx`
- Impact: Changes have high regression risk, duplicate logic is likely, and build or editor diagnostics become harder to isolate.
- Fix approach: Extract domain operations, hooks, and render subcomponents; add focused tests at the extracted boundaries.

**Migration and cache cleanup preserve only part of the data model:**
- Issue: `utils/offlineMigration.ts` migrates a selected subset of todo/project fields and omits many fields now present in `convex/schema.ts`. Cache clearing also relies on a hard-coded key format.
- Files: `utils/offlineMigration.ts:82-178`, `utils/offlineMigration.ts:181-201`, `convex/schema.ts`
- Impact: Users migrating from cached data can lose metadata such as subtasks, voice/audio fields, goals, categories, and AI note state.
- Fix approach: Add schema-driven migration validation and field-by-field completeness tests; migrate through versioned, typed payloads.

**Type safety is weakened in a rendering component:**
- Issue: `components/CrystalizedBall/CrystalizedBall.tsx` disables TypeScript checking for the entire file.
- Files: `components/CrystalizedBall/CrystalizedBall.tsx:1`
- Impact: Invalid props or platform-specific API mismatches in this large visual component can escape static analysis.
- Fix approach: Remove `@ts-nocheck`, repair reported errors, and split platform-specific implementations where appropriate.

## Known Bugs

**Guest-to-Convex identity can be lost or replaced offline:**
- Symptoms: The auth provider generates a local `guest_*` ID, then immediately attempts to replace it with a server anonymous ID. Sign-out and network fallback can also change the active ID.
- Files: `hooks/useAuth.tsx:64-117`, `hooks/useAuth.tsx:120-148`, `convex/auth.ts:6-13`
- Trigger: App launch without a stored server ID, then network timeout or sign-out.
- Workaround: Reconnect and relaunch; existing local guest data may not have migrated to the newly created Convex anonymous user.
- Fix approach: Persist one stable account identity, ensure anonymous and linked-account migrations are transactional, and prevent guest ID replacement until migration is complete.

**Conflict resolution is not connected to the live queue:**
- Symptoms: `utils/conflictResolution.ts` and `utils/periodicSyncManager.ts` implement conflict detection, but the live sync path in `hooks/useSyncManager.ts` simply replays mutations FIFO and coalesces selected timer states.
- Files: `utils/conflictResolution.ts`, `utils/periodicSyncManager.ts:211-292`, `hooks/useSyncManager.ts:194-302`
- Trigger: The same task or project is edited locally and remotely while offline.
- Workaround: Avoid simultaneous device edits; reconnect and verify server state manually.
- Fix approach: Add server revisions or creation timestamps to mutation payloads and apply a documented conflict policy in the live queue.

**Queue dependents can be dropped after a long wait:**
- Symptoms: Mutations waiting on temp IDs are deferred for 10 minutes, after which they are removed without a user-visible recovery mechanism.
- Files: `hooks/useSyncManager.ts:200-217`
- Trigger: A create mutation fails permanently or is dropped, while subtasks or links remain queued behind it.
- Workaround: Recreate the dependent entity after reconnecting.
- Fix approach: Preserve failed creates and dependents in a persistent recovery state, or surface a retry/discard action in the UI.

**Silent cache or storage failures can make offline state appear current:**
- Symptoms: Several cache and queue functions catch JSON/AsyncStorage errors and continue, log warnings, or return empty data.
- Files: `utils/offlineStorage.ts:288-346`, `utils/offlineStorage.ts:430-503`, `utils/offlineStorage.ts:577-592`, `utils/localDatabase.ts:81-161`
- Trigger: Corrupt AsyncStorage data, full device storage, or denied web storage.
- Workaround: Clear app storage or reinstall.
- Fix approach: Separate recoverable cache misses from queue/persistence failures and notify the user when data cannot be saved.

## Security Considerations

**Authorization is delegated to a caller-supplied user ID:**
- Risk: Convex functions do not call `ctx.auth`, `ctx.identity`, or a server-side identity lookup. Queries and mutations accept `userId` as an argument and compare or patch records using it.
- Files: `convex/auth.ts:86-125`, `convex/todos.ts`, `convex/projects.ts`, `convex/yearlyGoals.ts`, `convex/spongy.ts`
- Current mitigation: Minimal; most data functions validate the supplied ID against individual documents, but this is not a substitute for authentication.
- Recommendations: Integrate Convex auth identity, use `ctx.auth.getUserIdentity()` or an equivalent server-side session, and enforce ownership before every read or write.

**The custom password flow stores password hashes but has no server session:**
- Risk: `signIn` returns a raw Convex user ID, and the client persists that ID. It provides no authenticated session or cryptographic capability; anyone obtaining the ID can pass it to public functions.
- Files: `convex/auth.ts:58-84`, `hooks/useAuth.tsx:1-38`, `hooks/useAuth.tsx:90-118`, `app/auth.tsx:24-53`
- Current mitigation: Password hashing with bcrypt and password length validation in the UI.
- Recommendations: Replace user-ID identity with Convex/AuthKit auth tokens or another authenticated session system; enforce minimum password and rate limits server-side.

**Public HTTP voice endpoints accept user-controlled IDs and allow wildcard CORS:**
- Risk: `/api/voice/orchestrate` trusts `userId` from the query string and invokes AI/storage operations; `/api/voice/transcribe` is unauthenticated. CORS allows `*`.
- Files: `convex/http.ts:8-16`, `convex/http.ts:32-78`, `convex/http.ts:99-132`
- Current mitigation: Basic payload and required-field validation; API keys remain server-side environment variables.
- Recommendations: Require authenticated session claims or signed short-lived requests, validate ownership, bind requests to a server-known identity, add rate limits and payload limits, and restrict CORS to known origins.

**Storage upload URLs are not tied to a verified owner:**
- Risk: `generateUploadUrl` and profile/audio upload paths do not appear to verify a user identity before creating storage access or attaching a storage ID.
- Files: `convex/auth.ts:128-145`, `convex/audio.ts`, `utils/voiceUpload.ts`
- Current mitigation: Storage IDs are recorded by associated app mutations, but the association is caller supplied.
- Recommendations: Require identity on upload endpoints and validate audio/image MIME type, size, ownership, and lifecycle cleanup.

**Gemini API keys are referenced in query strings for outbound provider calls:**
- Risk: Convex server code builds Gemini URLs with `key=${geminiApiKey}`, so provider credentials are part of outbound URL state and should be treated as secret-bearing telemetry.
- Files: `convex/spongyAI.ts:398`, `convex/aiNotes.ts:191`, `convex/audio.ts:243`
- Current mitigation: The key is sourced from server environment variables rather than client code.
- Recommendations: Keep credentials in provider SDK headers or server-side secret configuration, and verify provider and deployment logging do not retain request URLs.

## Performance Bottlenecks

**Several Convex queries collect entire entity sets:**
- Problem: Multiple paths use unbounded `.collect()` calls and then filter or sort in JavaScript.
- Files: `convex/todos.ts`, `convex/projects.ts`, `convex/insights.ts`, `convex/spongy.ts`, `convex/topics.ts`
- Cause: User data is indexed mainly for IDs, but many result sets lack pagination or date-range predicates.
- Improvement path: Add narrow indexes, pagination, bounded query ranges, and aggregate views or scheduled rollups.

**Offline mutation processing waits eight seconds per item and retries on 30-second intervals:**
- Problem: A stalled mutation can hold FIFO queue progress for up to eight seconds, and no-capacity queues wait up to 30 seconds between scheduled passes.
- Files: `hooks/useSyncManager.ts:176-192`, `hooks/useSyncManager.ts:218-249`, `hooks/useSyncManager.ts:140-155`
- Cause: Timeout and polling were added to avoid socket stalls.
- Improvement path: Use per-queue exponential backoff, classify network errors centrally, and avoid duplicate 30-second polling while queue listeners already trigger work.

**Large screens and components perform substantial inline work:**
- Problem: Calendar, task, notes, and spaces screens combine rendering, data transforms, and animation state in files above 1,000 lines.
- Files: `app/(tabs)/planner.tsx`, `app/(tabs)/spaces.tsx`, `components/DayTimelineSchedule.tsx`, `components/spongy/SpongyWheelChron.tsx`, `components/spongy/LiquidDrag.tsx`
- Cause: Shared data structures and derived arrays are recomputed and passed through deep component trees.
- Improvement path: Memoize derived state, virtualize long lists, move geometry/transformation helpers out of render components, and profile on low-end devices.

**Cache overlays and temp documents are entirely in memory:**
- Problem: Optimistic overlays, tombstones, temp documents, and ID mappings may only exist in process memory or are persisted inconsistently.
- Files: `utils/offlineStorage.ts:16-155`, `utils/offlineStorage.ts:389-420`
- Cause: The cache system uses module globals plus AsyncStorage with TTL cleanup.
- Improvement path: Persist the overlay/tombstone state needed across app restarts and add one explicit versioned cache schema.

## Fragile Areas

**Offline queue behavior is heavily dependent on temp-ID remapping:**
- Files: `hooks/useOfflineMutation.ts:32-74`, `hooks/useOfflineMutation.ts:88-145`, `hooks/useSyncManager.ts:94-139`, `utils/offlineStorage.ts:360-420`
- Why fragile: Mutation payloads are rewritten recursively, creation mappings are asynchronous, and dependent mutations stop the entire FIFO batch if IDs are unresolved.
- Safe modification: Add unit tests for nested temp IDs, remapping, coalescing, retry, and process-death cases before changing queue logic.
- Test coverage: No automated tests detected.

**Timer state has overlapping client/server clock logic:**
- Files: `utils/offlineStorage.ts:7-14`, `convex/todos.ts:360-430`, `hooks/useTaskTimers.ts`, `hooks/useDeadlineReminders.ts`
- Why fragile: Timer updates depend on server time, device time, paused elapsed duration, subtask budgets, and several coalescing rules.
- Safe modification: Centralize timer calculations into pure functions and test deadline, pause, resume, and parent-budget boundaries.
- Test coverage: No timer unit or integration tests detected.

**Voice/AI orchestration has many external provider fallbacks:**
- Files: `convex/http.ts`, `convex/audio.ts`, `convex/aiNotes.ts`, `convex/spongyAI.ts`
- Why fragile: Transcription, cleanup, provider selection, storage URLs, and response parsing span separate helpers and HTTP actions.
- Safe modification: Use typed provider adapters and mocks, and test empty audio, provider outages, parse failures, and non-English responses.
- Test coverage: No automated provider or HTTP tests detected.

## Scaling Limits

**No explicit pagination or bounded result ranges:**
- Current capacity: Reactive Convex queries are used for full app datasets; offline cache stores complete result arrays.
- Limit: Large task, note, log, and goal histories will increase query payload, cache storage, and UI transformation costs until data volume becomes unacceptable.
- Scaling path: Introduce paginated queries and indexes, archive or separate historical data, and cap offline cache payload sizes.

**API key-backed AI and voice operations have no visible quotas:**
- Current capacity: HTTP endpoints and Convex AI functions call Groq or Gemini when environment keys are configured.
- Limit: Public or abusive clients can consume provider quota and storage capacity without application-level quotas.
- Scaling path: Add authenticated per-user quotas, request debouncing, retry budgets, concurrency limits, and provider usage monitoring.

## Dependencies at Risk

**Custom auth built on bcryptjs rather than Convex auth/session infrastructure:**
- Risk: The app has no standard identity lifecycle, password recovery, session revocation, or MFA.
- Impact: Account security and cross-device sign-in cannot be upgraded safely by local patches.
- Migration plan: Adopt Convex-compatible authentication and migrate existing password records with a documented account-linking flow.

**Platform behavior depends on a large Expo/React Native dependency set:**
- Risk: The manifest combines many Expo modules and the project uses Expo SDK 58 plus React Native 0.88. Package upgrades can break native plugins or web-only fallbacks.
- Impact: Native build failures or runtime mismatches across iOS, Android, and web.
- Migration plan: Upgrade through Expo tooling, validate native permissions and background tasks on all platforms, and pin reproducible lockfile installs.

## Missing Critical Features

**No automated test suite or test runner:**
- Problem: `package.json` has only start, reset, web, and lint scripts; no test file pattern or test runner dependency was detected.
- Blocks: Safe changes to auth, offline sync, timer calculations, Convex mutations, and AI/provider fallbacks cannot be verified in CI.

**No application-level observability or structured error reporting:**
- Problem: Runtime failures are mostly written to `console.log`/`console.warn`/`console.error`; no error-tracking integration was detected.
- Blocks: Production failures, provider outages, queue drops, and migration corruption cannot be aggregated or diagnosed reliably.

**No deploy or verification workflow in package scripts:**
- Problem: The package scripts expose lint and local/platform start commands but no test, typecheck, build, or Convex deploy verification commands.
- Blocks: Pull requests or releases can ship TypeScript, runtime, native-build, or backend schema regressions unnoticed.

## Test Coverage Gaps

**Authentication and authorization:**
- What's not tested: Signup, sign-in, anonymous upgrade, sign-out, user-ID spoofing, settings ownership, and profile/storage ownership.
- Files: `convex/auth.ts`, `hooks/useAuth.tsx`, `app/auth.tsx`
- Risk: Security flaws or account data loss can go unnoticed.
- Priority: High

**Offline queue and sync:**
- What's not tested: FIFO replay, retries, coalescing, temp-ID remapping, process crashes mid-batch, orphaned creates, duplicate taps, and network loss.
- Files: `hooks/useOfflineMutation.ts`, `hooks/useSyncManager.ts`, `utils/offlineStorage.ts`
- Risk: Users can lose mutations or keep stale optimistic state after reconnecting.
- Priority: High

**Convex mutations and schema invariants:**
- What's not tested: Timer budgets, subtasks, soft deletes, idempotency, cross-document ownership, and invalid payload boundaries.
- Files: `convex/todos.ts`, `convex/projects.ts`, `convex/yearlyGoals.ts`, `convex/spongy.ts`, `convex/schema.ts`
- Risk: Invalid server state can be committed transactionally or corrupt linked entities.
- Priority: High

**Migration and cache recovery:**
- What's not tested: Existing AsyncStorage data, migration field completeness, cache corruption, partial migration, and forced re-migration.
- Files: `utils/offlineMigration.ts`, `utils/localDatabase.ts`, `utils/offlineStorage.ts`
- Risk: App upgrades can silently lose or misrepresent local data.
- Priority: High

**Voice and AI providers:**
- What's not tested: HTTP request validation, provider timeouts, empty or malformed audio, parsing fallbacks, and quota failures.
- Files: `convex/http.ts`, `convex/audio.ts`, `convex/aiNotes.ts`, `convex/spongyAI.ts`
- Risk: User recordings can fail or be misinterpreted without actionable recovery.
- Priority: Medium

**Platform UI and native integrations:**
- What's not tested: Web/mobile layout, notification scheduling, exact alarms, audio permissions, background fetch, and secure storage fallback behavior.
- Files: `app.json`, `utils/notifications.ts`, `utils/backgroundTask.ts`, `hooks/useVoiceRecorder.ts`, `hooks/useNotifications.ts`
- Risk: Features can work in Expo development but fail after installation or OS restrictions.
- Priority: Medium

---

*Concerns audit: 2026-12-24*
