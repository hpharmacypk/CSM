"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { customerLabel } from "@/components/Avatar";
import { useAdminClient } from "../admin-client-context";

/** Row returned by public.admin_list_customer_phones (admin-only). */
type PhoneRow = {
  customer_id: string;
  conversation_id: string | null;
  public_ref: string;
  display_name: string | null;
  phone: string;
  updated_at: string;
  total: number;
};

const PAGE = 50;

/** Admin-only: every phone number customers gave in the Inbox, newest first. */
export function PhoneList() {
  const supabase = useAdminClient();
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<PhoneRow[]>([]);
  const [limit, setLimit] = useState(PAGE);
  const [state, setState] = useState<"loading" | "ready" | "error" | "missing">("loading");
  const [copied, setCopied] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    const found: PhoneRow[] = [];
    for (let offset = 0; offset < limit; offset += PAGE) {
      const { data, error } = await supabase.rpc("admin_list_customer_phones", {
        p_search: search,
        p_limit: PAGE,
        p_offset: offset,
      });
      if (id !== request.current) return; // a newer search replaced this one
      if (error) {
        setState(error.code === "PGRST202" || error.code === "42883" ? "missing" : "error");
        return;
      }
      const page = (data as PhoneRow[] | null) ?? [];
      found.push(...page);
      if (page.length < PAGE) break;
    }
    // A number saved between two page requests can shift a row into both.
    setRows([...new Map(found.map((r) => [r.customer_id, r])).values()]);
    setState("ready");
  }, [supabase, search, limit]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 200);
    // New numbers appear without reloading the page.
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  const copy = async (row: PhoneRow) => {
    try {
      await navigator.clipboard.writeText(row.phone);
      setCopied(row.customer_id);
    } catch {
      setCopied(null);
    }
  };

  const total = rows[0]?.total ?? 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-2 py-2.5 sm:px-5 sm:py-3">
        <Link href="/admin" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-brand transition hover:bg-brand-soft md:hidden" aria-label="Back to conversations">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <div className="min-w-0 px-1">
          <h1 className="text-[15px] font-semibold tracking-tight text-ink">Phone numbers</h1>
          <p className="text-xs text-muted">Numbers customers gave in the Inbox. Only visible to admins.</p>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto max-w-2xl">
          <label htmlFor="phone-search" className="sr-only">
            Search phone numbers
          </label>
          <input
            id="phone-search"
            type="search"
            value={search}
            maxLength={60}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(PAGE);
            }}
            placeholder="Search by number, name or HP- reference"
            className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[16px] text-ink outline-none transition hover:border-line-strong focus:border-brand focus:ring-3 focus:ring-brand/15"
          />

          {state === "loading" ? (
            <p className="mt-6 text-sm text-muted">Loading…</p>
          ) : state === "missing" ? (
            <p className="mt-6 text-sm text-muted">
              Phone numbers aren&apos;t set up yet. Apply the customer phone numbers migration in Supabase.
            </p>
          ) : state === "error" ? (
            <p className="mt-6 text-sm text-danger" role="alert">
              Couldn&apos;t load the phone numbers.{" "}
              <button type="button" onClick={() => void load()} className="font-semibold underline">
                Try again
              </button>
            </p>
          ) : rows.length === 0 ? (
            <p className="mt-6 text-sm text-muted">
              {search.trim() ? "No matching phone numbers." : "No phone numbers yet. They appear here as customers give them."}
            </p>
          ) : (
            <>
              <p className="mt-4 text-xs text-muted" role="status">
                {total} {total === 1 ? "customer" : "customers"}
              </p>
              <ul className="mt-2 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-bubble" data-testid="phone-rows">
                {rows.map((r) => (
                  <li key={r.customer_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="truncate text-sm font-semibold text-ink">{customerLabel(r.display_name, r.public_ref)}</p>
                      <p className="text-xs text-muted">
                        {r.display_name ? `${r.public_ref} · ` : ""}
                        {new Date(r.updated_at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}
                      </p>
                    </div>
                    <a href={`tel:${r.phone}`} className="font-mono text-sm font-medium text-brand-ink hover:underline">
                      {r.phone}
                    </a>
                    <div className="flex shrink-0 items-center">
                      <button type="button" onClick={() => void copy(r)} aria-label={`Copy ${r.phone}`} className="h-9 rounded-lg px-2.5 text-sm font-medium text-ink transition hover:bg-subtle">
                        {copied === r.customer_id ? "Copied" : "Copy"}
                      </button>
                      {r.conversation_id ? (
                        <Link href={`/admin/c/${r.conversation_id}`} className="flex h-9 items-center rounded-lg px-2.5 text-sm font-medium text-brand transition hover:bg-brand-soft">
                          Open chat
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
              {rows.length < total ? (
                <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="mt-3 h-10 w-full rounded-full border border-line text-sm font-medium text-ink transition hover:bg-subtle">
                  Show more
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
