# Testing Patterns

**Analysis Date:** 2026-12-24

## Test Framework

**Runner:**
- No configured unit, component, or end-to-end test runner is detected.
- Config: no Jest, Vitest, Detox, Playwright, or React Native test configuration file exists.

**Assertion Library:**
- No assertion library is installed or configured as a direct dependency.
- There are no `describe`, `it`, `test`, or `expect` suites in the source tree.

**Run Commands:**
```bash
npm run lint             # Run Expo ESLint
npm start                # Start Expo development server
npm run web              # Start Expo web development server
```

**Important:** `package.json` only declares `start`, `reset-project`, `lint`, and `web`. There is no test or coverage script.

## Test File Organization

**Location:**
- No co-located `.test.*` or `.spec.*` files and no `__tests__`, `test`, or `tests` directories were detected.
- Diagnostic utilities live under `utils/` rather than test directories.

**Naming:**
- The ad hoc diagnostic utilities are `utils/offlineFirstTest.ts` and `utils/neomorphismTest.ts`.
- `test_pause.ts` is a standalone root-level script-like file, not a recognized test suite.

**Structure:**
```
utils/
├── offlineFirstTest.ts   # Runtime CRUD/migration/sync/conflict/performance checks
├── neomorphismTest.ts    # Runtime theme, shadow, integration, and accessibility checks
test_pause.ts             # Manual Convex HTTP probe
```

## Test Structure

**Suite Organization:**
```typescript
// utils/offlineFirstTest.ts
export interface TestResult {
  testName: string;
  success: boolean;
  message: string;
  duration: number;
}

class OfflineFirstTester {
  async runAllTests(userId: string): Promise<TestResult[]> {
    const tests: TestResult[] = [];
    tests.push(await this.testLocalDatabaseOperations(userId));
    // Additional diagnostic checks...
    return tests;
  }
}

export default OfflineFirstTester.getInstance();
```

The offline diagnostic class uses explicit private methods and returns result objects. The public surface is a singleton default export from `utils/offlineFirstTest.ts`.

**Patterns:**
- Setup is performed inside individual diagnostic methods with synthetic data and real local-storage/database operations.
- The offline diagnostic creates, reads, updates, deletes, and cleans up todo records through `utils/localDatabase.ts`.
- The performance check creates 100 todo records and measures create, read, and update duration in `utils/offlineFirstTest.ts`.
- Theme diagnostic methods return a single result or collect results in `runAllTests`; they do not use a test framework lifecycle.
- No standard before/after hooks or teardown framework exists.

## Mocking

**Framework:** No mocking framework is configured.

**Patterns:**
- The ad hoc offline tests use the real `utils/localDatabase.ts`, `utils/periodicSyncManager.ts`, and `utils/offlineMigration.ts` implementations.
- `utils/neomorphismTest.ts` passes color/theme objects directly and contains a placeholder contrast function that always returns `5.5`; it does not mock UI or platform APIs.
- `test_pause.ts` uses a real `ConvexHttpClient` and direct `fetch` call, but does not execute an assertion harness.

**What to Mock:**
- No repository convention exists because there is no test framework.
- External-provider and network mocking are not implemented.

**What NOT to Mock:**
- No guidance is codified.

## Fixtures and Factories

**Test Data:**
```typescript
const testTodo: Omit<LocalTodo, '_id' | 'createdAt' | 'updatedAt' | '_version'> = {
  userId,
  text: 'Test Todo for Offline-First',
  status: 'not_started',
  priority: 'high',
  isDeleted: false,
};
```

Synthetic todo records and conflict records are constructed inline in `utils/offlineFirstTest.ts`. `utils/neomorphismTest.ts` reads supplied theme values and checks required shadow keys directly.

**Location:**
- Inline fixtures are in `utils/offlineFirstTest.ts` and `utils/neomorphismTest.ts`.
- There is no shared fixture or factory directory.

## Coverage

**Requirements:** No coverage target is configured or enforced.

**View Coverage:**
```bash
# No coverage command is defined.
```

No coverage directory or coverage configuration is committed. `eslint.config.js` ignores `coverage/*`, but this does not represent an active coverage pipeline.

## Test Types

**Unit Tests:**
- Not detected. Validation functions in `utils/aiGoalValidation.ts` and utility modules have no corresponding test suites.

**Integration Tests:**
- The offline-first diagnostic in `utils/offlineFirstTest.ts` exercises integration across local database, migration, sync metadata, conflict resolution, and cleanup behavior.
- These checks are not registered with a runner and must be invoked manually or by future application code.

**E2E Tests:**
- No E2E framework or scenario suite is detected.

**Manual Diagnostics:**
- `test_pause.ts` is a manual HTTP/Convex probe that constructs a `ConvexHttpClient` and calls `fetch` against a configured Convex site URL.
- `utils/neomorphismTest.ts` performs in-process design and accessibility checks with result/report strings.

## Common Patterns

**Async Testing:**
```typescript
try {
  const created = await localDatabase.saveTodo(userId, testTodo);
  const read = await localDatabase.getTodoById(userId, created._id);
  if (!read || read.text !== testTodo.text) {
    throw new Error('Failed to read todo correctly');
  }
  return { testName: 'Local Database Operations', success: true, message: 'All CRUD operations working correctly', duration };
} catch (error) {
  return {
    testName: 'Local Database Operations',
    success: false,
    message: error instanceof Error ? error.message : 'Unknown error',
    duration,
  };
}
```

This pattern is used throughout `utils/offlineFirstTest.ts`: catch an exception or throw for failed assertions, return a `TestResult`, and record elapsed time.

**Error Testing:**
- The only explicit negative checks are hand-written `throw new Error(...)` conditions and `success: false` result objects.
- Convex functions in `convex/auth.ts` and `convex/todos.ts` also contain thrown domain errors, but there are no tests that assert those errors.

**Async/Promise Diagnostics:**
- `utils/offlineFirstTest.ts` uses `await` around real local database and migration operations.
- `utils/neomorphismTest.ts` is synchronous and returns arrays and formatted report strings.

---

*Testing analysis: 2026-12-24*
