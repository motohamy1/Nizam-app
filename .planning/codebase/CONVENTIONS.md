# Coding Conventions

**Analysis Date:** 2026-12-24

## Naming Patterns

**Files:**
- React screens and components use PascalCase `.tsx` names, with route screens under `app/` and reusable components under `components/`; examples include `app/auth.tsx`, `components/ActionModal.tsx`, and `components/spongy/SpongyFocalHUD.tsx`.
- Hooks use `use*.ts` or `use*.tsx`, for example `hooks/useOfflineMutation.ts`, `hooks/useAuth.tsx`, and `hooks/useDayWindow.ts`.
- Utility modules use lower camel-case names such as `utils/offlineStorage.ts`, `utils/aiGoalValidation.ts`, and `utils/conflictResolution.ts`.
- Platform-specific implementations use Expo/React Native suffixes such as `components/CrystalizedBall/CrystalizedBall.native.tsx`, `components/CrystalizedBall/CrystalizedBall.web.tsx`, and `components/CrystalizedBall/CrystalizedBall.tsx`.
- Directories use lower camel-case or descriptive feature names (`hooks/`, `utils/`, `convex/`, `components/ai-goals/`, `components/spongy/`); Expo Router route groups retain `(tabs)` in `app/(tabs)/`.

**Functions:**
- Public utility and hook functions use camelCase: `isGenericCategory`, `deriveCategoryFromIntent`, `sanitizeAIText`, `useOfflineMutation`, and `getServerNow` in `utils/aiGoalValidation.ts`, `utils/offlineStorage.ts`, and `hooks/useOfflineMutation.ts`.
- Event handlers are camelCase and commonly begin with `handle`, `on`, or `test`, such as `handleAuth` in `app/auth.tsx` and `testThemeSystem` in `utils/neomorphismTest.ts`.
- Private helper methods use camelCase, often prefixed with `private`, and singleton factories use `getInstance`.
- Convex function exports use camelCase and are named by domain operation, such as `signUp`, `signIn`, `getUserSettings`, `createTodo`, and `updateTodo` in `convex/auth.ts` and `convex/todos.ts`.

**Variables:**
- Local variables use camelCase, while module-level constants use both `UPPER_Snake_Case` (`VOLATILE_ARG_KEYS`, `OVERLAY_TTL_MS`) and descriptive camelCase constants depending on the module; examples are in `hooks/useOfflineMutation.ts` and `utils/offlineStorage.ts`.
- Boolean variables commonly use stateful prefixes such `is`, `has`, `loading`, and `visible`, for example `isArabic`, `isDarkMode`, `hasPendingTemp`, and `visible`.
- Temporary IDs use the `temp_` prefix, and in-memory cache keys commonly use `CACHE_`; both conventions are implemented in `utils/offlineStorage.ts` and `hooks/useOfflineMutation.ts`.

**Types:**
- Interfaces and type aliases use PascalCase: `TestResult`, `ShadowPreset`, `ColorScheme`, `ActionModalProps`, and `UseAudioPlayerCustomReturn` in `utils/offlineFirstTest.ts`, `hooks/useTheme.tsx`, `components/ActionModal.tsx`, and `hooks/useAudioPlayer.ts`.
- Props interfaces are named with a `Props` suffix, for example `ActionModalProps` and `UseAIGoalSessionProps`.
- Convex document IDs use generated `Id<"table">` types and local persistence types use interfaces such as `LocalTodo`; examples appear in `hooks/useAuth.tsx` and `utils/localDatabase.ts`.

## Code Style

**Formatting:**
- The codebase uses two-space indentation, trailing semicolons, and 80–120 column lines in many files, but no repository-wide Prettier configuration was detected.
- Quote style is inconsistent: single quotes are common in app and utility code, while Convex and some newer/utility modules mix double quotes; match the surrounding file rather than rewriting unrelated lines.
- JSX props are generally written vertically when lists or expressions become large, and dynamic styles use arrays such as `[styles.container, { backgroundColor: colors.bg }]` (`app/auth.tsx`).
- React Native styles are created with `StyleSheet.create(...)`; shared color/font geometry is commonly passed through theme or utility objects (`hooks/useTheme.tsx`, `components/spongy/spongyTheme.ts`).

**Linting:**
- ESLint 9 is configured through the Expo flat config in `eslint.config.js`, with `eslint-config-expo/flat` as the base.
- `eslint.config.js` ignores `dist/*`, `node_modules/*`, `build/*`, `coverage/*`, and `*.min.js`.
- TypeScript strict mode is enabled by `tsconfig.json` through `expo/tsconfig.base`; the project also defines `@/*` as an alias for the repository root.
- Run lint with `npm run lint`, which executes `expo lint` according to `package.json`.

