<!-- refreshed: 2026-12-24 -->
# Architecture

**Analysis Date:** 2026-12-24

## System Overview

```text
┌─────────────────────────────────────────────────────────────────────┐
│ Expo Router UI                                                       │
│ `app/` routes  ->  `app/(tabs)/` screens  ->  `components/`          │
├─────────────────────────────────────────────────────────────────────┤
│ Presentation & Application Hooks                                     │
│ `hooks/useAuth.tsx`, `hooks/useOfflineQuery.ts`,                     │
│ `hooks/useOfflineMutation.ts`, feature hooks, theme/i18n utilities   │
├─────────────────────────────────────────────────────────────────────┤
│ Offline Adapter / Local Cache                                        │
│ `utils/offlineStorage.ts`, `utils/localDatabase.ts`,                 │
│ `utils/offlineMigration.ts`, AsyncStorage                            │
├──────────────────────────────┬──────────────────────────────────────┤
│ Convex React subscriptions   │ Mutation replay / sync worker          │
│ `convex/react`               │ `hooks/useSyncManager.ts`              │
└──────────────────────────────┴──────────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│ Convex backend                                                       │
│ `convex/schema.ts`, domain modules, HTTP actions, scheduled jobs      │
└─────────────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| Root provider composition | Installs navigation, theme, secure auth, Convex, keyboard, and safe-area providers | `app/_layout.tsx` |
| Tab/navigation shell | Hosts Home, Planner, Notes, Spaces, Settings, and Insights routes | `app/(tabs)/_layout.tsx` |
| Route screens | Compose feature hooks and reusable components for each user workflow | `app/(tabs)/index.tsx`, `app/(tabs)/planner.tsx`, `app/(tabs)/notes.tsx`, `app/(tabs)/spaces.tsx`, `app/(tabs)/insights.tsx`, `app/(tabs)/settings.tsx` |
| Feature UI components | Render cards, modals, drawers, timelines, timers, goals, and Spongy companion UI | `components/`, especially `components/home/`, `components/spongy/`, `components/ScrollStack/` |
| Auth state | Restores a user or creates a local/Convex anonymous identity | `hooks/useAuth.tsx` |
| Reactive offline queries | Merge Convex subscriptions with persistent and optimistic local state | `hooks/useOfflineQuery.ts`, `utils/offlineStorage.ts` |
| Optimistic mutations | Queue writes, apply temp ids and cache overlays, and prevent duplicate taps | `hooks/useOfflineMutation.ts` |
| Sync worker | Replays queued mutations to Convex in FIFO order and remaps temp ids | `hooks/useSyncManager.ts` |
| Backend domain API | Implements queries, mutations, actions, and internal cross-domain operations | `convex/todos.ts`, `convex/projects.ts`, `convex/yearlyGoals.ts`, `convex/aiNotes.ts`, `convex/spongy.ts`, `convex/insights.ts` |
| Persistent data model | Defines Convex tables, indexes, and validators | `convex/schema.ts` |
| HTTP and scheduled integrations | Handles voice HTTP endpoints and recurring insight generation | `convex/http.ts`, `convex/crons.ts` |

## Pattern Overview

**Overall:** Expo Router client application with a feature-oriented component/hook layer and a Convex document-oriented backend.

**Key Characteristics:**
- Route files own screen composition; reusable UI is split into `components/`.
- Cross-cutting state is exposed mainly through React context and hooks.
- Reads prefer Convex's reactive `useQuery`, wrapped by an offline-first cache adapter.
- Writes are local-first: optimistic cache updates, AsyncStorage-backed queues, and later Convex replay.
- Backend modules are organized by domain (`todos`, `projects`, `yearlyGoals`, `spongy`, `insights`, `aiNotes`, `audio`).

## Layers

**Routing and app shell:**
- Purpose: Resolve deep routes and assemble global providers.
- Location: `app/`
- Contains: Expo Router layouts and route screens.
- Depends on: hooks, components, Convex provider, platform-safe UI providers.
- Used by: native and web entry points through `expo-router/entry`.

**Feature presentation:**
- Purpose: Render workflows and capture user actions.
- Location: `app/(tabs)/`, `components/`, `assets/styles/`
- Contains: route screens, modals, cards, themed widgets, local component state.
- Depends on: hooks, offline adapters, generated Convex API types, utility functions.
- Used by: navigation routes and composed feature widgets.

**Application hooks and state:**
- Purpose: Expose auth, theme, sync, notifications, offline reads/writes, timers, and domain orchestration.
- Location: `hooks/`
- Contains: React contexts and custom hooks.
- Depends on: Convex React, AsyncStorage/SecureStore, NetInfo, platform APIs.
- Used by: route screens and components.

**Offline adapters:**
- Purpose: Preserve responsiveness and recover writes across network loss.
- Location: `utils/offlineStorage.ts`, `utils/localDatabase.ts`, `utils/offlineMigration.ts`, `hooks/useOfflineQuery.ts`, `hooks/useOfflineMutation.ts`
- Contains: in-memory cache, persisted cache, mutation queue, temp-id mappings, overlays, tombstones, and sync utilities.
- Depends on: AsyncStorage, NetInfo, generated Convex API.
- Used by: feature screens and `hooks/useSyncManager.ts`.

**Backend domain modules:**
- Purpose: Authorize, validate, and mutate shared document data.
- Location: `convex/`
- Contains: schema, queries, mutations, actions, HTTP routes, cron jobs, and internal helpers.
- Depends on: generated server/API types and external AI/audio providers configured by environment.
- Used by: Convex React clients and HTTP callers.

## Data Flow

### Primary Query/Subscription Path

1. A route calls `useOfflineQuery(...)` with a domain cache key, generated Convex query, and user arguments (`app/(tabs)/index.tsx`, `hooks/useOfflineQuery.ts`).
2. `useOfflineQuery` starts or skips a Convex `useQuery`; it synchronously reads memory cache and asynchronously backfills persisted AsyncStorage cache (`hooks/useOfflineQuery.ts`, `utils/offlineStorage.ts`).
3. Live Convex data replaces the cache and is persisted; overlays and deletion tombstones keep unacknowledged optimistic state visible (`hooks/useOfflineQuery.ts`, `utils/offlineStorage.ts`).
4. The screen receives the merged array/object and renders feature components.

### Optimistic Mutation and Replay Path

1. A screen invokes `useOfflineMutation(api.<domain>.<function>, "<domain>:<function>")` (`hooks/useOfflineMutation.ts`).
2. The hook remaps previously synced temp ids, applies a custom or built-in optimistic cache update, and immediately registers a temp id.
3. The mutation is appended to `OFFLINE_MUTATION_QUEUE` in AsyncStorage (`utils/offlineStorage.ts`).
4. `useSyncManager` in the root layout listens for connectivity, queue events, and a retry interval (`app/_layout.tsx`, `hooks/useSyncManager.ts`).
5. The worker validates connectivity, remaps temp ids, calls `convex.mutation(...)`, saves server-id mappings, and removes each queue item after success (`hooks/useSyncManager.ts`).
6. Convex mutations enforce idempotency through `localId` where creation is queued (`convex/todos.ts`, `convex/idempotency.ts`).

### Authentication Path

1. `AuthProvider` restores `userId` from SecureStore or local memory fallback (`hooks/useAuth.tsx`).
2. It creates an anonymous Convex user when no persistent identity exists and upgrades local guest ids when online.
3. Route screens read `userId`, `language`, and profile settings through `useAuth()` and scope Convex queries by user id.

### Voice Orchestration Path

1. The client posts audio to `/api/voice/orchestrate` or `/api/voice/transcribe` (`convex/http.ts`).
2. Convex HTTP actions call audio transcription/cleanup and Spongy orchestration helpers (`convex/audio.ts`, `convex/spongyAI.ts`).
3. Orchestration writes or schedules domain changes back through Convex mutations and activity-log helpers (`convex/spongy.ts`, `convex/spongyAI.ts`).

**State Management:**
- Global auth and theme use React contexts from `hooks/useAuth.tsx` and `hooks/useTheme.tsx`.
- Most route state is local `useState`, `useMemo`, refs, and animated shared values.
- Shared offline/server state is coordinated through `utils/offlineStorage.ts` plus Convex reactive subscriptions.
- AsyncStorage persists onboarding preferences, home mode, caches, queue entries, and auth settings; SecureStore holds the auth id.

## Key Abstractions

**Offline query adapter:**
- Purpose: Hide cache, network, optimistic overlay, and tombstone behavior behind a typed hook.
- Examples: `hooks/useOfflineQuery.ts`, `utils/offlineStorage.ts`
- Pattern: Cache-first adapter over Convex reactive queries.

**Offline mutation adapter:**
- Purpose: Convert UI mutations into optimistic local effects plus durable replay jobs.
- Examples: `hooks/useOfflineMutation.ts`, `hooks/useSyncManager.ts`
- Pattern: Local-first command queue with temp-id remapping and idempotency.

**Domain backend modules:**
- Purpose: Separate application areas into independently testable Convex function surfaces.
- Examples: `convex/todos.ts`, `convex/projects.ts`, `convex/yearlyGoals.ts`, `convex/spongy.ts`, `convex/insights.ts`
- Pattern: Convex queries/mutations/actions grouped by data entity or capability.

**Generated API boundary:**
- Purpose: Supply typed client/server function references and document IDs.
- Examples: `convex/_generated/api.d.ts`, `convex/_generated/dataModel.d.ts`
- Pattern: Generated Convex surface consumed by routes and hooks.

**Screen component composition:**
- Purpose: Reuse large visual primitives and feature panels across routes.
- Examples: `components/home/`, `components/spongy/`, `components/ScrollStack/`, `components/ai-goals/`
- Pattern: Route-level orchestration with focused presentational components.

## Entry Points

**Mobile/web app:**
- Location: `package.json` -> `expo-router/entry`
- Triggers: Expo startup on iOS, Android, or web.
- Responsibilities: Load root layout providers and route the selected Expo Router screen.

**Root layout:**
- Location: `app/_layout.tsx`
- Triggers: App startup and route transitions.
- Responsibilities: Initialize fonts, providers, auth, onboarding, offline sync, notifications, and the top-level Stack.

**Tab navigation:**
- Location: `app/(tabs)/_layout.tsx`
- Triggers: Successful root initialization.
- Responsibilities: Provide the primary Home, Planner, Notes, Spaces, Settings, and Insights experience.

**Standalone routes:**
- Location: `app/auth.tsx`, `app/goals-detail.tsx`, `app/note-detail.tsx`, `app/year-detail.tsx`, `app/year-section.tsx`
- Triggers: Navigation, deep links, or feature actions.
- Responsibilities: Present authentication, detail, and goal/year workflows outside the tab shell.

**Convex HTTP routes:**
- Location: `convex/http.ts`
- Triggers: HTTP POST/OPTIONS requests.
- Responsibilities: Voice transcription and Spongy audio orchestration.

**Convex scheduled routes:**
- Location: `convex/crons.ts`
- Triggers: Convex cron schedules.
- Responsibilities: Generate daily, weekly, and monthly insight records.

## Architectural Constraints

- **Threading:** JavaScript/React Native event-loop model; background work is managed by hooks, Convex actions, Expo task APIs, and timers rather than application worker threads.
- **Global state:** Module-level memory caches and server-clock offsets live in `utils/offlineStorage.ts`; mutation queue state is in AsyncStorage. Context state lives in `hooks/useAuth.tsx` and `hooks/useTheme.tsx`.
- **Circular imports:** Domain modules can import internal generated API helpers and sibling backend modules; client code should continue to depend on generated APIs and hooks rather than Convex implementation internals.
- **Offline identity:** Backend user ids may be temporary `guest_*` strings until anonymous Convex upgrade succeeds.
- **Idempotency:** Server mutations must accept `localId` and use existing local-id indexes for replay-safe writes.

## Anti-Patterns

### Offline State Spread Across Local and Server Models

**What happens:** Screen code combines Convex subscriptions, local cache overlays, temp ids, and queue state through several separate utilities.
**Why it's wrong:** It raises the chance of stale UI, duplicate optimistic records, or lost identity remapping.
**Do this instead:** Add or change data behavior through `hooks/useOfflineQuery.ts`, `hooks/useOfflineMutation.ts`, and `utils/offlineStorage.ts`, keeping direct Convex cache assumptions out of screen components.

### Business Logic Embedded in Large Route Files

**What happens:** Feature-heavy route files such as `app/(tabs)/index.tsx` directly coordinate state, timers, and domain mutations.
**Why it's wrong:** The routes become difficult to isolate and test; change in one workflow can affect navigation, UI, and server calls together.
**Do this instead:** Put orchestration and platform behavior in domain hooks under `hooks/` and reusable UI in `components/`, leaving routes to compose those units.

## Error Handling

**Strategy:** Optimistic writes return immediately; transient network failures remain queued, permanent mutation failures are retried a bounded number of times, and UI hooks expose loading/error state where applicable.

**Patterns:**
- Network and timeout errors are explicitly classified in `hooks/useSyncManager.ts`; transient failures pause the queue instead of burning retry counts.
- Offline query and mutation hooks catch storage/network errors and return fallback data or throw for caller-visible mutations.
- Convex actions such as voice HTTP handlers translate failures into JSON HTTP responses (`convex/http.ts`).
- Platform storage access is guarded with fallbacks in `hooks/useAuth.tsx` and cache utilities.

## Cross-Cutting Concerns

**Logging:** Primarily `console.log`/`console.warn`/`console.error` in offline sync, auth, and backend action paths.
**Validation:** Convex `v.*` validators and table indexes in `convex/schema.ts`; mutations perform additional idempotency and relationship checks.
**Authentication:** Local identity restoration plus anonymous Convex user creation in `hooks/useAuth.tsx`; backend functions receive and scope by `userId`.

---

*Architecture analysis: 2026-12-24*
