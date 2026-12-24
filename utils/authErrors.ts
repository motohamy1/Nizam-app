type AuthMessageKey =
  | "fillAll"
  | "invalidEmail"
  | "passwordLength"
  | "emailTaken"
  | "invalidCredentials"
  | "offlineAuth"
  | "authFailed";

const CODE_TO_KEY: Record<string, AuthMessageKey> = {
  MISSING_FIELDS: "fillAll",
  INVALID_EMAIL: "invalidEmail",
  WEAK_PASSWORD: "passwordLength",
  EMAIL_TAKEN: "emailTaken",
  INVALID_CREDENTIALS: "invalidCredentials",
};

// Older deployments threw plain Error(...) strings; keep mapping them so the UI
// stays readable even if a request hits an older backend version.
const LEGACY_MESSAGE_TO_KEY: Record<string, AuthMessageKey> = {
  "invalid email or password": "invalidCredentials",
  "incorrect email or password": "invalidCredentials",
  "user with this email already exists": "emailTaken",
  "an account with this email already exists. try signing in instead.": "emailTaken",
  "please enter a valid email address.": "invalidEmail",
  "password must be at least 6 characters.": "passwordLength",
  "please fill in all required fields.": "fillAll",
};

const NETWORK_ERROR_PATTERN =
  /failed to fetch|network request failed|network error|websocket|not connected|connection (lost|closed|error)|timed? ?out|offline|socket/i;

const UNREADABLE_PATTERN =
  /argumentvalidation|validator|request id|server error|stack trace|at handler|\.(?:ts|js):\d+/i;

/** Pull the human-readable line out of Convex's wrapped server error message. */
function unwrapConvexMessage(message: string): string {
  const lines = message
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  // Convex format:
  //   [CONVEX M(auth:signIn)] [Request ID: ...] Server Error
  //   Uncaught Error: Invalid email or password
  //       at handler (../convex/auth.ts:110:11)
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^called by client$/i.test(line)) continue;
    if (/^at\s/.test(line) || line.startsWith("...")) break;
    const labelled = line.match(/^(?:Uncaught\s+)?(?:Convex)?Error:\s*(.+)$/i);
    if (labelled) return labelled[1].trim();
    if (!line.startsWith("[")) return line;
  }

  return (lines[0] || "")
    .replace(/^\[CONVEX [^\]]+\]\s*/i, "")
    .replace(/^\[Request ID:[^\]]*\]\s*/i, "")
    .replace(/^Server Error$/i, "")
    .trim();
}

/**
 * Convert any auth mutation failure (ConvexError payload, legacy Error message
 * or network failure) into a short, localized, user-facing message.
 */
export function resolveAuthErrorMessage(
  error: any,
  t: Record<string, string>
): string {
  const fallback = t.authFailed || "Authentication failed. Please try again.";
  const rawMessage = typeof error?.message === "string" ? error.message : "";
  const data = error?.data;

  // Preferred path: server threw ConvexError({ code, message })
  if (data && typeof data === "object") {
    const code = typeof data.code === "string" ? data.code : undefined;
    if (code && CODE_TO_KEY[code]) {
      return t[CODE_TO_KEY[code]] || (typeof data.message === "string" && data.message) || fallback;
    }
    if (typeof data.message === "string" && data.message.trim()) {
      const mapped = LEGACY_MESSAGE_TO_KEY[data.message.trim().toLowerCase()];
      if (mapped) return t[mapped] || data.message;
      return data.message;
    }
  }

  // ConvexError thrown with a plain string payload
  if (typeof data === "string" && data.trim()) {
    const mapped = LEGACY_MESSAGE_TO_KEY[data.trim().toLowerCase()];
    if (mapped) return t[mapped] || data;
    if (!UNREADABLE_PATTERN.test(data)) return data;
  }

  if (rawMessage && NETWORK_ERROR_PATTERN.test(rawMessage)) {
    return t.offlineAuth || fallback;
  }

  const unwrapped = rawMessage ? unwrapConvexMessage(rawMessage) : "";
  if (unwrapped) {
    const mapped = LEGACY_MESSAGE_TO_KEY[unwrapped.toLowerCase().replace(/\.\s*$/, "")];
    if (mapped) return t[mapped] || fallback;
  }

  if (unwrapped && unwrapped.length <= 180 && !UNREADABLE_PATTERN.test(unwrapped)) {
    return unwrapped;
  }

  return fallback;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
