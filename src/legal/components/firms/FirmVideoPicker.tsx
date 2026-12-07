import { firmWatchInfo } from "@/legal/lib/firm-watch.functions";
import {watchAsset} from "@/legal/lib/firm-watch";
import { useEffect, useRef, useState } from "react";
import { useMutation,useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Video } from "lucide-react";
import { toast } from "sonner";
import { FIRM_VIDEOS, WHATSAPP_VIDEOS, firmVideoText } from "@/legal/lib/firm-video-library";
import { videos } from "@/legal/lib/firm-outreach";
import { firmWhatsAppReplyOpen } from "@/legal/lib/firm-conversations";
import { getFirmConversation, sendFirmMessage } from "@/legal/lib/firm-conversations.functions";
import { normalizeSmsPhone } from "@/utils/sms-phone";
import { changeWhatsAppDesk, getWhatsAppDesk } from "@/legal/lib/firm-whatsapp.functions";

const row =
  "flex w-full flex-col items-start gap-0.5 rounded-lg border bg-background px-3 py-2 text-left text-sm hover:border-primary hover:bg-primary/5";

/** Still frame of the video (first seconds) so you can tell which one it is. */
function Thumb({ src }: { src: string }) {
  return (
    <video
      aria-hidden="true"
      muted
      playsInline
      preload="metadata"
      src={src + "#t=3"}
      className="h-[54px] w-[96px] shrink-0 rounded-md bg-black object-cover"
    />
  );
}

/** Full player shown under a picked video. */
function Player({ src }: { src: string }) {
  return (
    <video
      controls
      playsInline
      preload="metadata"
      src={src}
      className="max-h-72 w-full rounded-lg bg-black"
    />
  );
}

