const APP_LOCK_STORAGE_KEY = "fydry_app_lock_v1";
const LAST_ACTIVE_STORAGE_KEY = "fydry_last_active_at";

const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const HASH_BITS = 256;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;
const DEFAULT_TIMEOUT_MINUTES = 5;
const MAX_TIMEOUT_MINUTES = 1440;

export interface AppLockConfig {
  version: 1;
  salt: string;
  hash: string;
  timeoutMinutes: number;
  biometricCredentialId?: string;
  failedAttempts: number;
  lockedUntil?: number;
}

export interface VerifyPinResult {
  ok: boolean;
  lockedSeconds?: number;
  attemptsLeft?: number;
}

function hasBrowserCrypto(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.localStorage !== "undefined" &&
    typeof crypto !== "undefined" &&
    typeof crypto.subtle !== "undefined"
  );
}

function sanitizeTimeout(timeoutMinutes: number): number {
  if (!Number.isFinite(timeoutMinutes) || timeoutMinutes < 0) {
    return DEFAULT_TIMEOUT_MINUTES;
  }
  return Math.min(Math.floor(timeoutMinutes), MAX_TIMEOUT_MINUTES);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  const binary = atob(encoded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const normalized = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  return base64ToBytes(normalized);
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function derivePinHash(
  pin: string,
  salt: Uint8Array<ArrayBuffer>
): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: PBKDF2_ITERATIONS,
    },
    baseKey,
    HASH_BITS
  );
  return new Uint8Array(bits);
}

