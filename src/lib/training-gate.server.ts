import { useSession, setResponseHeader } from "@tanstack/react-start/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import product from "@/assets/module-1-product-knowledge.mp4.asset.json";
import audience from "@/assets/module-2-know-your-patient.mp4.asset.json";
import platform from "@/assets/how-to-use-sales-portal-crm.mp4.asset.json";
import call1 from "@/assets/sales-call-raj.mp3.asset.json";
import call2 from "@/assets/sales-call-nathan.mp3.asset.json";
import call3 from "@/assets/sales-call-angus.mp3.asset.json";

const files = {
  "product-knowledge": [product],
  audience: [audience],
  platform: [platform],
  "sales-call-example": [call1, call2, call3],
};
export type MediaLesson = keyof typeof files;
function hasMedia(slug: string): slug is MediaLesson {
  return Object.prototype.hasOwnProperty.call(files, slug);
}

export async function checkModule(db: SupabaseClient<Database>, slug: string) {
  setResponseHeader("Cache-Control", "private, no-store");
  const { data, error } = await db.rpc("training_module_open", { p_slug: slug });
  if (error || data !== true) throw new Error("This lesson is unavailable for this account.");
}

// The media element cannot supply an Authorization header. Give it a short,
// module-specific grant, with no Supabase token or personal data in the cookie.
async function mediaSession(slug: MediaLesson) {
  const root = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!root || root.length < 32) throw new Error("Training media unavailable.");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(root),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const scoped = await crypto.subtle.sign("HMAC", key, enc.encode("training-media:v1:" + slug));
  return useSession<{ module: string; until: number }>({
    password: btoa(String.fromCharCode(...new Uint8Array(scoped))),
    name: "__Secure-training-" + slug, sessionHeader: false, maxAge: 7200,
    cookie: { path: "/api/training-media", httpOnly: true, secure: true, sameSite: "strict", maxAge: 300 },
  });
}

export async function grantMedia(db: SupabaseClient<Database>, slug: string) {
  if (!hasMedia(slug)) throw new Error("Unknown lesson.");
  await checkModule(db, slug);
  const session = await mediaSession(slug);
  await session.update({ module: slug, until: Date.now() + 300_000 });
  return files[slug].map((_, i) => "/api/training-media?lesson=" + slug + "&clip=" + i);
}

export async function streamLesson(request: Request) {
  const error = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  const query = new URL(request.url).searchParams;
  const slug = query.get("lesson") ?? "";
  const clip = query.get("clip") ?? "";
  if (!hasMedia(slug) || !/^[0-2]$/.test(clip)) return error(404);
  const file = files[slug][Number(clip)];
  if (!file) return error(404);
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin") return error(403);
  const session = await mediaSession(slug);
  if (session.data.module !== slug || !(Number(session.data.until) > Date.now())) return error(403);

  const headers = new Headers();
  const range = request.headers.get("Range");
  if (range) {
    if (!/^bytes=(?:[0-9]+-[0-9]*|-[0-9]+)$/.test(range)) return error(416);
    headers.set("Range", range);
  }
  // Only the compiled asset manifest selects an upstream. Never forward
  // authentication, cookies, redirects or the original asset address.
  const target = new URL(file.url, "https://hairtransplantgroup.lovable.app");
  if (target.origin !== "https://hairtransplantgroup.lovable.app" ||
      !target.pathname.startsWith("/__l5e/assets-v1/")) return error(500);
  const upstream = await fetch(target, { headers, redirect: "manual", signal: request.signal });
  const type = upstream.headers.get("Content-Type")?.split(";")[0];
  if (![200, 206].includes(upstream.status) || !upstream.body ||
    !(type === file.content_type || type === "application/octet-stream" ||
       (type === "audio/mp3" && file.content_type === "audio/mpeg"))) {
    await upstream.body?.cancel();
    return error(upstream.status === 416 ? 416 : 502);
  }
  const result = new Headers({
    "Content-Type": file.content_type, "Cache-Control": "private, no-store",
    "Cross-Origin-Resource-Policy": "same-origin", "X-Content-Type-Options": "nosniff",
  });
  for (const name of ["Content-Length", "Content-Range", "Accept-Ranges"]) {
    const value = upstream.headers.get(name);
    if (value) result.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers: result });
}
