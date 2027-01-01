import { describe, it, expect, vi, beforeEach } from "vitest";
import { xorEncode, AUTH_CIPHER, SETTINGS_CIPHER } from "@/lib/crypto";

// Newer Node versions shadow jsdom's localStorage with an unusable one
const disk = vi.hoisted(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  });
  return data;
});

const os = new Map<string, string>();
let osFails = false;
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, a: { key: string; value?: string }) => {
    if (osFails) throw new Error("denied");
    if (cmd === "keyring_set") return void os.set(a.key, a.value!);
    if (cmd === "keyring_get") return os.get(a.key) ?? null;
    if (cmd === "keyring_delete") return void os.delete(a.key);
    throw new Error(`unknown command ${cmd}`);
  },
}));

import { loadToken, saveToken, clearToken } from "@/lib/secureStore";
import { useSettingsStore } from "@/store/settings.store";
import { useToastStore } from "@/store/toast.store";

beforeEach(() => {
  os.clear();
  osFails = false;
  localStorage.clear();
  useToastStore.setState({ toasts: [] });
  useSettingsStore.setState({ _openai: "", _anthropic: "", _gemini: "", _ek1: undefined, _ek2: undefined, _ek3: undefined });
});

describe("sign-in tokens", () => {
  it("moves an old localStorage token to the OS store", async () => {
    localStorage.setItem("qo_rt", xorEncode("old-token", AUTH_CIPHER));
    expect(await loadToken("google_refresh_token")).toBe("old-token");
    expect(os.get("google_refresh_token")).toBe("old-token");
    expect(localStorage.getItem("qo_rt")).toBeNull();
    expect(await loadToken("google_refresh_token")).toBe("old-token");
  });

  it("keeps the old copy when the OS store refuses", async () => {
    osFails = true;
    localStorage.setItem("qo_fb_rt", xorEncode("old-token", AUTH_CIPHER));
    expect(await loadToken("firebase_refresh_token")).toBe("old-token");
    expect(localStorage.getItem("qo_fb_rt")).not.toBeNull();
  });

  it("removes both copies on sign-out and never writes localStorage", async () => {
    await saveToken("google_refresh_token", "new");
    expect(localStorage.getItem("qo_rt")).toBeNull();
    localStorage.setItem("qo_rt", "x");
    await clearToken("google_refresh_token");
    expect(os.size).toBe(0);
    expect(localStorage.getItem("qo_rt")).toBeNull();
  });
});

describe("API keys", () => {
  it("survive a restart", async () => {
    await useSettingsStore.getState().setOpenAIKey("sk-1");
    useSettingsStore.setState({ _openai: "" }); // memory is empty after a restart
    await useSettingsStore.getState().loadKeys();
    expect(useSettingsStore.getState().getOpenAIKey()).toBe("sk-1");
    expect(JSON.stringify([...disk])).not.toContain("sk-1");
  });

  it("are moved from the old format, or kept for a retry if that fails", async () => {
    const old = xorEncode("old-key", SETTINGS_CIPHER);
    osFails = true;
    useSettingsStore.setState({ _ek2: old });
    await useSettingsStore.getState().loadKeys();
    expect(useSettingsStore.getState().getAnthropicKey()).toBe("old-key");
    expect(useSettingsStore.getState()._ek2).toBe(old);
    expect(localStorage.getItem("qo-settings")).toContain(old);

    osFails = false;
    await useSettingsStore.getState().loadKeys();
    expect(os.get("anthropic")).toBe("old-key");
    expect(useSettingsStore.getState()._ek2).toBeUndefined();
  });

  it("tell the user when saving fails", async () => {
    osFails = true;
    await useSettingsStore.getState().setGeminiKey("g");
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});