function saveLockConfig(config: AppLockConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(APP_LOCK_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export function getLockConfig(): AppLockConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(APP_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (
      record.version !== 1 ||
      typeof record.salt !== "string" ||
      typeof record.hash !== "string" ||
      !record.salt ||
      !record.hash
    ) {
      return null;
    }
    const timeoutMinutes =
      typeof record.timeoutMinutes === "number"
        ? sanitizeTimeout(record.timeoutMinutes)
        : DEFAULT_TIMEOUT_MINUTES;
    const failedAttempts =
      typeof record.failedAttempts === "number" &&
      Number.isFinite(record.failedAttempts) &&
      record.failedAttempts >= 0
        ? Math.floor(record.failedAttempts)
        : 0;
    const lockedUntil =
      typeof record.lockedUntil === "number" && Number.isFinite(record.lockedUntil)
        ? record.lockedUntil
        : undefined;
    const biometricCredentialId =
      typeof record.biometricCredentialId === "string" && record.biometricCredentialId
        ? record.biometricCredentialId
        : undefined;

    return {
      version: 1,
      salt: record.salt,
      hash: record.hash,
      timeoutMinutes,
      biometricCredentialId,
      failedAttempts,
      lockedUntil,
    };
  } catch {
    return null;
  }
}

export function hasAppLock(): boolean {
  return getLockConfig() !== null;
}

export async function setAppPin(
  pin: string,
  timeoutMinutes: number = DEFAULT_TIMEOUT_MINUTES
): Promise<void> {
  if (!isValidPin(pin)) {
    throw new Error("El PIN debe tener entre 4 y 6 dígitos numéricos.");
  }
  if (!hasBrowserCrypto()) {
    throw new Error("Tu navegador no soporta cifrado local seguro (Web Crypto).");
  }

  const saltBuffer = new ArrayBuffer(SALT_BYTES);
  const salt = new Uint8Array(saltBuffer);
  crypto.getRandomValues(salt);

  const hash = await derivePinHash(pin, salt);

  const config: AppLockConfig = {
    version: 1,
    salt: bytesToBase64(salt),
    hash: bytesToBase64(hash),
    timeoutMinutes: sanitizeTimeout(timeoutMinutes),
    failedAttempts: 0,
  };

  saveLockConfig(config);
  markLastActive();
}

export async function verifyAppPin(pin: string): Promise<VerifyPinResult> {
  const config = getLockConfig();
  if (!config) return { ok: true };

  const now = Date.now();
  if (config.lockedUntil && now < config.lockedUntil) {
    return {
      ok: false,
      lockedSeconds: Math.ceil((config.lockedUntil - now) / 1000),
      attemptsLeft: 0,
    };
  }

  if (!isValidPin(pin)) {
    return {
      ok: false,
      attemptsLeft: Math.max(1, MAX_FAILED_ATTEMPTS - config.failedAttempts),
    };
  }

  if (!hasBrowserCrypto()) {
    return { ok: false };
  }

  try {
    const salt = base64ToBytes(config.salt);
    const expectedHash = base64ToBytes(config.hash);
    const candidateHash = await derivePinHash(pin, salt);

    if (timingSafeEqual(expectedHash, candidateHash)) {
      const updated: AppLockConfig = {
        ...config,
        failedAttempts: 0,
      };
      delete updated.lockedUntil;
      saveLockConfig(updated);
      return { ok: true };
    }
  } catch {
    return { ok: false };
  }

  const nextFailed = config.failedAttempts + 1;
  if (nextFailed >= MAX_FAILED_ATTEMPTS) {
    saveLockConfig({
      ...config,
      failedAttempts: 0,
      lockedUntil: now + LOCKOUT_MS,
    });
    return {
      ok: false,
      lockedSeconds: Math.ceil(LOCKOUT_MS / 1000),
      attemptsLeft: 0,
    };
  }

  saveLockConfig({
    ...config,
    failedAttempts: nextFailed,
    lockedUntil: undefined,
  });
  return {
    ok: false,
    attemptsLeft: MAX_FAILED_ATTEMPTS - nextFailed,
  };
}

export function updateLockTimeout(timeoutMinutes: number): void {
  const config = getLockConfig();
  if (!config) return;
  saveLockConfig({
    ...config,
    timeoutMinutes: sanitizeTimeout(timeoutMinutes),
  });
}

export function disableAppLock(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(APP_LOCK_STORAGE_KEY);
    window.sessionStorage.removeItem(LAST_ACTIVE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function markLastActive(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(LAST_ACTIVE_STORAGE_KEY, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

export function shouldLockNow(): boolean {
  const config = getLockConfig();
  if (!config) return false;
  if (config.timeoutMinutes === 0) return true;

  if (typeof window === "undefined") return false;
  try {
    const raw = window.sessionStorage.getItem(LAST_ACTIVE_STORAGE_KEY);
    if (!raw) return true;
    const lastActive = Number(raw);
    if (!Number.isFinite(lastActive)) return true;
    return Date.now() - lastActive >= config.timeoutMinutes * 60_000;
  } catch {
    return true;
  }
}

export async function isBiometricSupported(): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    typeof PublicKeyCredential === "undefined" ||
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function"
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function enableBiometricUnlock(): Promise<boolean> {
  const config = getLockConfig();
  if (!config || typeof window === "undefined" || !navigator.credentials?.create) {
    return false;
  }
  if (!(await isBiometricSupported())) return false;

  try {
    const challenge = new Uint8Array(new ArrayBuffer(32));
    crypto.getRandomValues(challenge);
    const userId = new Uint8Array(new ArrayBuffer(16));
    crypto.getRandomValues(userId);

    const credential = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: "FyDry",
          id: window.location.hostname,
        },
        user: {
          id: userId,
          name: "fydry-device-lock",
          displayName: "FyDry",
        },
        pubKeyCredParams: [
          { alg: -7, type: "public-key" },
          { alg: -257, type: "public-key" },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
        },
        timeout: 60_000,
        attestation: "none",
      },
    });

    if (!(credential instanceof PublicKeyCredential)) return false;

    const credentialId = bytesToBase64Url(new Uint8Array(credential.rawId));
    saveLockConfig({
      ...config,
      biometricCredentialId: credentialId,
    });
    return true;
  } catch {
    return false;
  }
}

export function disableBiometricUnlock(): void {
  const config = getLockConfig();
  if (!config) return;
  const updated: AppLockConfig = { ...config };
  delete updated.biometricCredentialId;
  saveLockConfig(updated);
}

export async function verifyBiometricUnlock(): Promise<boolean> {
  const config = getLockConfig();
  if (
    !config?.biometricCredentialId ||
    typeof window === "undefined" ||
    !navigator.credentials?.get
  ) {
    return false;
  }

  try {
    const challenge = new Uint8Array(new ArrayBuffer(32));
    crypto.getRandomValues(challenge);

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [
          {
            id: base64UrlToBytes(config.biometricCredentialId),
            type: "public-key",
          },
        ],
        userVerification: "required",
        timeout: 60_000,
      },
    });

    if (!assertion) return false;

    const updated: AppLockConfig = {
      ...config,
      failedAttempts: 0,
    };
    delete updated.lockedUntil;
    saveLockConfig(updated);
    return true;
  } catch {
    return false;
  }
}
