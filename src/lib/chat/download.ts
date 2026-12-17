"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { MEDIA_BUCKET } from "./voice";

/** A download link is used at once; keep it short-lived. */
const LINK_SECONDS = 60;

/** e.g. "H-Pharmacy-photo-2026-12-17-1432.jpg" (local time of the message). */
export function attachmentFileName(kind: "image" | "audio", path: string, createdAt: string): string {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(path)?.[1]?.toLowerCase() ?? (kind === "image" ? "jpg" : "m4a");
  const d = new Date(createdAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = Number.isNaN(d.getTime())
    ? "file"
    : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `H-Pharmacy-${kind === "image" ? "photo" : "voice-note"}-${stamp}.${ext}`;
}

/**
 * Downloads a chat photo or voice note to the device. Storage issues the link
 * only if this viewer may see the conversation, and serves it as an
 * attachment with the given file name. Returns an error message or null.
 */
export async function downloadAttachment(
  supabase: SupabaseClient,
  path: string,
  fileName: string,
): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .createSignedUrl(path, LINK_SECONDS, { download: fileName });
  if (error || !data?.signedUrl) return "Couldn't download this file. Try again.";
  const link = document.createElement("a");
  link.href = data.signedUrl;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  return null;
}
