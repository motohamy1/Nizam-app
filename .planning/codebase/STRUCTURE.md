# Codebase Structure

**Analysis Date:** 2026-12-24

## Directory Layout

```text
Prodo-app/
├── app/                 # Expo Router entry layouts and route screens
├── components/          # Reusable screens, cards, modals, widgets, and feature UI
├── hooks/               # React contexts and application hooks
├── utils/               # Offline storage, platform services, calculations, and helpers
├── convex/              # Convex schema, queries, mutations, actions, and cron/HTTP endpoints
├── assets/              # Images, sounds, and shared StyleSheet modules
├── constants/           # Static goal and AI template data
├── types/               # Shared TypeScript domain types
├── src/                 # Secondary/offline hook and utility compatibility area
├── scripts/             # Repository and maintenance scripts
├── config/              # Tool/configuration metadata
├── build/, dist*/,      # Generated or build/distribution output
├── specs/, docs/        # Planning and documentation artifacts
├── app.json             # Expo app configuration and native plugins
├── eas.json             # EAS build/deployment configuration
├── package.json         # Dependencies and npm scripts
└── tsconfig.json        # TypeScript aliases and compiler settings
```

## Directory Purposes

**`app/`:**
- Purpose: Expo Router navigation entry points.
- Contains: root layout, tab layout, authentication route, and detail routes.
- Key files: `app/_layout.tsx`, `app/(tabs)/_layout.tsx`, `app/(tabs)/index.tsx`, `app/(tabs)/planner.tsx`, `app/(tabs)/notes.tsx`, `app/(tabs)/spaces.tsx`, `app/(tabs)/insights.tsx`, `app/(tabs)/settings.tsx`

**`components/`:**
- Purpose: Reusable visual and interaction modules.
- Contains: cross-screen modals/cards, home widgets, Spongy companion UI, timeline/scroll stack UI, goal AI UI, and keyboard utilities.
- Key files: `components/ActionModal.tsx`, `components/TaskDetailModal.tsx`, `components/QuickAddTaskModal.tsx`, `components/home/`, `components/spongy/`, `components/ai-goals/`, `components/ScrollStack/`

**`hooks/`:**
- Purpose: React state providers and reusable application behavior.
- Contains: auth, theme, offline query/mutation/sync, notifications, timers, onboarding, and Spongy orchestration hooks.
- Key files: `hooks/useAuth.tsx`, `hooks/useTheme.tsx`, `hooks/useOfflineQuery.ts`, `hooks/useOfflineMutation.ts`, `hooks/useSyncManager.ts`, `hooks/useSpongyOrchestrator.ts`

**`utils/`:**
- Purpose: Infrastructure adapters and pure/side-effect utilities.
- Contains: Convex cache and queue storage, local database migrations, notifications, timers, i18n, date logic, voice upload, and AI prompt helpers.
- Key files: `utils/offlineStorage.ts`, `utils/localDatabase.ts`, `utils/offlineMigration.ts`, `utils/periodicSyncManager.ts`, `utils/i18n.ts`, `utils/notifications.ts`

**`convex/`:**
- Purpose: Convex backend implementation.
- Contains: schema, generated API/model files, domain query/mutation/action modules, HTTP routes, and cron jobs.
- Key files: `convex/schema.ts`, `convex/todos.ts`, `convex/projects.ts`, `convex/yearlyGoals.ts`, `convex/aiNotes.ts`, `convex/spongy.ts`, `convex/insights.ts`, `convex/http.ts`, `convex/crons.ts`

**`assets/`:**
- Purpose: Static media and shared visual StyleSheets.
- Contains: app icons, Spongy artwork, notification/alarm sounds, and route StyleSheet modules.
- Key files: `assets/images/nizam.png`, `assets/sounds/`, `assets/styles/home.styles.ts`, `assets/styles/planner.styles.ts`

**`constants/` and `types/`:**
- Purpose: Static templates and shared data contracts.
- Contains: goal templates and voice/AI goal types.
- Key files: `constants/goalTemplates.ts`, `constants/aiGoalTemplates.ts`, `types/aiGoals.ts`, `types/voiceNote.ts`

**`src/`:**
- Purpose: Secondary copies/compatibility implementations for offline hooks and AsyncStorage access.
- Contains: three offline hooks and an AsyncStorage utility.
- Key files: `src/hooks/useOfflineMutation.ts`, `src/hooks/useOfflineQuery.ts`, `src/hooks/useSyncManager.ts`, `src/utils/asyncStorage.ts`

**`scripts/`:**
- Purpose: Maintenance and project automation.
- Contains: reset scripts and repository utility scripts.
- Key files: `scripts/reset-project.js`

## Key File Locations

**Entry Points:**
- `package.json`: maps the app entry to `expo-router/entry` and defines npm scripts.
- `app/_layout.tsx`: root provider composition and global initialization.
- `app/(tabs)/_layout.tsx`: primary bottom/custom tab navigation.
- `app/(tabs)/index.tsx`: Home feature screen.
- `convex/http.ts`: HTTP voice/transcription endpoints.
- `convex/crons.ts`: scheduled insight jobs.

