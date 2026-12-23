import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";

/**
 * NOTE: `signUp` and `signIn` live in `convex/authNode.ts` ("use node" actions).
 *
 * bcryptjs is pure JavaScript and hashing/verifying a cost-10 password inside
 * Convex's default V8 runtime took longer than the 1s mutation limit, so every
 * sign in / sign up failed with a generic "Server Error". The Node runtime has
 * native crypto, where the same work takes ~80ms. The functions below are the
 * DB-only half of that flow, called from the Node actions.
 */

/** Emails are matched case-insensitively and without surrounding spaces. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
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

/** Internal: lookup used by the Node `signIn` action (needs the hash). */
export const getUserCredentialsByEmail = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", normalizeEmail(args.email)))
      .unique();

    if (!user) return null;

    return {
      _id: user._id,
      password: user.password ?? null,
      isAnonymous: user.isAnonymous ?? false,
    };
  },
});

/** Internal: creates (or upgrades an anonymous user into) a full account. */
export const createUserFromSignUp = internalMutation({
  args: {
    email: v.string(),
    passwordHash: v.string(),
    name: v.string(),
    // Kept as a plain string: guests may hold a local "guest_..." id.
    anonymousId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const email = normalizeEmail(args.email);

    const existingUser = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();

    if (existingUser) {
      throw new ConvexError("USER_EXISTS");
    }

    if (args.anonymousId) {
      // Upgrade existing anonymous user. Ignore stale / malformed ids so the
      // sign up still succeeds instead of failing on validation.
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

    // Create new full user
    return await ctx.db.insert("users", {
      email,
      password: args.passwordHash,
      name: args.name,
      language: "en",
      notificationsEnabled: true,
      isAnonymous: false,
    });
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
