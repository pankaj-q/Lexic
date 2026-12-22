"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { KeyRound, Trash2, X } from "lucide-react";
import {
  BYOK_STORAGE_KEY,
  readStoredByok,
  type ByokSettings,
} from "@/lib/byokClient";
import { playUiSound } from "@/lib/sounds";
import { CLAY_SPRING } from "./ClayMotion";

const EMPTY: ByokSettings = {
  llmProvider: "default",
  llmKey: "",
  llmModel: "",
  llmBaseUrl: "",
  groqAsrKey: "",
  rememberLocal: false,
};

export function ByokButton() {
  const [open, setOpen] = useState(false);
  const [cfg, setCfg] = useState<ByokSettings>(EMPTY);
  const [hasKey, setHasKey] = useState(false);

  useEffect(() => {
    const saved = readStoredByok();
    if (saved) {
      setCfg(saved);
      setHasKey(Boolean(saved.llmKey || saved.groqAsrKey));
    }
    const onOpenByok = () => setOpen(true);
    window.addEventListener("lexic:open-byok", onOpenByok);
    return () => window.removeEventListener("lexic:open-byok", onOpenByok);
  }, []);

  function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
      window.localStorage.removeItem(BYOK_STORAGE_KEY);
      const target = cfg.rememberLocal ? window.localStorage : window.sessionStorage;
      target.setItem(BYOK_STORAGE_KEY, JSON.stringify(cfg));
      setHasKey(Boolean(cfg.llmKey.trim() || cfg.groqAsrKey.trim()));
      playUiSound("approve");
      setOpen(false);
    } catch {
      playUiSound("error");
    }
  }

  function clear() {
    window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
    window.localStorage.removeItem(BYOK_STORAGE_KEY);
    setCfg(EMPTY);
    setHasKey(false);
    playUiSound("discard");
    setOpen(false);
  }

  return (
    <>
      <motion.button
        type="button"
        whileHover={{ y: -1.5 }}
        whileTap={{ scale: 0.94 }}
        onClick={() => {
          playUiSound("click");
          setOpen(true);
        }}
        className={`inline-flex h-11 items-center gap-1.5 rounded-[16px] px-3 text-xs font-extrabold ${
          hasKey ? "clay-butter" : "clay-white"
        }`}
        title="Bring your own API key (stays in your browser only)"
        aria-label="API Keys (BYOK)"
      >
        <KeyRound className="h-4 w-4" />
        <span className="hidden md:inline">{hasKey ? "BYOK On" : "Keys"}</span>
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#25234a]/25 p-4 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={CLAY_SPRING}
              onClick={(e) => e.stopPropagation()}
              onSubmit={save}
              className="clay-white w-full max-w-md space-y-4 rounded-[32px] p-6"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-extrabold text-[#25234a]">
                    Bring Your Own Key
                  </h2>
                  <p className="text-[11px] font-semibold text-[#68668a]">
                    Stored only in your browser · bypasses daily limits
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playUiSound("click");
                    setOpen(false);
                  }}
                  className="clay-white flex h-9 w-9 items-center justify-center rounded-[12px]"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-extrabold text-[#25234a]">
                    AI Provider
                  </span>
                  <select
                    value={cfg.llmProvider}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        llmProvider: e.target.value as ByokSettings["llmProvider"],
                      })
                    }
                    className="clay-inset h-10 w-full rounded-full px-4 text-xs font-bold text-[#25234a] focus:outline-none"
                  >
                    <option value="default">Use Lexic default (free limit)</option>
                    <option value="gemini">Google Gemini (free key)</option>
                    <option value="groq">Groq Llama (free key)</option>
                    <option value="openai-compat">OpenRouter / Grok / OpenAI-compat</option>
                  </select>
                </label>

                {cfg.llmProvider !== "default" && (
                  <>
                    <input
                      type="password"
                      value={cfg.llmKey}
                      onChange={(e) => setCfg({ ...cfg, llmKey: e.target.value })}
                      placeholder="Your LLM API key"
                      className="clay-inset h-10 w-full rounded-full px-4 text-xs font-bold text-[#25234a] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={cfg.llmModel}
                      onChange={(e) => setCfg({ ...cfg, llmModel: e.target.value })}
                      placeholder="Model (optional, e.g. gemini-2.5-flash)"
                      className="clay-inset h-10 w-full rounded-full px-4 text-xs font-bold text-[#25234a] focus:outline-none"
                    />
                    {cfg.llmProvider === "openai-compat" && (
                      <input
                        type="url"
                        value={cfg.llmBaseUrl}
                        onChange={(e) => setCfg({ ...cfg, llmBaseUrl: e.target.value })}
                        placeholder="Base URL (e.g. https://openrouter.ai/api/v1)"
                        className="clay-inset h-10 w-full rounded-full px-4 text-xs font-bold text-[#25234a] focus:outline-none"
                      />
                    )}
                  </>
                )}

                <label className="block space-y-1">
                  <span className="text-[11px] font-extrabold text-[#25234a]">
                    Groq Whisper Key (optional, for speech-to-text)
                  </span>
                  <input
                    type="password"
                    value={cfg.groqAsrKey}
                    onChange={(e) => setCfg({ ...cfg, groqAsrKey: e.target.value })}
                    placeholder="gsk_..."
                    className="clay-inset h-10 w-full rounded-full px-4 text-xs font-bold text-[#25234a] focus:outline-none"
                  />
                </label>

                <label className="flex items-center gap-2 pt-1 text-xs font-semibold text-[#68668a]">
                  <input
                    type="checkbox"
                    checked={cfg.rememberLocal}
                    onChange={(e) =>
                      setCfg({ ...cfg, rememberLocal: e.target.checked })
                    }
                  />
                  Remember on this device (localStorage)
                </label>
              </div>

              <div className="flex items-center gap-2 pt-1">
                {hasKey && (
                  <button
                    type="button"
                    onClick={clear}
                    className="clay-pink inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-extrabold"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                )}
                <button
                  type="submit"
                  className="clay-coral h-10 flex-1 rounded-full text-xs font-extrabold"
                >
                  Save Keys
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
