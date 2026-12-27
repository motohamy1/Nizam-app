import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  hashPassword,
  isLegacyBcryptHash,
  validateSignUp,
  verifyPassword,
} from "./password";

/**
 * Auth layout
 * -----------
 * `signUp` / `signIn` are PUBLIC mutations that run in Convex's default V8
 * runtime and hash with WebCrypto PBKDF2 (see convex/password.ts).
 *
 * They used to call bcryptjs, which is pure JavaScript: a cost-10 hash/compare
 * takes longer than the 1s mutation limit, so every attempt died with a
 * generic "Server Error" (the deployment log said
 * "Function execution timed out (maximum duration: 1s)").
 *
 * `convex/authNode.ts` exposes the same two operations as Node-runtime actions
 * (used by the current app build). Both paths share the PBKDF2 format; the
 * Node actions can additionally verify legacy bcrypt hashes and upgrade them.
 */

// User-facing errors from updateSettings are thrown as ConvexError so the
// client receives a clean `{ code, message }` payload instead of a stack trace.
type AuthErrorCode =
  | "MISSING_FIELDS"
  | "INVALID_EMAIL"
  | "WEAK_PASSWORD"
  | "EMAIL_TAKEN"
  | "INVALID_CREDENTIALS";

const authError = (code: AuthErrorCode, message: string) =>
  new ConvexError({ code, message });

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Emails are matched case-insensitively and without surrounding spaces. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Emails are stored normalized, but older accounts may have been saved with
// mixed case/whitespace. Fall back to a case-insensitive scan when the index
// misses so those users can still sign in.
async function findUsersByEmail(ctx: QueryCtx | MutationCtx, rawEmail: string) {
  const email = normalizeEmail(rawEmail);
  if (!email) return [];

  const indexed = await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", email))
    .collect();
  if (indexed.length > 0) return indexed;

  const allUsers = await ctx.db.query("users").collect();
  return allUsers.filter(
    (u) => typeof u.email === "string" && normalizeEmail(u.email) === email
  );
}

/**
 * Creates a full account, or upgrades the caller's anonymous user in place so
 * its tasks/notes stay attached. Malformed or stale anonymous ids are ignored.
 */
async function insertOrUpgradeUser(
  ctx: MutationCtx,
  args: {
    email: string;
    passwordHash: string;
    name: string;
    anonymousId?: string;
  }
): Promise<Id<"users">> {
  const email = normalizeEmail(args.email);

  const existingUsers = await findUsersByEmail(ctx, email);
  if (existingUsers.length > 0) {
    throw new ConvexError("USER_EXISTS");
  }

  if (args.anonymousId) {
    const anonId = ctx.db.normalizeId("users", args.anonymousId);
    if (anonId) {
      const user = await ctx.db.get(anonId);
      if (user && user.isAnonymous) {
        await ctx.db.patch(anonId, {
          email,
          password: args.passwordHash,
          name: args.name,
          isAnonymous: false,
        });
        return anonId;
      }
    }
  }

  return await ctx.db.insert("users", {
    email,
    password: args.passwordHash,
    name: args.name,
    language: "en",
    notificationsEnabled: true,
    isAnonymous: false,
  });
}

export const createAnonymousUser = mutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.insert("users", {
      isAnonymous: true,
      language: "en",
      notificationsEnabled: true,
    });
  },
});

// ---------------------------------------------------------------------------
// Public sign up / sign in (V8 runtime, fast WebCrypto PBKDF2)
// ---------------------------------------------------------------------------

export const signUp = mutation({
  args: {
    email: v.string(),
    password: v.string(),
    name: v.string(),
    // Kept as a plain string: guests may hold a local "guest_..." id.
    anonymousId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const email = normalizeEmail(args.email);
    const name = args.name.trim();

    const validationError = validateSignUp(email, args.password, name);
    if (validationError) throw new ConvexError(validationError);

    const existingUsers = await findUsersByEmail(ctx, email);
    if (existingUsers.length > 0) throw new ConvexError("USER_EXISTS");

    const passwordHash = await hashPassword(args.password);

    return await insertOrUpgradeUser(ctx, {
      email,
      passwordHash,
      name,
      anonymousId: args.anonymousId,
    });
  },
});

export const signIn = mutation({
  args: {
    email: v.string(),
    password: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const email = normalizeEmail(args.email);
    if (!email || !args.password) {
      throw new ConvexError("INVALID_CREDENTIALS");
    }

    const candidates = await findUsersByEmail(ctx, email);
    let sawLegacyHash = false;

    for (const candidate of candidates) {
      if (!candidate.password) continue;

      // Accounts created before the PBKDF2 switch hold bcrypt hashes, which
      // cannot be verified inside the 1s V8 limit. The Node action
      // (api.authNode.signIn) verifies them and upgrades the hash.
      if (isLegacyBcryptHash(candidate.password)) {
        sawLegacyHash = true;
        continue;
      }

      const isValid = await verifyPassword(args.password, candidate.password);
      if (isValid) {
        return candidate._id;
      }
    }

    if (sawLegacyHash) {
      throw new ConvexError("LEGACY_PASSWORD");
    }

    throw new ConvexError("INVALID_CREDENTIALS");
  },
});

// ---------------------------------------------------------------------------
// Internal halves used by the Node actions in convex/authNode.ts
// ---------------------------------------------------------------------------

