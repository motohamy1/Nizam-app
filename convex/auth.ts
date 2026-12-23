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

/** Emails are matched case-insensitively and without surrounding spaces. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function findUserByEmail(ctx: QueryCtx | MutationCtx, email: string) {
  return await ctx.db
    .query("users")
    .withIndex("by_email", (q) => q.eq("email", normalizeEmail(email)))
    .unique();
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

  const existingUser = await findUserByEmail(ctx, email);
  if (existingUser) {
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

    const existingUser = await findUserByEmail(ctx, email);
    if (existingUser) throw new ConvexError("USER_EXISTS");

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
    const user = await findUserByEmail(ctx, args.email);
    if (!user || !user.password) {
      throw new ConvexError("INVALID_CREDENTIALS");
    }

    // Accounts created before the PBKDF2 switch hold bcrypt hashes, which
    // cannot be verified inside the 1s V8 limit. The Node action
    // (api.authNode.signIn) verifies them and upgrades the hash.
    if (isLegacyBcryptHash(user.password)) {
      throw new ConvexError("LEGACY_PASSWORD");
    }

    const isValid = await verifyPassword(args.password, user.password);
    if (!isValid) {
      throw new ConvexError("INVALID_CREDENTIALS");
    }

    return user._id;
  },
});

// ---------------------------------------------------------------------------
// Internal halves used by the Node actions in convex/authNode.ts
// ---------------------------------------------------------------------------

export const getUserCredentialsByEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const user = await findUserByEmail(ctx, args.email);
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
    name: v.optional(v.string()),
    email: v.optional(v.string()),
    dayStartMinutes: v.optional(v.number()),
    dayLengthMinutes: v.optional(v.number()),
    showPrayerTimes: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { userId, ...settings } = args;
    await ctx.db.patch(userId, settings);
  },
});

export const generateUploadUrl = mutation(async (ctx) => {
  return await ctx.storage.generateUploadUrl();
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
