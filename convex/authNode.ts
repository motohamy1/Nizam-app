"use node";

/**
 * Sign up / sign in as Node-runtime ACTIONS (used by the current app build).
 *
 * The V8 mutations in `convex/auth.ts` expose the same two operations and are
 * what older app builds call. Both share the WebCrypto PBKDF2 hash format from
 * `convex/password.ts`.
 *
 * The Node runtime is only needed for the one thing the V8 runtime cannot do
 * inside its 1s limit: verifying a legacy bcrypt hash (bcryptjs is pure
 * JavaScript). When that succeeds the stored hash is upgraded to PBKDF2.
 */

import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import bcrypt from "bcryptjs";
import {
  hashPassword,
  isLegacyBcryptHash,
  validateSignUp,
  verifyPassword,
} from "./password";

export const signUp = action({
  args: {
    email: v.string(),
    password: v.string(),
    name: v.string(),
    anonymousId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Id<"users">> => {
    const email = args.email.trim().toLowerCase();
    const name = args.name.trim();

    const validationError = validateSignUp(email, args.password, name);
    if (validationError) throw new ConvexError(validationError);

    const existing = await ctx.runQuery(
      internal.auth.getUserCredentialsByEmail,
      { email }
    );
    if (existing) throw new ConvexError("USER_EXISTS");

    const passwordHash = await hashPassword(args.password);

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
    const email = args.email.trim().toLowerCase();

    const user = await ctx.runQuery(internal.auth.getUserCredentialsByEmail, {
      email,
    });

    if (!user || !user.password) {
      throw new ConvexError("INVALID_CREDENTIALS");
    }

    if (isLegacyBcryptHash(user.password)) {
      const legacyValid = await bcrypt.compare(args.password, user.password);
      if (!legacyValid) throw new ConvexError("INVALID_CREDENTIALS");

      // Upgrade the stored hash so later logins take the fast PBKDF2 path.
      const passwordHash = await hashPassword(args.password);
      await ctx.runMutation(internal.auth.setPasswordHash, {
        userId: user._id,
        passwordHash,
      });
      return user._id;
    }

    const isValid = await verifyPassword(args.password, user.password);
    if (!isValid) throw new ConvexError("INVALID_CREDENTIALS");

    return user._id;
  },
});
