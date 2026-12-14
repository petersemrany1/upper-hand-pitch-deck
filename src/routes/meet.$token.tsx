import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useEffect, useRef } from "react";
import { z } from "zod";
import { videoEmbed } from "@/legal/lib/firm-meetings";

// The page a law firm opens from a meeting reminder text: the time, a big
// "Join Google Meet" button and Peter's intro video at full quality.
const loadMeeting = createServerFn({ method: "GET" })
  .inputValidator((d: { token: string }) => z.object({ token: z.string().regex(/^[0-9a-f]{32}$/) }).parse(d))
  .handler(async ({ data }) => {
    const { meetingPage } = await import("@/legal/lib/firm-meetings.server");
    return meetingPage(data.token);
  });

const track = createServerFn({ method: "POST" })
  .inputValidator((d: { token: string; kind: "view" | "play" }) =>
    z.object({ token: z.string().regex(/^[0-9a-f]{32}$/), kind: z.enum(["view", "play"]) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { recordPageEvent } = await import("@/legal/lib/firm-meetings.server");
    await recordPageEvent(data.token, data.kind);
    return { ok: true };
  });

export const Route = createFileRoute("/meet/$token")({
  loader: ({ params }) =>
    /^[0-9a-f]{32}$/.test(params.token) ? loadMeeting({ data: { token: params.token } }) : null,
  head: ({ loaderData }) => {
    const title = loaderData
      ? `${loaderData.callType === "phone" ? "Our phone call" : "Our Google Meet"} — ${whenLong(loaderData.startsAt, loaderData.zone)}`
      : "Bold — your meeting";
    const description = loaderData?.videoUrl
      ? `Watch ${loaderData.host.split(" ")[0]}'s quick video before we ${loaderData.callType === "phone" ? "talk" : "meet, and join from here"}.`
      : loaderData?.callType === "phone"
        ? "Your call details."
        : "Your meeting details and join link.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "robots", content: "noindex" },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:image", content: "https://theboldportal.com/media/bold-logo.png" },
      ],
    };
  },
  component: MeetPage,
});

function whenLong(at: string, zone: string) {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: zone,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(at));
}
function calendarLink(m: { title: string; startsAt: string; endsAt: string; meetUrl: string | null; callType?: string; callPhone?: string | null; host: string }) {
  const f = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: m.title,
    dates: `${f(m.startsAt)}/${f(m.endsAt)}`,
    details: m.callType === "phone" ? `${m.host.split(" ")[0]} will call you${m.callPhone ? ` on ${m.callPhone}` : ""}.` : m.meetUrl ? `Join: ${m.meetUrl}` : "",
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

function MeetPage() {
  const m = Route.useLoaderData();
  const { token } = Route.useParams();
  const played = useRef(false);
  useEffect(() => {
    if (m) void track({ data: { token, kind: "view" } }).catch(() => undefined);
  }, [m, token]);
  const onPlay = () => {
    if (played.current) return;
    played.current = true;
    void track({ data: { token, kind: "play" } }).catch(() => undefined);
  };

  if (!m)
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#0b0b0c] px-6 text-center text-white">
        <p className="text-lg text-white/70">This meeting link isn't valid any more.</p>
      </main>
    );

  const video = m.videoUrl ? videoEmbed(m.videoUrl) : null;
  const first = (m.contactName ?? "").trim().split(/\s+/)[0];
  const host = m.host.split(" ")[0];
  const live = Date.now() > Date.parse(m.startsAt) - 15 * 60_000 && Date.now() < Date.parse(m.endsAt);
  const over = m.status === "completed" || Date.now() > Date.parse(m.endsAt);
  const cancelled = m.status === "cancelled";
  const phone = m.callType === "phone";

  return (
    <main className="min-h-screen bg-[#0b0b0c] text-white">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-6 pb-16 sm:px-6 sm:pt-10">
        <header className="flex items-center gap-3">
          <img src="/media/bold-logo.png" alt="Bold" className="h-9 w-9 rounded-lg object-cover" />
          <span className="text-sm font-medium tracking-wide text-white/60">Bold</span>
        </header>

        <section>
          <p className="text-sm font-medium uppercase tracking-[0.14em] text-emerald-400">
            {cancelled ? "Meeting cancelled" : over ? "Meeting finished" : live ? "Happening now" : phone ? "Phone call booked" : "Google Meet booked"}
          </p>
          <h1 className="mt-2 text-[28px] leading-tight font-semibold sm:text-4xl">
            {first ? `Hi ${first}, ` : ""}
            {cancelled
              ? "this meeting was cancelled."
              : phone
                ? `I'll call you ${whenLong(m.startsAt, m.zone)}.`
                : `we're meeting ${whenLong(m.startsAt, m.zone)}.`}
          </h1>
          {!cancelled && (
            <p className="mt-2 text-base text-white/60">
              {phone ? `${host} will call you${m.callPhone ? ` on ${m.callPhone}` : ""}` : `with ${m.host}`}
              {m.firmName ? ` · ${m.firmName}` : ""}
            </p>
          )}
        </section>

        {video && !cancelled && (
          <section className="overflow-hidden rounded-2xl bg-black ring-1 ring-white/10">
            {video.kind === "iframe" ? (
              <div className={video.portrait ? "relative mx-auto aspect-[9/16] max-h-[85vh]" : "relative aspect-video w-full"}>
                <iframe
                  src={video.src}
                  title={`A quick video from ${host}`}
                  className="absolute inset-0 h-full w-full"
                  allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                  allowFullScreen
                  onLoad={onPlay}
                />
              </div>
            ) : (
              <video
                src={video.src}
                controls
                playsInline
                preload="metadata"
                className="block max-h-[85vh] w-full bg-black object-contain"
                onPlay={onPlay}
              />
            )}
            <p className="px-4 py-3 text-sm text-white/60">A quick video from {host} so you know exactly what we'll cover.</p>
          </section>
        )}

        {!cancelled && !over && !phone && m.meetUrl && (
          <a
            href={m.meetUrl}
            className="flex h-16 items-center justify-center rounded-2xl bg-emerald-500 text-lg font-semibold text-black shadow-lg shadow-emerald-500/20 active:scale-[0.99]"
          >
            Join Google Meet
          </a>
        )}
        {!cancelled && !over && (
          <a
            href={calendarLink(m)}
            target="_blank"
            rel="noreferrer"
            className="flex h-12 items-center justify-center rounded-2xl text-base font-medium text-white/80 ring-1 ring-white/15"
          >
            Add to my calendar
          </a>
        )}
        <p className="text-center text-sm text-white/40">Need a different time? Just reply to the text and {host} will sort it.</p>
      </div>
    </main>
  );
}
