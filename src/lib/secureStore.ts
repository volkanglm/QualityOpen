import { invoke } from "@tauri-apps/api/core";
import { xorDecode, AUTH_CIPHER } from "@/lib/crypto";

/**
 * Secrets live in the OS credential store (macOS Keychain / Windows Credential
 * Manager). The allowed names are mirrored in src-tauri/src/secrets.rs.
 */
export type SecretKey =
  | "openai"
  | "anthropic"
  | "gemini"
  | "google_refresh_token"
  | "firebase_refresh_token";

const SERVICE = "qualityopen";

export function setSecret(key: SecretKey, value: string): Promise<void> {
  return invoke("keyring_set", { service: SERVICE, key, value });
}

export function getSecret(key: SecretKey): Promise<string | null> {
  return invoke<string | null>("keyring_get", { service: SERVICE, key });
}

export function deleteSecret(key: SecretKey): Promise<void> {
  return invoke("keyring_delete", { service: SERVICE, key });
}

// ─── Sign-in tokens ───────────────────────────────────────────────────────────

type TokenKey = "google_refresh_token" | "firebase_refresh_token";

/** Where versions up to 1.5.2 kept the tokens, XOR-obfuscated in localStorage. */
const LEGACY_TOKEN_KEYS: Record<TokenKey, string> = {
  google_refresh_token: "qo_rt",
  firebase_refresh_token: "qo_fb_rt",
};

export async function saveToken(key: TokenKey, value: string): Promise<void> {
  if (!value) return;
  await setSecret(key, value);
  localStorage.removeItem(LEGACY_TOKEN_KEYS[key]);
}

/** Reads a token, moving an old localStorage copy to the OS store on the way. */
export async function loadToken(key: TokenKey): Promise<string | null> {
  const legacy = localStorage.getItem(LEGACY_TOKEN_KEYS[key]);
  if (legacy) {
    const value = xorDecode(legacy, AUTH_CIPHER);
    if (!value) {
      localStorage.removeItem(LEGACY_TOKEN_KEYS[key]);
    } else {
      try {
        await saveToken(key, value);
      } catch (e) {
        // Keep the old copy so the session survives; retried on the next read.
        console.error(`[SecureStore] Could not move ${key} to the OS store:`, e);
      }
      return value;
    }
  }
  return getSecret(key);
}

export async function clearToken(key: TokenKey): Promise<void> {
  localStorage.removeItem(LEGACY_TOKEN_KEYS[key]);
  await deleteSecret(key);
}