## Import Organization

**Order:**
- Imports are generally grouped at the top of the file, but exact package/local ordering is not consistently enforced.
- Alias imports (`@/`) are preferred for cross-area modules and generated Convex APIs, for example `@/hooks/useTheme`, `@/utils/i18n`, and `@/convex/_generated/api`.
- Relative imports are used for nearby modules and Convex internals, for example `./_generated/server`, `./localDatabase`, and `../utils/notifications`.
- External package imports usually follow React/React Native imports or appear adjacent to aliases; no enforced blank-line sections or import sorting rule was detected.

**Path Aliases:**
- `@/*` maps to the repository root in `tsconfig.json`, so use it for modules outside the current directory such as `@/utils/offlineStorage`.
- Cross-platform component entry names may omit platform suffixes and rely on Metro resolution, for example `components/CrystalizedBall/CrystalizedBall.tsx` resolving a platform-specific sibling.

## Error Handling

**Patterns:**
- UI async flows validate inputs before execution and catch failures at the action boundary; `app/auth.tsx` reports the first line of a Convex error through `Alert.alert` and clears loading state in `finally`.
- Convex mutations throw `Error` instances for invalid state or credentials, for example duplicate email and invalid sign-in cases in `convex/auth.ts`.
- Storage and network helpers catch failures, log a warning, and return a safe fallback or local cache value; see `hooks/useTheme.tsx`, `utils/offlineStorage.ts`, and `hooks/useOfflineMutation.ts`.
- Utility test runners convert exceptions into `{ success: false, message, duration }` results instead of rethrowing; see `utils/offlineFirstTest.ts`.
- Optional synchronization and passive logging operations often use empty or warning-only catches so a secondary side effect does not block primary behavior; examples include `convex/todos.ts`, `convex/spongy.ts`, and `utils/notifications.ts`.
- Convex HTTP endpoints catch request errors and return explicit `Response` status objects in `convex/http.ts`.

## Logging

**Framework:** Native `console` is the primary logging framework; no structured logger or analytics abstraction was detected.

**Patterns:**
- Use `console.warn` for recoverable fallbacks and provider/model retries, such as external AI provider failures in `convex/audio.ts` and `convex/aiNotes.ts`.
- Use `console.error` for action failures and caught background-task exceptions, such as `utils/backgroundTask.ts` and `convex/http.ts`.
- Use `console.log` for diagnostics and ad hoc test progress, such as `utils/offlineFirstTest.ts` and `utils/neomorphismTest.ts`.
- Avoid logging sensitive request or credential values; existing auth and storage code logs errors/fallback state rather than passwords or tokens.

## Comments

**When to Comment:**
- Comments explain complex state transitions, synchronization invariants, and platform-specific workarounds rather than restating ordinary JSX or code.
- Long implementations use section separators and numbered phases, such as the optimistic mutation flow in `hooks/useOfflineMutation.ts` and cache overlays in `utils/offlineStorage.ts`.
- Utility validation and AI behavior modules include JSDoc-style summaries and inline examples for domain rules, for example `utils/aiGoalValidation.ts`.
- Ad hoc test and migration code uses step comments to describe expected behavior and cleanup.

**JSDoc/TSDoc:**
- JSDoc is used selectively for module and function intent, especially in `utils/aiGoalValidation.ts`; it is not uniformly applied to every exported function.
- React components and hooks generally rely on explicit TypeScript props/interfaces instead of TSDoc.

## Function Design

**Size:** Functions range from small utilities to large orchestration and Convex handlers. Preserve local section structure for long state-machine implementations rather than introducing unrelated abstractions.

**Parameters:** Hooks and utility functions prefer named options objects or a small set of typed parameters. Mutations receive Convex `args` objects, React callbacks receive event/state values, and generic list helpers use `any` or concrete local interfaces where typed definitions exist.

**Return Values:** Async functions commonly return typed promises or nullable domain records; UI mutations may return optimistic fallback objects immediately and rethrow only when local queueing itself fails. Convex query/mutation handlers use explicit values or `null` for not-found cases, and several diagnostic functions return explicit `{ success, ... }` result objects.

## Module Design

**Exports:** Most utilities and hooks use named exports plus a default export where a singleton or primary function is exposed. Components such as `components/ActionModal.tsx` commonly use named or default component declarations according to their import usage.

**Barrel Files:** Small index files are used for feature folders and grouped components, for example `components/keyboard/index.ts`, `components/home/index.ts`, `components/spongy/index.ts`, and `components/ScrollStack/index.ts`. Barrel exports are not used consistently across the whole project.

---

*Convention analysis: 2026-12-24*
