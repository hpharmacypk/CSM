"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NotificationSheet } from "@/components/NotificationSheet";

export const PHONE_HINT = "e.g. 0300 1234567";

/**
 * The guest's own phone number. "unavailable" only for a database without the
 * phone number migration: then nothing is asked. Other failures are retried.
 */
export function useMyPhone(supabase: SupabaseClient) {
  const [status, setStatus] = useState<"loading" | "unavailable" | "ready">("loading");
  const [phone, setPhone] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const load = async () => {
      const { data, error } = await supabase.rpc("get_my_phone");
      if (!active) return;
      if (error && error.code !== "PGRST202" && error.code !== "42883") {
        timer = window.setTimeout(() => void load(), 3000);
        return;
      }
      setPhone(typeof data === "string" ? data : null);
      setStatus(error ? "unavailable" : "ready");
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [supabase]);

  /** Saves the number. Returns an error message or null. */
  const save = useCallback(
    async (value: string): Promise<string | null> => {
      const { data, error } = await supabase.rpc("set_my_phone", { p_phone: value });
      if (error) {
        return error.code === "22023"
          ? `Please enter a valid phone number, ${PHONE_HINT}.`
          : "Couldn't save your number. Check your connection and try again.";
      }
      setPhone(typeof data === "string" ? data : null);
      return null;
    },
    [supabase],
  );

  /** The chat stays locked until the number is known and saved. */
  const required = status === "ready" && !phone;
  return { status, phone, save, required, locked: status === "loading" || required };
}

export type MyPhone = ReturnType<typeof useMyPhone>;

/**
 * Asks for the customer's phone number. It cannot be dismissed: the parent
 * keeps the chat locked behind it until a number is saved.
 */
export function GuestPhonePrompt({ phone }: { phone: MyPhone }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !value.trim()) return;
    setBusy(true);
    setError(null);
    // On success the number is set and the parent stops rendering this popup.
    const problem = await phone.save(value);
    if (problem) {
      setError(problem);
      setBusy(false);
    }
  };

  return (
    <NotificationSheet open title="Enter your phone number to start chatting" variant="dialog" testId="phone-prompt">
      <form onSubmit={(e) => void submit(e)} noValidate>
        <label htmlFor="guest-phone" className="mt-1 block text-sm leading-relaxed text-muted">
          H-Pharmacy needs it to reach you about your chat or order. Only our team can see it.
        </label>
        <input
          id="guest-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={value}
          maxLength={40}
          onChange={(e) => setValue(e.target.value)}
          placeholder={PHONE_HINT}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "guest-phone-error" : undefined}
          className="mt-3 h-12 w-full rounded-xl border border-line bg-canvas px-3.5 text-[16px] text-ink outline-none transition placeholder:text-muted/80 hover:border-line-strong focus:border-brand focus:bg-surface focus:ring-3 focus:ring-brand/15"
        />
        {error ? (
          <p id="guest-phone-error" className="mt-2 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy || !value.trim()}
          className="mt-4 min-h-11 w-full rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-dark disabled:opacity-60"
        >
          {busy ? "Saving…" : "Start chat"}
        </button>
      </form>
    </NotificationSheet>
  );
}