export const getUserCredentialsByEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const users = await findUsersByEmail(ctx, args.email);
    const user =
      users.find(
        (u) => typeof u.password === "string" && u.password.length > 0
      ) ?? users[0];
    if (!user) return null;

    return {
      _id: user._id,
      password: user.password ?? null,
      isAnonymous: user.isAnonymous ?? false,
    };
  },
});

export const createUserFromSignUp = internalMutation({
  args: {
    email: v.string(),
    passwordHash: v.string(),
    name: v.string(),
    anonymousId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    return await insertOrUpgradeUser(ctx, args);
  },
});

/** Used by the Node sign-in to replace a legacy bcrypt hash after verifying it. */
export const setPasswordHash = internalMutation({
  args: {
    userId: v.id("users"),
    passwordHash: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.userId, { password: args.passwordHash });
  },
});

export const getUserSettings = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) return null;
    return {
      language: user.language || "en",
      notificationsEnabled: user.notificationsEnabled ?? true,
      notificationPreferences: user.notificationPreferences ?? null,
      notificationSound: user.notificationSound ?? "default",
      name: user.name,
      email: user.email,
      isAnonymous: user.isAnonymous ?? false,
      profilePictureUrl: user.profilePictureUrl,
      profilePictureId: user.profilePictureId,
      dayStartMinutes: user.dayStartMinutes,
      dayLengthMinutes: user.dayLengthMinutes,
      showPrayerTimes: user.showPrayerTimes ?? false,
    };
  },
});

export const updateSettings = mutation({
  args: {
    userId: v.id("users"),
    language: v.optional(v.string()),
    notificationsEnabled: v.optional(v.boolean()),
    notificationSound: v.optional(v.string()),
    notificationPreferences: v.optional(
      v.object({
        timers: v.optional(v.boolean()),
        reminders: v.optional(v.boolean()),
        dailyNudges: v.optional(v.boolean()),
        streakRescue: v.optional(v.boolean()),
        prayerQuietMode: v.optional(v.boolean()),
        quietHoursStart: v.optional(v.number()),
        quietHoursEnd: v.optional(v.number()),
      })
    ),
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    dayStartMinutes: v.optional(v.number()),
    dayLengthMinutes: v.optional(v.number()),
    showPrayerTimes: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { userId, ...settings } = args;

    if (settings.email !== undefined) {
      const email = normalizeEmail(settings.email);
      if (!EMAIL_REGEX.test(email)) {
        throw authError("INVALID_EMAIL", "Please enter a valid email address.");
      }
      const existingUsers = await findUsersByEmail(ctx, email);
      if (existingUsers.some((u) => u._id !== userId)) {
        throw authError(
          "EMAIL_TAKEN",
          "An account with this email already exists. Try signing in instead."
        );
      }
      settings.email = email;
    }

    await ctx.db.patch(userId, settings);
  },
});

export const generateUploadUrl = mutation(async (ctx) => {
  return await ctx.storage.generateUploadUrl();
});

// Moves every user-owned document from one account id to another. Called when
// a local guest / anonymous session is upgraded or linked to a real account so
// tasks, spaces, goals and companion data follow the user instead of sitting
// under an orphaned id (which made the cloud look empty while the device still
// had cached data).
export const reassignUserData = mutation({
  args: {
    fromUserId: v.string(),
    toUserId: v.id("users"),
  },
  handler: async (ctx, args) => {
    const fromUserId = args.fromUserId;
    const toUserId = args.toUserId;
    if (!fromUserId || fromUserId === toUserId) return { moved: 0 };

    const target = await ctx.db.get(toUserId);
    if (!target) throw new ConvexError("INVALID_ACCOUNT");

    let moved = 0;
    const patchDocs = async (docs: { _id: any }[]) => {
      for (const doc of docs) {
        await ctx.db.patch(doc._id, { userId: toUserId });
        moved++;
      }
    };

    await patchDocs(
      await ctx.db
        .query("todos")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("projectCategories")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("projectSubCategories")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("projects")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("projectResources")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("projectChecklists")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("taskChecklists")
        .filter((q) => q.eq(q.field("userId"), fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("yearlyGoals")
        .withIndex("by_user_year", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("yearlyAchievements")
        .withIndex("by_user_year", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("monthlyBlueprints")
        .withIndex("by_user_year", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("categoryItems")
        .filter((q) => q.eq(q.field("userId"), fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("topicNodes")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("topicEdges")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("userInsights")
        .withIndex("by_user_period", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("daySessions")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("activityLogs")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("spongyWidgets")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("spongyMemories")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("spongyMessages")
        .withIndex("by_user", (q) => q.eq("userId", fromUserId))
        .collect()
    );
    await patchDocs(
      await ctx.db
        .query("notificationEvents")
        .withIndex("by_user_and_createdAt", (q) => q.eq("userId", fromUserId))
        .collect()
    );

    return { moved };
  },
});

export const updateProfilePicture = mutation({
  args: {
    userId: v.id("users"),
    storageId: v.id("_storage"),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (user?.profilePictureId) {
      await ctx.storage.delete(user.profilePictureId);
    }
    const url = await ctx.storage.getUrl(args.storageId);
    await ctx.db.patch(args.userId, {
      profilePictureId: args.storageId,
      profilePictureUrl: url ?? undefined,
    });
  },
});