/** "Pick a video" for the text box: puts the message + link in the draft to review and send. */
export function SmsVideoPicker({
  applicationId, firstName,
  disabled,
  onPick,
  openSignal = 0,
}: {
  firstName: string | null | undefined;
  disabled?: boolean;
  applicationId: string;
  onPick: (text: string) => void;
  /** Bump to open the list and scroll to it (from "Send a video → By text"). */
  openSignal?: number;
}) {
  const loadLink=useServerFn(firmWatchInfo);
  const [loadingLink,setLoadingLink]=useState(false);
  const [open, setOpen] = useState(false);
  const [watching, setWatching] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!openSignal) return;
    setOpen(true);
    requestAnimationFrame(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [openSignal]);
  return (
    <div className="w-full" ref={box}>
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-primary px-3 py-1.5 text-sm font-semibold text-primary hover:bg-primary/5 disabled:opacity-50"
      >
        <Video size={16} /> {open ? "Hide videos" : "Pick a video to text"}
      </button>
      {open && (
        <div className="mt-2 grid gap-1.5" role="list" aria-label="Videos to send">
          {FIRM_VIDEOS.map((v) => (
            <div key={v.id} role="listitem" className="rounded-lg border bg-background p-2">
              <div className="flex items-center gap-3">
                <Thumb src={v.preview} />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="font-semibold">{v.label}</div>
                  <div className="text-xs text-muted-foreground">{v.blurb}</div>
                </div>
                <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                  <button
                    type="button"
                    className="rounded-md border px-2.5 py-1.5 text-xs font-medium"
                    aria-expanded={watching === v.id}
                    onClick={() => setWatching(watching === v.id ? null : v.id)}
                  >
                    {watching === v.id ? "Hide" : "Preview"}
                  </button>
                  <button
                    type="button"
                    className="rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold"
                    style={{ color: "#fff" }}
                    disabled={loadingLink}
                    onClick={async () => {
                      try {
                        setLoadingLink(true);
                        const url=watchAsset(v.preview) ? (await loadLink({data:{app:applicationId,path:v.preview}})).url : v.url;
                        if (!url) throw new Error("Could not prepare the walkthrough link.");
                        onPick(firmVideoText(firstName,v,url));
                        setOpen(false);
                        setWatching(null);
                      } catch(e) { toast.error(e instanceof Error ? e.message : "Could not prepare the video."); }
                      finally {setLoadingLink(false);}
                    }}
                  >
                    Use this
                  </button>
                </div>
              </div>
              {watching === v.id && (
                <div className="mt-2">
                  <Player src={v.preview} />
                </div>
              )}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            The message and link go into the text box. Check it, then press Send text.
          </p>
        </div>
      )}
    </div>
  );
}

export type PersonalMessageVideo = { id: string; preview: string; watchUrl: string };

type VideoRecipient = {
  personalVideo?: PersonalMessageVideo;
  onClosePersonal?: () => void;
  applicationId: string;
  firstName: string | null | undefined;
  phone: string | null | undefined;
};
type VideoVariant = (typeof WHATSAPP_VIDEOS)[number]["variant"];

export function WhatsAppVideoSender(props: VideoRecipient) {
  return <WhatsAppVideoEditor key={props.applicationId + (props.personalVideo?.id || "")} {...props} />;
}

function WhatsAppVideoEditor({ applicationId, firstName, phone, personalVideo, onClosePersonal }: VideoRecipient) {
  const [picked, setPicked] = useState<VideoVariant | null>(personalVideo ? "business" : null);
  const [drafts, setDrafts] = useState<Partial<Record<VideoVariant, string>>>({});
  const attempt = useRef<{ id: string; body: string } | null>(null);
  const change = useServerFn(changeWhatsAppDesk);
  const reply = useServerFn(sendFirmMessage);
  const loadLink = useServerFn(firmWatchInfo);
  const getDesk = useServerFn(getWhatsAppDesk);
  const getThread = useServerFn(getFirmConversation);
  const setup = useQuery({
    queryKey: ["firm-whatsapp", applicationId],
    queryFn: () => getDesk({ data: { app: applicationId } }),
    enabled: !!picked,
    refetchInterval: 15000,
  });
  const thread = useQuery({
    queryKey: ["firm-conversation", applicationId],
    queryFn: () => getThread({ data: { applicationId } }),
    enabled: !!picked,
  });
  const name = firstName?.trim() || "there";
  const original = personalVideo ? `Hi ${name.split(/\s+/)[0]}, Peter here from BOLD. I made this video for you.` : picked ? videos[picked].text.replace("{{1}}", () => name) : "";
  const draft = (picked && drafts[picked]) ?? original;
  const edited = draft.trim() !== original;
  const approval = setup.data?.templates.find((t) => t.variant === picked)?.status;
  const useTemplate = !personalVideo && !edited && approval === "approved";
  const mobile = normalizeSmsPhone(phone);
  const replyOpen = firmWhatsAppReplyOpen(
    (thread.data?.messages ?? []).filter((message) => message.phone === mobile),
  );
  const manual = !useTemplate && !replyOpen;
  const needsLink = !!picked && (videos[picked].link || !useTemplate);
  const personal = useQuery({
    queryKey: ["firm-walkthrough-preview", applicationId, picked],
    enabled: needsLink && !personalVideo,
    queryFn: () => loadLink({ data: { app: applicationId, path: videos[picked!].path } }),
  });
  const url = personalVideo?.watchUrl ?? (needsLink ? personal.data?.url : undefined);
  const body = url ? draft.trim() + "\n\n" + url : draft.trim();
  const permitted = setup.data?.reviewer && setup.data.settings.enabled &&
    !setup.data.contact?.stopped && thread.data?.optedOut === false;
  const ready = !setup.isError && !thread.isError && permitted && mobile && draft.trim() && (!needsLink || url) &&
    (useTemplate || body.length <= 1600);
  function clearDraft() {
    if (picked) setDrafts((previous) => {
      const next = { ...previous };
      delete next[picked];
      return next;
    });
    attempt.current = null;
  }
  const send = useMutation({
    retry: false,
    mutationFn: async () => {
      if (!ready || !picked || manual) throw new Error("Check this message before sending.");
      if (useTemplate) {
        await change({ data: { action: "send-video", app: applicationId, variant: picked } });
        return;
      }
      if (attempt.current?.body !== body) attempt.current = { id: crypto.randomUUID(), body };
      const result = await reply({ data: { applicationId, ...attempt.current, channel: "whatsapp" } });
      if (result.status === "rejected") throw new Error(result.rejectionReason || "WhatsApp could not send this message.");
      if (["failed", "undelivered", "unknown", "sending"].includes(result.status))
        throw new Error("Check Messages & calls for the delivery status before trying again.");
    },
    onSuccess: () => {
      toast.success(`WhatsApp message submitted for ${name}.`);
      clearDraft();
      setPicked(null);
      onClosePersonal?.();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const button = "inline-flex min-h-11 items-center justify-center rounded-lg border px-3 text-sm font-semibold disabled:opacity-50";
  const primary = button + " bg-primary text-primary-foreground";
  return (
    <section className="space-y-3" aria-label="Send a video on WhatsApp">
      <div>
        <h3 className="flex items-center gap-2 font-semibold"><Video size={18} /> {personalVideo ? "WhatsApp draft" : "Choose a recorded video"}</h3>
        <p className="text-sm text-muted-foreground">To {name} · {phone || "No mobile added"}</p>
      </div>
      {!personalVideo && <div className="grid gap-1.5">
        {WHATSAPP_VIDEOS.map((v) => (
          <button key={v.variant} type="button" disabled={send.isPending} aria-pressed={picked === v.variant}
            className={row.replace("flex-col items-start", "flex-row items-center gap-3") + (picked === v.variant ? " border-primary bg-primary/5" : "")}
            onClick={() => setPicked(v.variant)}>
            <Thumb src={v.preview} /><span className="font-semibold">{v.label}</span>
          </button>
        ))}
      </div>}
      {picked && (
        <div className="space-y-3">
          <Player src={personalVideo?.preview || videos[picked].path} />
          <label className="block text-sm font-semibold">
            WhatsApp message
            <textarea rows={5} value={draft} disabled={send.isPending}
              onChange={(e) => setDrafts({ ...drafts, [picked]: e.target.value })}
              className="mt-1 block w-full resize-y rounded-lg border bg-background p-3 text-base font-normal leading-relaxed focus-visible:outline-primary" />
          </label>
          {needsLink && <p className="break-all text-xs text-muted-foreground">{url ? (personalVideo ? "Your personalised video link is included." : "Video link included: " + url) :
            personal.isError ? "Couldn’t prepare the video link." : "Preparing video link…"}</p>}
          {edited && <button type="button" className="min-h-10 text-sm font-medium text-primary" disabled={send.isPending} onClick={clearDraft}>Restore original wording</button>}
          {setup.isError || thread.isError ? <p role="alert">Couldn’t check WhatsApp sending status.</p> :
            !setup.data || !thread.data ? <p role="status">Checking WhatsApp…</p> :
            !permitted ? <p role="status">{thread.data.optedOut ? "This contact has opted out." :
              setup.data.contact?.stopped || !setup.data.settings.enabled ? "WhatsApp sending is paused." : "Peter’s approval is required to send."}</p> :
            manual && <p className="text-sm" role="status">{personalVideo ? "You can review and send this draft in WhatsApp." : edited ?
              "The portal can send custom wording within 24 hours of their WhatsApp reply." :
              "This video’s WhatsApp template is awaiting approval or unavailable."}{!personalVideo && " Open the draft in WhatsApp, check the sending account, then press Send there."}</p>}
          {!useTemplate && body.length > 1600 && <p role="alert">Shorten the message to 1,600 characters including the link.</p>}
          <div className="flex flex-wrap gap-2">
            {manual && ready ? (
              <a className={primary} target="_blank" rel="noopener noreferrer"
                href={`https://wa.me/${mobile!.slice(1)}?text=${encodeURIComponent(body)}`}>
                Open draft in WhatsApp
              </a>
            ) : (
              <button type="button" disabled={!ready || manual || send.isPending} className={primary} onClick={() => send.mutate()}>
                {send.isPending ? "Sending…" : `Send on WhatsApp to ${name}`}
              </button>
            )}
            <button type="button" className={button} disabled={send.isPending} onClick={() => { clearDraft(); setPicked(null); onClosePersonal?.(); }}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Big, easy entry point on the Overview tab: choose how to send a video. */
export function SendVideoChooser({
  firstName,
  onText,
  onWhatsApp,
  onPersonal,
}: {
  firstName: string | null | undefined;
  onText: () => void;
  onWhatsApp: () => void;
  onPersonal: () => void;
}) {
  const btn =
    "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold";
  return (
    <section className="rounded-xl border bg-background p-4" aria-label="Send a video">
      <h3 className="flex items-center gap-2 font-semibold">
        <Video size={18} /> Send {firstName?.trim() || "them"} a video
      </h3>
      <p className="mb-3 text-sm text-muted-foreground">
        Add their name to the greeting or choose a video you already have.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn + " basis-full bg-primary text-primary-foreground"} onClick={onPersonal}>
          <Video size={16} /> Personalised video
        </button>
        <button type="button" className={btn + " border"} onClick={onText}>
          By text
        </button>
        <button type="button" className={btn + " bg-[#25D366] text-white"} onClick={onWhatsApp}>
          On WhatsApp
        </button>
      </div>
    </section>
  );
}
