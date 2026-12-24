/**
 * Password hashing that works inside Convex's default V8 runtime.
 *
 * Uses WebCrypto PBKDF2-HMAC-SHA256 (available in both the V8 and Node
 * runtimes) instead of bcryptjs: bcryptjs is pure JavaScript and a cost-10
 * hash/compare exceeds Convex's 1s mutation limit, which surfaced as a generic
 * "Server Error" on every sign in / sign up.
 *
 * Stored format: pbkdf2$sha256$<iterations>$<saltHex>$<hashHex>
 */

const ALGORITHM = "PBKDF2";
const ITERATIONS = 100_000;
const HASH = "SHA-256";
const KEY_BITS = 256;
const SALT_BYTES = 16;
const PREFIX = "pbkdf2$sha256";

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (hex.length % 2 !== 0) throw new Error("Invalid hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(hex.substr(i * 2, 2), 16);
    if (Number.isNaN(byte)) throw new Error("Invalid hex");
    out[i] = byte;
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function derive(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    ALGORITHM,
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: ALGORITHM, salt, iterations, hash: HASH },
    key,
    KEY_BITS
  );
  return toHex(new Uint8Array(bits));
}

/** Hashes a password with a fresh random salt. */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const hash = await derive(password, salt, ITERATIONS);
  return `${PREFIX}$${ITERATIONS}$${toHex(salt)}$${hash}`;
}

/** True for hashes produced by the previous bcryptjs implementation. */
export function isLegacyBcryptHash(stored: string): boolean {
  return stored.startsWith("$2a$") || stored.startsWith("$2b$") || stored.startsWith("$2y$");
}

/** Verifies a password against a hash produced by `hashPassword`. */
export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 5 || `${parts[0]}$${parts[1]}` !== PREFIX) {
    return false;
  }
  const iterations = Number(parts[2]);
  if (!Number.isFinite(iterations) || iterations < 1) return false;

  let salt: Uint8Array<ArrayBuffer>;
  try {
    salt = fromHex(parts[3]);
  } catch {
    return false;
  }

  const hash = await derive(password, salt, iterations);
  return constantTimeEqual(hash, parts[4]);
}

/** Human validation shared by sign up paths. Returns an error code or null. */
export function validateSignUp(email: string, password: string, name: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "INVALID_EMAIL";
  if (password.length < 6) return "WEAK_PASSWORD";
  if (!name) return "INVALID_NAME";
  return null;
}
