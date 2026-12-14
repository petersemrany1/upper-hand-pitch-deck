// Portal-owned (not from the Legal app). Google Calendar access for firm meetings:
// sign-in (OAuth), creating Google Meet events, and reading the calendar.
// Server only. Needs GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.
import { createHmac, timingSafeEqual } from "node:crypto";
import { PORTAL_ORIGIN } from "@/lib/legal-host";

const SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/calendar.events",
];
export const GOOGLE_REDIRECT_PATH = "/api/public/google-calendar/callback";
const CAL = "https://www.googleapis.com/calendar/v3";

export type GoogleConnection = {
  user_id: string;
  google_email: string;
  google_name: string | null;
  refresh_token: string;
  access_token: string | null;
  access_expires_at: string | null;
  calendar_id: string;
};

export type GoogleEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  updated?: string;
  hangoutLink?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  attendees?: { email?: string; displayName?: string; self?: boolean; organizer?: boolean; responseStatus?: string }[];
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  organizer?: { email?: string; self?: boolean };
};

function oauthEnv() {
  const id = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!id || !secret)
    throw new Error("Google sign-in isn't set up yet: add GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.");
  return { id, secret };
}

export function googleConfigured() {
  return !!(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET);
}

export function redirectUri() {
  return `${PORTAL_ORIGIN}${GOOGLE_REDIRECT_PATH}`;
}

/** Signed, 15-minute state so the callback knows which portal user connected. */
function sign(payload: string) {
  return createHmac("sha256", oauthEnv().secret).update(payload).digest("base64url");
}
export function makeState(userId: string, returnTo: string) {
  const payload = Buffer.from(JSON.stringify({ u: userId, r: returnTo, e: Date.now() + 15 * 60_000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}
export function readState(state: string | null): { userId: string; returnTo: string } | null {
  const [payload, mac] = (state ?? "").split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: string; r: string; e: number };
    if (!data.u || data.e < Date.now()) return null;
    const returnTo = typeof data.r === "string" && data.r.startsWith("/") && !data.r.startsWith("//") ? data.r : "/";
    return { userId: data.u, returnTo };
  } catch {
    return null;
  }
}

export function consentUrl(userId: string, returnTo: string) {
  const { id } = oauthEnv();
  const q = new URLSearchParams({
    client_id: id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: makeState(userId, returnTo),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function tokenRequest(body: Record<string, string>) {
  const { id, secret } = oauthEnv();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...body }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`Google sign-in failed: ${String(json.error_description ?? json.error ?? res.status)}`);
  return json as { access_token: string; expires_in: number; refresh_token?: string; scope?: string };
}

export async function exchangeCode(code: string) {
  const tokens = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });
  if (!tokens.refresh_token) throw new Error("Google didn't return offline access. Remove the app at myaccount.google.com/permissions and connect again.");
  if (!String(tokens.scope ?? "").includes("calendar.events"))
    throw new Error("Calendar access wasn't ticked on the Google screen. Connect again and allow calendar access.");
  const me = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  }).then((r) => r.json() as Promise<{ email?: string; name?: string }>);
  if (!me.email) throw new Error("Google didn't share the account email.");
  return {
    google_email: me.email.toLowerCase(),
    google_name: me.name ?? null,
    refresh_token: tokens.refresh_token,
    access_token: tokens.access_token,
    access_expires_at: new Date(Date.now() + (tokens.expires_in - 60) * 1000).toISOString(),
  };
}

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
}

export async function getConnection(userId: string): Promise<GoogleConnection | null> {
  const { data, error } = await (await admin())
    .from("legal_google_calendar_connections")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as GoogleConnection | null) ?? null;
}

