/**
 * Encryption at rest for patient data (POPIA): every record is sealed with
 * AES-GCM under a key derived from the doctor's PIN. The key lives only in
 * memory while the app is unlocked; the PIN itself is never stored.
 */

const ITERATIONS = 310_000;
const VERIFIER_TEXT = "dr-makgenes-notes:v1";

export interface Sealed {
  iv: string;
  data: string;
}

export interface LockRecord {
  salt: string;
  verifier: Sealed;
  iterations: number;
}

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function deriveKey(
  pin: string,
  saltB64: string,
  iterations = ITERATIONS,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: fromB64(saltB64), iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function seal(key: CryptoKey, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain);
  return { iv: toB64(iv), data: toB64(data) };
}

export async function open<T>(key: CryptoKey, sealed: Sealed): Promise<T> {
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(sealed.iv) },
    key,
    fromB64(sealed.data),
  );
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}

export function isSealed(v: unknown): v is Sealed {
  return (
    typeof v === "object" &&
    v !== null &&
    "iv" in v &&
    "data" in v &&
    Object.keys(v).length === 2
  );
}

export async function createLock(
  pin: string,
): Promise<{ record: LockRecord; key: CryptoKey }> {
  const salt = toB64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await deriveKey(pin, salt);
  const verifier = await seal(key, VERIFIER_TEXT);
  return { record: { salt, verifier, iterations: ITERATIONS }, key };
}

/** Returns the key when the PIN is right, null when it is wrong. */
export async function unlock(
  pin: string,
  record: LockRecord,
): Promise<CryptoKey | null> {
  const key = await deriveKey(pin, record.salt, record.iterations);
  try {
    return (await open<string>(key, record.verifier)) === VERIFIER_TEXT
      ? key
      : null;
  } catch {
    return null;
  }
}

export { toB64, fromB64 };
