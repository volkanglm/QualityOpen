import { create } from "zustand";
import { persist } from "zustand/middleware";
import { setSecret, getSecret, deleteSecret } from "@/lib/secureStore";
import { t } from "@/lib/i18n";
import { useAppStore } from "@/store/app.store";
import { useToastStore } from "@/store/toast.store";
// xorDecode is kept only for one-time migration of old localStorage keys
import { xorDecode, SETTINGS_CIPHER } from "@/lib/crypto";
import type { ActiveProviderConfig } from "@/lib/ai/provider";

export type AiProvider = "openai" | "anthropic" | "gemini" | null;
export type DefaultProvider = "auto" | "openai" | "anthropic" | "gemini" | "ollama";

const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
const DEFAULT_OLLAMA_MODEL = "llama3.1:8b";

/** Semantic-search embedding source. (Anthropic has no embeddings API.) */
export type EmbedProvider = "ollama" | "openai" | "gemini";
const DEFAULT_EMBED_PROVIDER: EmbedProvider = "ollama";
const DEFAULT_EMBED_MODEL = "nomic-embed-text";
const DEFAULT_CHUNK_SIZE = 1200;

type KeyProvider = "openai" | "anthropic" | "gemini";

/** Store (or, when empty, remove) a key; tell the user if the OS refuses. */
async function persistKey(provider: KeyProvider, value: string): Promise<void> {
  try {
    if (value) await setSecret(provider, value);
    else await deleteSecret(provider);
  } catch (e) {
    console.error(`[Settings] Keychain update failed for ${provider}:`, e);
    const message = value ? "settings.keySaveError" : "settings.keyDeleteError";
    useToastStore.getState().push(t(message, useAppStore.getState().language), "error", 6000);
  }
}

// ─── Store ────────────────────────────────────────────────────────────────────

interface SettingsStore {
  /** Preferred provider when multiple keys are configured */
  defaultProvider: DefaultProvider;

  /** Local LLM (Ollama) connection — non-sensitive, persisted */
  ollamaBaseUrl: string;
  ollamaModel: string;

  /** Semantic search (embeddings) config — non-sensitive, persisted */
  embedProvider: EmbedProvider;
  embedModel: string;
  embedChunkSize: number;
  /** When true, raw document text is chunked + indexed (cross-file content
   *  search). Off by default — keeps the index small / fast. */
  embedIndexDocuments: boolean;

  /** In-memory only — loaded from OS keychain at startup, never persisted to localStorage */
  _openai: string;
  _anthropic: string;
  _gemini: string;

  /** True after loadKeys() has completed */
  keysLoaded: boolean;

  /** Optional migration fields — populated from old localStorage on first load, then cleared */
  _ek1?: string;
  _ek2?: string;
  _ek3?: string;

  loadKeys: () => Promise<void>;

  getOpenAIKey: () => string;
  getAnthropicKey: () => string;
  getGeminiKey: () => string;
  /** Returns the active key based on defaultProvider setting */
  getActiveKey: () => string | null;
  getProvider: () => AiProvider;
  /** Single source of truth for which provider (cloud or local) all AI features use */
  getActiveProvider: () => ActiveProviderConfig;

