"use node";

/**
 * Password hashing for sign in / sign up.
 *
 * These MUST run in the Node runtime ("use node"): bcryptjs is pure JavaScript
 * and inside Convex's default V8 runtime a cost-10 hash/compare exceeds the 1s
 * mutation limit, which the app saw as "Server Error" on every attempt. In the
 * Node runtime with native crypto the same work takes ~80ms.
 *
 * DB access stays in `convex/auth.ts` (internal functions); these actions only
 * hash and verify.
 */

import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import bcrypt from "bcryptjs";

const BCRYPT_ROUNDS = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const signUp = action({
  args: {
    email: v.string(),
    password: v.string(),
    name: v.string(),
    anonymousId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const email = normalizeEmail(args.email);
    const name = args.name.trim();

    if (!EMAIL_RE.test(email)) {
      throw new ConvexError("INVALID_EMAIL");
    }
    if (args.password.length < 6) {
      throw new ConvexError("WEAK_PASSWORD");
    }
    if (!name) {
      throw new ConvexError("INVALID_NAME");
    }

    const existing = await ctx.runQuery(
      internal.auth.getUserCredentialsByEmail,
      { email }
    );
    if (existing) {
      throw new ConvexError("USER_EXISTS");
    }

    const passwordHash = await bcrypt.hash(args.password, BCRYPT_ROUNDS);

    return await ctx.runMutation(internal.auth.createUserFromSignUp, {
      email,
      passwordHash,
      name,
      anonymousId: args.anonymousId,
    });
  },
});

export const signIn = action({
  args: {
    email: v.string(),
    password: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const email = normalizeEmail(args.email);

    const user = await ctx.runQuery(internal.auth.getUserCredentialsByEmail, {
      email,
    });

    if (!user || !user.password) {
      throw new ConvexError("INVALID_CREDENTIALS");
    }

    const isValid = await bcrypt.compare(args.password, user.password);

    if (!isValid) {
      throw new ConvexError("INVALID_CREDENTIALS");
    }

    return user._id;
  },
});
