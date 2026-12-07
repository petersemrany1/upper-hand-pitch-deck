import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  watchAsset,
  isPrivateMedia,
  watchBase,
  watchAssets,
  type WatchActivity,
} from "./firm-watch";
import { portal } from "./firm-outreach";

const db = supabaseAdmin as unknown as SupabaseClient;
const table = () => db.from("legal_firm_watch_links");
const listing =
  "token,label,media_path,opened_at,played_at,duration_ms,watched_ms";
export async function watchActivity(app: string): Promise<WatchActivity[]> {
  const { data, error } = await table()
    .select(listing)
    .eq("application_id", app)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Walkthrough activity is unavailable.");
  return data ?? [];
}
export async function watchLink(app: string, path: string, label?: string) {
  const asset = watchAsset(path);
  if (!asset && !(isPrivateMedia(path) && label))
    throw new Error("Unknown walkthrough.");
  const { error } = await table().upsert(
    { application_id: app, media_path: path, label: asset?.label ?? label },
    { onConflict: "application_id,media_path", ignoreDuplicates: true },
  );
  if (error) throw new Error("Could not prepare the lead’s walkthrough link.");
  const row = await table()
    .select("token")
    .eq("application_id", app)
    .eq("media_path", path)
    .single();
  if (row.error || !row.data)
    throw new Error("Could not load the lead’s walkthrough link.");
  return watchBase + row.data.token;
}

// Existing drafts may still contain the old shared MP4. Reuse the same per-lead link on retries.
export async function personaliseWalkthroughText(app: string, text: string) {
  for (const asset of watchAssets) {
    const url = portal + asset.preview;
    if (text.includes(url))
      text = text.replaceAll(url, await watchLink(app, asset.preview));
  }
  // A copied link belonging to a different card must never misattribute a view.
  const links =
    text.match(/https:\/\/theboldportal\.com\/watch\/[a-f0-9-]{36}/gi) ?? [];
  if (links.length) {
    const own = new Set(
      (await watchActivity(app)).map((row) => watchBase + row.token),
    );
    if (links.some((link) => !own.has(link)))
      throw new Error(
        "Pick the walkthrough on this lead’s card to use their own link.",
      );
  }
  return text;
}