async function accessToken(conn: GoogleConnection): Promise<string> {
  if (conn.access_token && conn.access_expires_at && Date.parse(conn.access_expires_at) > Date.now() + 30_000)
    return conn.access_token;
  let tokens;
  try {
    tokens = await tokenRequest({ refresh_token: conn.refresh_token, grant_type: "refresh_token" });
  } catch (e) {
    await (await admin())
      .from("legal_google_calendar_connections")
      .update({ last_error: (e as Error).message })
      .eq("user_id", conn.user_id);
    throw new Error("Google Calendar needs reconnecting (access was revoked or expired).");
  }
  const expires = new Date(Date.now() + (tokens.expires_in - 60) * 1000).toISOString();
  await (await admin())
    .from("legal_google_calendar_connections")
    .update({ access_token: tokens.access_token, access_expires_at: expires })
    .eq("user_id", conn.user_id);
  conn.access_token = tokens.access_token;
  conn.access_expires_at = expires;
  return tokens.access_token;
}

class CalendarError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function calendar<T>(conn: GoogleConnection, path: string, init: RequestInit & { query?: Record<string, string> } = {}): Promise<T> {
  const token = await accessToken(conn);
  const url = new URL(`${CAL}/calendars/${encodeURIComponent(conn.calendar_id)}${path}`);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  if (!res.ok) throw new CalendarError(res.status, `Google Calendar: ${json.error?.message ?? res.status}`);
  return json as T;
}

export function meetLink(event: GoogleEvent): string | null {
  return (
    event.hangoutLink ??
    event.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ??
    null
  );
}

export async function createMeetEvent(
  conn: GoogleConnection,
  input: {
    title: string;
    startsAt: string;
    endsAt: string;
    zone: string;
    attendees: string[];
    description: string;
    requestId: string;
    /** Set for a phone call: the invite shows where the call happens and gets no Meet link. */
    phoneLocation?: string;
  },
): Promise<GoogleEvent> {
  const eventId = input.requestId.replace(/-/g, "");
  const how = input.phoneLocation
    ? { location: input.phoneLocation }
    : { conferenceData: { createRequest: { requestId: input.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } } };
  return calendar<GoogleEvent>(conn, "/events", {
    method: "POST",
    query: { conferenceDataVersion: "1", sendUpdates: "all" },
    body: JSON.stringify({
      id: eventId,
      summary: input.title,
      description: input.description,
      start: { dateTime: input.startsAt, timeZone: input.zone },
      end: { dateTime: input.endsAt, timeZone: input.zone },
      attendees: input.attendees.map((email) => ({ email })),
      ...how,
      reminders: { useDefault: true },
      guestsCanModify: false,
    }),
  }).catch(async (error) => {
    if (!(error instanceof CalendarError) || error.status !== 409) throw error;
    const existing = await calendar<GoogleEvent>(conn, `/events/${eventId}`);
    if (existing.status === "cancelled" || existing.description !== input.description)
      throw new Error("This booking request changed. Reopen the booking form to start again.");
    return existing;
  });
}

export async function patchEvent(conn: GoogleConnection, eventId: string, patch: Partial<GoogleEvent> & Record<string, unknown>) {
  return calendar<GoogleEvent>(conn, `/events/${encodeURIComponent(eventId)}`, {
    method: "PATCH",
    query: { sendUpdates: "all", conferenceDataVersion: "1" },
    body: JSON.stringify(patch),
  });
}

export async function cancelEvent(conn: GoogleConnection, eventId: string) {
  try {
    await calendar<void>(conn, `/events/${encodeURIComponent(eventId)}`, { method: "DELETE", query: { sendUpdates: "all" } });
  } catch (e) {
    if (!/410|deleted|Not Found|404/i.test((e as Error).message)) throw e;
  }
}

/** Every event (including cancelled ones) between two times, recurring ones expanded. */
export async function listEvents(conn: GoogleConnection, timeMin: string, timeMax: string): Promise<GoogleEvent[]> {
  const out: GoogleEvent[] = [];
  let pageToken: string | undefined;
  for (let i = 0; i < 20; i++) {
    const page = await calendar<{ items?: GoogleEvent[]; nextPageToken?: string }>(conn, "/events", {
      query: {
        timeMin,
        timeMax,
        singleEvents: "true",
        showDeleted: "true",
        orderBy: "startTime",
        maxResults: "250",
        ...(pageToken ? { pageToken } : {}),
      },
    });
    out.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}
