"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LogOut, User, X } from "lucide-react";
import { playUiSound } from "@/lib/sounds";
import {
  getSupabaseBrowserClient,
  loadSupabaseBrowserClient,
} from "@/lib/supabase/browser";
import { CLAY_SPRING } from "./ClayMotion";

export function AuthButton() {
  const [supabase, setSupabase] = useState<SupabaseClient | null>(() =>
    getSupabaseBrowserClient(),
  );
  const [email, setEmail] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [inputEmail, setInputEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void loadSupabaseBrowserClient().then((client) => {
      if (active && client) setSupabase(client);
    });
    const onOpenAuth = () => {
      setMode("signin");
      setStatus("Please sign in to create shorts.");
      setOpen(true);
    };
    window.addEventListener("lexic:open-auth", onOpenAuth);
    return () => {
      active = false;
      window.removeEventListener("lexic:open-auth", onOpenAuth);
    };
  }, []);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, session) => {
      setEmail(session?.user?.email ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  if (!supabase) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    playUiSound("submit");
    setBusy(true);
    setStatus(null);
    try {
      const res =
        mode === "signin"
          ? await supabase.auth.signInWithPassword({ email: inputEmail, password })
          : await supabase.auth.signUp({ email: inputEmail, password });
      if (res.error) throw res.error;
      playUiSound("approve");
      setStatus(
        mode === "signup"
          ? "Check your email to confirm your account."
          : "Signed in!",
      );
      if (mode === "signin") setOpen(false);
    } catch (err) {
      playUiSound("error");
      setStatus(err instanceof Error ? err.message : "Auth failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    if (!supabase) return;
    playUiSound("click");
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  }

  async function handleSignOut() {
    if (!supabase) return;
    playUiSound("discard");
    await supabase.auth.signOut();
    setEmail(null);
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
        className={`inline-flex h-11 items-center gap-2 rounded-[16px] px-3.5 text-xs font-extrabold ${
          email ? "clay-mint" : "clay-white"
        }`}
        aria-label={email ? "Account" : "Sign in"}
      >
        <User className="h-4 w-4" />
        <span className="hidden max-w-[110px] truncate sm:inline">
          {email ? email.split("@")[0] : "Sign In"}
        </span>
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
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={CLAY_SPRING}
              onClick={(e) => e.stopPropagation()}
              className="clay-white w-full max-w-sm space-y-5 rounded-[32px] p-6"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-extrabold text-[#25234a]">
                  {email ? "Your Account" : mode === "signin" ? "Sign in to Lexic" : "Create Account"}
                </h2>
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

              {email ? (
                <div className="space-y-4">
                  <p className="clay-inset rounded-2xl px-4 py-3 text-xs font-bold text-[#25234a]">
                    {email}
                  </p>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="clay-pink inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-xs font-extrabold"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign Out
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3">
                  <input
                    type="email"
                    required
                    value={inputEmail}
                    onChange={(e) => setInputEmail(e.target.value)}
                    placeholder="Email address"
                    className="clay-inset h-11 w-full rounded-full px-4 text-xs font-bold text-[#25234a] focus:outline-none"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password (min 6 chars)"
                    className="clay-inset h-11 w-full rounded-full px-4 text-xs font-bold text-[#25234a] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="clay-coral h-11 w-full rounded-full text-xs font-extrabold disabled:opacity-60"
                  >
                    {busy ? "Please wait…" : mode === "signin" ? "Sign In" : "Sign Up"}
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogle}
                    className="clay-sky h-10 w-full rounded-full text-xs font-extrabold"
                  >
                    Continue with Google
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playUiSound("toggle");
                      setMode(mode === "signin" ? "signup" : "signin");
                      setStatus(null);
                    }}
                    className="w-full pt-1 text-center text-xs font-bold text-[#68668a] hover:text-[#25234a]"
                  >
                    {mode === "signin"
                      ? "Need an account? Sign up"
                      : "Already have an account? Sign in"}
                  </button>
                  {status && (
                    <p className="clay-butter rounded-xl px-3 py-2 text-[11px] font-extrabold">
                      {status}
                    </p>
                  )}
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