  setOpenAIKey: (k: string) => Promise<void>;
  setAnthropicKey: (k: string) => Promise<void>;
  setGeminiKey: (k: string) => Promise<void>;
  setDefaultProvider: (p: DefaultProvider) => void;
  setOllamaBaseUrl: (url: string) => void;
  setOllamaModel: (model: string) => void;
  setEmbedProvider: (p: EmbedProvider) => void;
  setEmbedModel: (m: string) => void;
  setEmbedChunkSize: (n: number) => void;
  setEmbedIndexDocuments: (b: boolean) => void;
  clearKeys: () => Promise<void>;
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set, get) => ({
      defaultProvider: "auto",
      ollamaBaseUrl: DEFAULT_OLLAMA_URL,
      ollamaModel: DEFAULT_OLLAMA_MODEL,
      embedProvider: DEFAULT_EMBED_PROVIDER,
      embedModel: DEFAULT_EMBED_MODEL,
      embedChunkSize: DEFAULT_CHUNK_SIZE,
      embedIndexDocuments: false,
      _openai: "",
      _anthropic: "",
      _gemini: "",
      keysLoaded: false,

      loadKeys: async () => {
        // ── Migration: move old XOR-obfuscated keys from localStorage to OS keychain ──
        const legacy = { openai: "_ek1", anthropic: "_ek2", gemini: "_ek3" } as const;
        const loaded: Partial<Record<"_openai" | "_anthropic" | "_gemini", string>> = {};

        for (const provider of ["openai", "anthropic", "gemini"] as const) {
          const old = get()[legacy[provider]];
          try {
            const raw = old ? xorDecode(old, SETTINGS_CIPHER) : "";
            if (raw) {
              loaded[`_${provider}`] = raw;
              await setSecret(provider, raw);
            }
            // Dropped only after a successful move, so a failure is retried next launch
            if (old) set({ [legacy[provider]]: undefined });

            // ── Load from OS keychain into memory ──
            const key = await getSecret(provider);
            if (key) loaded[`_${provider}`] = key;
          } catch (e) {
            console.error(`[Settings] Keychain access failed for ${provider}:`, e);
          }
        }

        set({ ...loaded, keysLoaded: true });
      },

      getOpenAIKey: () => get()._openai,
      getAnthropicKey: () => get()._anthropic,
      getGeminiKey: () => get()._gemini,

      getActiveKey: () => {
        const { defaultProvider, _openai, _anthropic, _gemini } = get();
        if (defaultProvider === "anthropic" && _anthropic) return _anthropic;
        if (defaultProvider === "openai" && _openai) return _openai;
        if (defaultProvider === "gemini" && _gemini) return _gemini;
        return _anthropic || _gemini || _openai || null;
      },

      getProvider: (): AiProvider => {
        const { defaultProvider, _openai, _anthropic, _gemini } = get();
        if (defaultProvider === "anthropic" && _anthropic) return "anthropic";
        if (defaultProvider === "openai" && _openai) return "openai";
        if (defaultProvider === "gemini" && _gemini) return "gemini";
        if (_anthropic) return "anthropic";
        if (_gemini) return "gemini";
        if (_openai) return "openai";
        return null;
      },

      getActiveProvider: (): ActiveProviderConfig => {
        const { defaultProvider, _openai, _anthropic, _gemini, ollamaBaseUrl, ollamaModel } = get();

        // Explicit local selection — no API key required.
        if (defaultProvider === "ollama") {
          return { type: "ollama", ollamaBaseUrl, ollamaModel };
        }

        // Explicit cloud selection (only honored when that key exists).
        if (defaultProvider === "anthropic" && _anthropic) return { type: "anthropic", apiKey: _anthropic };
        if (defaultProvider === "openai" && _openai) return { type: "openai", apiKey: _openai };
        if (defaultProvider === "gemini" && _gemini) return { type: "gemini", apiKey: _gemini };

        // "auto" / fallback — first configured cloud key, then local as last resort
        // so the app still works with zero BYOK keys.
        if (_anthropic) return { type: "anthropic", apiKey: _anthropic };
        if (_gemini) return { type: "gemini", apiKey: _gemini };
        if (_openai) return { type: "openai", apiKey: _openai };
        return { type: "ollama", ollamaBaseUrl, ollamaModel };
      },

      setOpenAIKey: async (k) => {
        set({ _openai: k, _ek1: undefined }); // Optimistic: UI updates immediately
        await persistKey("openai", k);
      },

      setAnthropicKey: async (k) => {
        set({ _anthropic: k, _ek2: undefined }); // Optimistic: UI updates immediately
        await persistKey("anthropic", k);
      },

      setGeminiKey: async (k) => {
        set({ _gemini: k, _ek3: undefined }); // Optimistic: UI updates immediately
        await persistKey("gemini", k);
      },

      setDefaultProvider: (p) => set({ defaultProvider: p }),
      setOllamaBaseUrl: (url) => set({ ollamaBaseUrl: url }),
      setOllamaModel: (model) => set({ ollamaModel: model }),
      setEmbedProvider: (p) => set({ embedProvider: p }),
      setEmbedModel: (m) => set({ embedModel: m }),
      setEmbedChunkSize: (n) => set({ embedChunkSize: n }),
      setEmbedIndexDocuments: (b) => set({ embedIndexDocuments: b }),

      clearKeys: async () => {
        set({ _openai: "", _anthropic: "", _gemini: "", _ek1: undefined, _ek2: undefined, _ek3: undefined });
        await Promise.all([persistKey("openai", ""), persistKey("anthropic", ""), persistKey("gemini", "")]);
      },
    }),
    {
      name: "qo-settings",
      // Only persist non-sensitive preferences — keys live in OS keychain
      partialize: (state) => ({
        defaultProvider: state.defaultProvider,
        ollamaBaseUrl: state.ollamaBaseUrl,
        ollamaModel: state.ollamaModel,
        embedProvider: state.embedProvider,
        embedModel: state.embedModel,
        embedChunkSize: state.embedChunkSize,
        embedIndexDocuments: state.embedIndexDocuments,
        // Old obfuscated keys stay until loadKeys() has moved them to the keychain
        _ek1: state._ek1,
        _ek2: state._ek2,
        _ek3: state._ek3,
      }),
    }
  )
);
