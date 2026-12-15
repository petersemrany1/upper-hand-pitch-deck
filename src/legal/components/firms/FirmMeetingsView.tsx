// Portal-owned (not from the Legal app). Law Firms → Meetings: Google Calendar
// connection, the pre-meeting video, and every upcoming firm Google Meet with
// its confirmation status and reminder texts.
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CalendarCheck, CheckCircle2, Link2, RefreshCw, Upload, Video } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { dealTime } from "@/legal/lib/firm-deal";
import { videoEmbed } from "@/legal/lib/firm-meetings";
import {
  disconnectGoogle,
  listUpcomingMeetings,
  prepareVideoUpload,
  saveDefaultVideo,
  searchFirmsForMeeting,
  syncMyCalendar,
  updateFirmMeeting,
} from "@/legal/lib/firm-meetings.functions";
import { SetterLineSetting } from "./SetterLineSetting";
import { MeetingDetails, MoveMeetingDialog, OutcomeButtons, useConnectGoogle, useMeetingSetup, type MeetingWithReminders } from "./FirmGoogleMeeting";

type Upcoming = Awaited<ReturnType<typeof listUpcomingMeetings>>[number];

export function FirmMeetingsView({ onOpenFirm }: { onOpenFirm?: (applicationId: string) => void }) {
  const client = useQueryClient();
  const setup = useMeetingSetup();
  const connect = useConnectGoogle();
  const list = useServerFn(listUpcomingMeetings);
  const sync = useServerFn(syncMyCalendar);
  const disconnect = useServerFn(disconnectGoogle);
  const meetings = useQuery({ queryKey: ["firm-meetings-upcoming"], queryFn: () => list(), refetchInterval: 60_000 });
  const [moving, setMoving] = useState<MeetingWithReminders | null>(null);

  useEffect(() => {
    const status = new URLSearchParams(window.location.search).get("google");
    if (!status) return;
    if (status === "connected") toast.success("Google Calendar connected. Your Google Meets with firms will show here.");
    else if (status === "declined") toast.error("Google access wasn't allowed.");
    else toast.error("Couldn't connect Google Calendar. Try again.");
    const url = new URL(window.location.href);
    url.searchParams.delete("google");
    window.history.replaceState(null, "", url.toString());
  }, []);

  const syncing = useMutation({
    mutationFn: () => sync(),
    onSuccess: (r) => {
      toast.success(`Calendar checked: ${r.added} new, ${r.changed} moved, ${r.cancelled} cancelled.`);
      void client.invalidateQueries({ queryKey: ["firm-meetings-upcoming"] });
      void client.invalidateQueries({ queryKey: ["firm-meeting-setup"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const unlink = useMutation({
    mutationFn: () => disconnect(),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["firm-meeting-setup"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = meetings.data ?? [];
  const live = rows.filter((m) => m.status === "scheduled" && Date.parse(m.ends_at) > Date.now());
  const attention = live.filter((m) => m.needs_call || !m.application_id);
  const held = rows
    .filter((m) => m.status !== "cancelled" && Date.parse(m.starts_at) <= Date.now() && !live.some((l) => l.id === m.id && Date.parse(l.starts_at) > Date.now()))
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  const showed = held.filter((m) => m.outcome === "showed").length;
  const noShow = held.filter((m) => m.outcome === "no_show").length;
  const unmarked = held.filter((m) => !m.outcome);
  const conn = setup.data?.connection;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-4 sm:px-6">
      <section className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-border bg-card p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <CalendarCheck className="h-4 w-4 text-emerald-600" /> Google Calendar
          </h2>
          {setup.isLoading ? (
            <p className="mt-2 text-sm text-muted-foreground">Loading…</p>
          ) : conn ? (
            <>
              <p className="mt-2 text-sm">
                Connected as <strong>{conn.email}</strong>
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {conn.lastError
                  ? `Problem: ${conn.lastError}`
                  : conn.lastSyncAt
                    ? `Checked ${dealTime(conn.lastSyncAt)}. Checks every 5 minutes for Google Meets with firms.`
                    : "Checks every 5 minutes for Google Meets with firms."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs"
                  disabled={syncing.isPending}
                  onClick={() => syncing.mutate()}
                >
                  <RefreshCw className={"h-3.5 w-3.5" + (syncing.isPending ? " animate-spin" : "")} /> Check now
                </button>
                {conn.lastError && (
                  <button type="button" className="rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground" onClick={() => connect.mutate()}>
                    Reconnect
                  </button>
                )}
                <button
                  type="button"
                  className="rounded-md px-2.5 py-1.5 text-xs text-muted-foreground hover:text-destructive"
                  onClick={() => window.confirm("Disconnect Google Calendar? Reminders already planned still go out.") && unlink.mutate()}
                >
                  Disconnect
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted-foreground">
                Sign in once. Any Google Meet in your calendar with a firm's email on it is picked up automatically, and you can
                book new ones from a firm's card.
              </p>
              {!setup.data?.googleReady && (
                <p className="mt-2 text-xs text-amber-600">Waiting on the Google sign-in keys (GOOGLE_OAUTH_CLIENT_ID / SECRET).</p>
              )}
              <button
                type="button"
                disabled={!setup.data?.googleReady || connect.isPending}
                className="mt-3 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                onClick={() => connect.mutate()}
              >
                Sign in with Google
              </button>
            </>
          )}
        </div>
        <VideoSetting current={setup.data?.video?.url ?? null} />
        <SetterLineSetting />
      </section>

      {attention.length > 0 && (
        <section className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" /> Needs you ({attention.length})
          </h2>
          <ul className="mt-1 space-y-0.5 text-sm">
            {attention.map((m) => (
              <li key={m.id}>
                {m.firm?.firm_name ?? m.contact_email ?? m.title} · {dealTime(m.starts_at, m.zone)} —{" "}
                {!m.application_id ? "not linked to a firm (no texts)" : m.latest_reply && !m.confirmed_at ? `replied “${m.latest_reply}”` : "no YES yet, call them"}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Upcoming Google Meets ({live.length})</h2>
        {meetings.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {meetings.error && <p className="text-sm text-destructive">{(meetings.error as Error).message}</p>}
        {!meetings.isLoading && !live.length && (
          <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            No upcoming Google Meets with firms. Book one from a firm's card, or add a firm's email to a Google Meet in your calendar.
          </p>
        )}
        {live.map((m) => (
          <article key={m.id} className="rounded-lg border border-border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              {m.confirmed_at && !m.needs_call && <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Confirmed" />}
              {m.firm ? (
                <button type="button" className="font-semibold hover:underline" onClick={() => onOpenFirm?.(m.firm!.id)}>
                  {m.firm.firm_name || [m.firm.first_name, m.firm.last_name].filter(Boolean).join(" ") || "Firm"}
                </button>
              ) : (
                <strong>{m.contact_name || m.contact_email || "Unknown guest"}</strong>
              )}
              {!m.application_id && <LinkFirm meetingId={m.id} />}
            </div>
            <MeetingDetails meeting={m} onMove={() => setMoving(m)} />
          </article>
        ))}
      </section>
      {held.length > 0 && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="text-sm font-semibold">Past meetings (last 60 days)</h2>
            {showed + noShow > 0 && (
              <span className="text-sm">
                Show rate <strong>{Math.round((showed / (showed + noShow)) * 100)}%</strong>
                <span className="text-muted-foreground">
                  {" "}
                  · {showed} showed · {noShow} no-show{unmarked.length ? ` · ${unmarked.length} not marked` : ""}
                </span>
              </span>
            )}
          </div>
          {unmarked.length > 0 && <p className="text-xs text-amber-700">Mark these so the show rate is right.</p>}
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {held.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                <button type="button" className="min-w-40 text-left font-medium hover:underline" onClick={() => m.firm && onOpenFirm?.(m.firm.id)}>
                  {m.firm?.firm_name || m.contact_name || m.contact_email || "Firm"}
                </button>
                <span className="text-xs text-muted-foreground">{dealTime(m.starts_at, m.zone)}</span>
                <span className="ml-auto">
                  <OutcomeButtons meeting={m} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {moving && <MoveMeetingDialog meeting={moving} onClose={() => setMoving(null)} />}
    </div>
  );
}

function LinkFirm({ meetingId }: { meetingId: string }) {
  const client = useQueryClient();
  const search = useServerFn(searchFirmsForMeeting);
  const update = useServerFn(updateFirmMeeting);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const results = useQuery({
    queryKey: ["firm-meeting-search", q],
    queryFn: () => search({ data: { query: q } }),
    enabled: open && q.trim().length >= 2,
  });
  const link = useMutation({
    mutationFn: (applicationId: string) => update({ data: { meetingId, applicationId } }),
    onSuccess: () => {
      toast.success("Linked. Reminder texts are now scheduled.");
      setOpen(false);
      void client.invalidateQueries({ queryKey: ["firm-meetings-upcoming"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  if (!open)
    return (
      <button type="button" className="inline-flex items-center gap-1 rounded-md border border-amber-500/50 px-2 py-0.5 text-xs text-amber-700" onClick={() => setOpen(true)}>
        <Link2 className="h-3 w-3" /> Link to a firm
      </button>
    );
  return (
    <div className="w-full">
      <input
        autoFocus
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search firm, name or email"
        className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
      />
      <ul className="mt-1 max-h-48 overflow-auto">
        {(results.data ?? []).map((r) => (
          <li key={r.id}>
            <button type="button" className="w-full rounded px-2 py-1 text-left text-sm hover:bg-muted" disabled={link.isPending} onClick={() => link.mutate(r.id)}>
              <strong>{r.firm_name || "—"}</strong> · {[r.first_name, r.last_name].filter(Boolean).join(" ")} · {r.email ?? "no email"}
              {!r.phone && <span className="text-amber-600"> · no mobile</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function VideoSetting({ current }: { current: string | null }) {
  const client = useQueryClient();
  const prepare = useServerFn(prepareVideoUpload);
  const save = useServerFn(saveDefaultVideo);
  const [link, setLink] = useState("");
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const embed = current ? videoEmbed(current) : null;
  const store = useMutation({
    mutationFn: (url: string | null) => save({ data: { url } }),
    onSuccess: () => {
      setLink("");
      void client.invalidateQueries({ queryKey: ["firm-meeting-setup"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const upload = async (f: File) => {
    if (!f.type.startsWith("video/")) return toast.error("Choose a video file (MP4 or MOV).");
    if (f.size > 500 * 1024 * 1024) return toast.error("That video is over 500 MB. Export it at 1080p and try again.");
    setUploading(true);
    try {
      const slot = await prepare({ data: { fileName: f.name } });
      const { error } = await supabase.storage.from(slot.bucket).uploadToSignedUrl(slot.path, slot.token, f, {
        contentType: f.type,
        cacheControl: "31536000",
      });
      if (error) throw new Error(/size|large|413/i.test(error.message) ? "The video is bigger than storage allows. Use a Loom/YouTube link instead, or export a smaller 1080p file." : error.message);
      await store.mutateAsync(slot.publicUrl);
      toast.success("Video saved. It shows on every firm's meeting page.");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Video className="h-4 w-4 text-emerald-600" /> Your pre-meeting video
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Texts link to a page with this video playing full screen in full quality (not squashed like a picture text).
      </p>
      {embed && (
        <div className="mt-2 overflow-hidden rounded-md bg-black">
          {embed.kind === "iframe" ? (
            <div className="relative aspect-video">
              <iframe src={embed.src} title="Pre-meeting video" className="absolute inset-0 h-full w-full" allowFullScreen />
            </div>
          ) : (
            <video src={embed.src} controls playsInline preload="metadata" className="max-h-56 w-full" />
          )}
        </div>
      )}
      <div className="mt-2 flex gap-2">
        <input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="Paste a Loom, YouTube or Vimeo link"
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
        />
        <button
          type="button"
          disabled={!link.trim() || store.isPending}
          className="rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          onClick={() => {
            if (!videoEmbed(link.trim())) return toast.error("That link doesn't look like a video link.");
            store.mutate(link.trim(), { onSuccess: () => toast.success("Video saved.") });
          }}
        >
          Save
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          ref={file}
          type="file"
          accept="video/mp4,video/quicktime,video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void upload(f);
          }}
        />
        <button
          type="button"
          disabled={uploading}
          className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs"
          onClick={() => file.current?.click()}
        >
          <Upload className="h-3.5 w-3.5" /> {uploading ? "Uploading…" : "Upload a video file"}
        </button>
        {current && (
          <button type="button" className="text-xs text-muted-foreground hover:text-destructive" onClick={() => store.mutate(null)}>
            Remove video
          </button>
        )}
      </div>
    </div>
  );
}
