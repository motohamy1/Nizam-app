/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as aiGoals from "../aiGoals.js";
import type * as aiNotes from "../aiNotes.js";
import type * as audio from "../audio.js";
import type * as auth from "../auth.js";
import type * as authNode from "../authNode.js";
import type * as crons from "../crons.js";
import type * as http from "../http.js";
import type * as idempotency from "../idempotency.js";
import type * as insights from "../insights.js";
import type * as notifications from "../notifications.js";
import type * as password from "../password.js";
import type * as projects from "../projects.js";
import type * as spongy from "../spongy.js";
import type * as spongyAI from "../spongyAI.js";
import type * as spongyAgent from "../spongyAgent.js";
import type * as spongyTime from "../spongyTime.js";
import type * as spongyTools_definitions from "../spongyTools/definitions.js";
import type * as spongyTools_executor from "../spongyTools/executor.js";
import type * as timerDomain from "../timerDomain.js";
import type * as todos from "../todos.js";
import type * as topics from "../topics.js";
import type * as yearlyGoals from "../yearlyGoals.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  aiGoals: typeof aiGoals;
  aiNotes: typeof aiNotes;
  audio: typeof audio;
  auth: typeof auth;
  authNode: typeof authNode;
  crons: typeof crons;
  http: typeof http;
  idempotency: typeof idempotency;
  insights: typeof insights;
  notifications: typeof notifications;
  password: typeof password;
  projects: typeof projects;
  spongy: typeof spongy;
  spongyAI: typeof spongyAI;
  spongyAgent: typeof spongyAgent;
  spongyTime: typeof spongyTime;
  "spongyTools/definitions": typeof spongyTools_definitions;
  "spongyTools/executor": typeof spongyTools_executor;
  timerDomain: typeof timerDomain;
  todos: typeof todos;
  topics: typeof topics;
  yearlyGoals: typeof yearlyGoals;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
