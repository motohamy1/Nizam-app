import { mutation, query, type MutationCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import * as bcrypt from "bcryptjs";

// User-facing errors are thrown as ConvexError so the client receives a clean
// `{ code, message }` payload instead of a raw server stack trace.
type AuthErrorCode =
  | "MISSING_FIELDS"
  | "INVALID_EMAIL"
  | "WEAK_PASSWORD"
  | "EMAIL_TAKEN"
  | "INVALID_CREDENTIALS";

const authError = (code: AuthErrorCode, message: string) =>
  new ConvexError({ code, message });

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

// Emails are stored normalized, but older accounts may have been saved with
// mixed case/whitespace. Fall back to a case-insensitive scan when the index
// misses so those users can still sign in.
async function findUsersByEmail(ctx: MutationCtx, rawEmail: string) {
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

export const signUp = mutation({
  args: {
    email: v.string(),
    password: v.string(),
    name: v.string(),
    anonymousId: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email);
    const name = args.name.trim();

    if (!email || !args.password || !name) {
      throw authError("MISSING_FIELDS", "Please fill in all required fields.");
    }
    if (!EMAIL_REGEX.test(email)) {
      throw authError("INVALID_EMAIL", "Please enter a valid email address.");
    }
    if (args.password.length < 6) {
      throw authError("WEAK_PASSWORD", "Password must be at least 6 characters.");
    }

    const existingUsers = await findUsersByEmail(ctx, email);
    if (existingUsers.length > 0) {
      throw authError(
        "EMAIL_TAKEN",
        "An account with this email already exists. Try signing in instead."
      );
    }

    const hashedPassword = bcrypt.hashSync(args.password, 10);

    if (args.anonymousId) {
      // Upgrade existing anonymous user
      const user = await ctx.db.get(args.anonymousId);
      if (user && user.isAnonymous) {
        await ctx.db.patch(args.anonymousId, {
          email,
          password: hashedPassword,
          name,
          isAnonymous: false,
        });
        return args.anonymousId;
      }
    }

    // Create new full user
    const userId = await ctx.db.insert("users", {
      email,
      password: hashedPassword,
      name,
      language: "en",
      notificationsEnabled: true,
      isAnonymous: false,
    });

    return userId;
  },
});

export const signIn = mutation({
  args: {
    email: v.string(),
    password: v.string(),
  },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email);
    if (!email || !args.password) {
      throw authError("MISSING_FIELDS", "Please enter your email and password.");
    }

    const candidates = await findUsersByEmail(ctx, email);
    let matchedUserId: (typeof candidates)[number]["_id"] | null = null;

    for (const candidate of candidates) {
      if (!candidate.password) continue;
      let isValid = false;
      try {
        isValid = bcrypt.compareSync(args.password, candidate.password);
      } catch {
        isValid = false;
      }
      if (isValid) {
        matchedUserId = candidate._id;
        break;
      }
    }

    if (!matchedUserId) {
      throw authError("INVALID_CREDENTIALS", "Incorrect email or password.");
    }

    return matchedUserId;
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
    notificationSound: v.optional(v.string()),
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