**Configuration:**
- `app.json`: Expo plugins, native permissions, web output, and bundle identifiers.
- `eas.json`: EAS build profiles.
- `metro.config.js`: Metro bundler configuration.
- `eslint.config.js`: lint configuration.
- `tsconfig.json`: TypeScript paths and compiler options.
- `convex/tsconfig.json`: Convex backend compiler configuration.
- `config/mcporter.json`: MCPorter/local tool configuration.

**Core Logic:**
- `hooks/useAuth.tsx`: identity and account state.
- `hooks/useOfflineQuery.ts`: cache-first reactive reads.
- `hooks/useOfflineMutation.ts`: optimistic local-write commands.
- `hooks/useSyncManager.ts`: queued mutation replay.
- `utils/offlineStorage.ts`: cache, queue, temp-id, overlay, and tombstone storage.
- `convex/schema.ts`: shared database model and indexes.
- `convex/todos.ts`: task/subtask/timer domain operations.
- `convex/projects.ts`: spaces, categories, projects, resources, and planner items.
- `convex/yearlyGoals.ts`: goal and achievement operations.
- `convex/spongy.ts`: activity, day session, memory, and widget state.
- `convex/insights.ts`: topic and productivity insight generation.

**Testing:**
- No dedicated test runner/configuration is detected in `package.json`.
- Source-adjacent test utilities include `utils/offlineFirstTest.ts`, `utils/neomorphismTest.ts`, and `test_pause.ts`.

## Naming Conventions

**Files:**
- Route files use Expo Router names in lower case or parentheses: `app/(tabs)/planner.tsx`, `app/note-detail.tsx`.
- React hooks use `use*.ts` or `use*.tsx`: `hooks/useNotifications.ts`, `hooks/useAuth.tsx`.
- Reusable UI components use PascalCase: `components/TaskDetailModal.tsx`, `components/CircularProgress.tsx`.
- Convex domain modules use camelCase: `convex/aiGoals.ts`, `convex/yearlyGoals.ts`.
- Utility modules use lower camelCase: `utils/taskDateUtils.ts`, `utils/offlineStorage.ts`.

**Directories:**
- Feature or reusable UI groups use lower-case directory names: `components/home/`, `components/spongy/`, `components/timeline/`.
- Expo special routes use parentheses: `app/(tabs)/`.

**Symbols:**
- Hook exports use `use...`; React providers use `*Provider` and consumers use `use*`.
- Convex exports use domain verbs such as `get`, `addTodo`, `updateGoal`, or `generateNoteSummary`.

## Where to Add New Code

**New Route/Screen:**
- Primary route code: `app/<route>.tsx` or `app/(tabs)/<route>.tsx`.
- Register tab routes in `app/(tabs)/_layout.tsx`; use standalone routes in `app/_layout.tsx` Stack declarations.
- Feature UI: `components/` or an appropriate feature subdirectory.
- Route-specific styles: `assets/styles/`.

**New Feature Component/Module:**
- Implementation: `components/<FeatureName>.tsx` or `components/<feature>/`.
- Shared feature state: `hooks/use<FeatureName>.ts` or `hooks/use<FeatureName>.tsx`.
- Pure calculations and formatters: `utils/`.

**New Convex Data/Operation:**
- Schema and indexes: `convex/schema.ts`.
- Domain query/mutation/action module: `convex/<domain>.ts`.
- Generated surface: refresh through Convex tooling; do not hand-edit `convex/_generated/`.
- Idempotency helper: `convex/idempotency.ts`.

**New Offline-Supported Mutation:**
- Implement the optimistic update in `utils/offlineStorage.ts`.
- Register the mutation path in `hooks/useSyncManager.ts`.
- Queue it through `hooks/useOfflineMutation.ts`.
- Use a `localId` and server idempotency check for create operations.

**New Utility:**
- General client utility: `utils/`.
- Hook wrapper: `hooks/`.
- Shared static types: `types/`.

**New Asset:**
- Images/icons: `assets/images/`.
- Notification/success sounds: `assets/sounds/`.
- Shared route styles: `assets/styles/`.

## Special Directories

**`convex/_generated/`:**
- Purpose: Generated Convex API, server, and data-model type surfaces.
- Generated: Yes
- Committed: Yes

**`build/`, `dist/`, `dist-test/`, `dist-test-ios/`, `dist-web-test/`:**
- Purpose: Build, export, or test distribution output.
- Generated: Yes
- Committed: Repository state should treat these as build artifacts rather than source.

**`node_modules/`:**
- Purpose: Installed npm dependencies.
- Generated: Yes
- Committed: No

**`.planning/codebase/`:**
- Purpose: GSD codebase architecture and structure maps.
- Generated: Yes
- Committed: Documentation artifact.

**`assets/sounds/`:**
- Purpose: Native notification and timer sound resources referenced in `app.json`.
- Generated: No
- Committed: Yes

**`store-screenshots/`, `goldie/`, `graphify-out/`:**
- Purpose: Repository-specific media, generated output, or tool artifacts.
- Generated: Mixed
- Committed: Repository state is the source of truth.

---

*Structure analysis: 2026-12-24*
