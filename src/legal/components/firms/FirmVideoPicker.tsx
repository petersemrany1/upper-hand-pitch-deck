import { firmWatchInfo } from "@/legal/lib/firm-watch.functions";
import {watchAsset} from "@/legal/lib/firm-watch";
import { useEffect, useRef, useState } from "react";
import { useMutation,useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Video } from "lucide-react";
import { toast } from "sonner";
import { FIRM_VIDEOS, WHATSAPP_VIDEOS, firmVideoText } from "@/legal/lib/firm-video-library";
import { videos, previewBody, portal } from "@/legal/lib/firm-outreach";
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

/** Pick a walkthrough and send it on WhatsApp now (uses the approved WhatsApp templates). */
export function WhatsAppVideoSender({
  applicationId,
  firstName,
  phone,
}: {
  applicationId: string;
  firstName: string | null | undefined;
  phone: string | null | undefined;
}) {
  const change = useServerFn(changeWhatsAppDesk);
  const [picked, setPicked] = useState<(typeof WHATSAPP_VIDEOS)[number]["variant"] | null>(null);
  const loadLink=useServerFn(firmWatchInfo);
  const getDesk=useServerFn(getWhatsAppDesk);
  const setup=useQuery({queryKey:["firm-whatsapp",applicationId],queryFn:()=>getDesk({data:{app:applicationId}}),enabled:!!picked,refetchInterval:15000});
  const approval=setup.data?.templates.find(t=>t.variant===picked)?.status;
  const needsLink=!!picked && videos[picked].link;
  const personal=useQuery({queryKey:["firm-walkthrough-preview",applicationId,picked],enabled:needsLink,
    queryFn:()=>loadLink({data:{app:applicationId,path:videos[picked!].path}})});
  const send = useMutation({
    mutationFn: (variant: (typeof WHATSAPP_VIDEOS)[number]["variant"]) =>
      change({ data: { action: "send-video", app: applicationId, variant } }),
    onSuccess: () => {
      toast.success(`WhatsApp video sent to ${firstName || "the firm"}`);
      setPicked(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const name = firstName?.trim() || "there";
  return (
    <section className="m-4 space-y-3 rounded-xl border bg-background p-4" aria-label="Send a video on WhatsApp">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <Video size={18} /> Send a video on WhatsApp
        </h3>
        <p className="text-sm text-muted-foreground">
          To {phone || "no mobile added"}. Pick one, check the message, then send.
        </p>
      </div>
      <div className="grid gap-1.5">
        {WHATSAPP_VIDEOS.map((v) => (
          <button
            key={v.variant}
            type="button"
            className={
              row.replace("flex-col items-start", "flex-row items-center gap-3") +
              (picked === v.variant ? " border-primary bg-primary/5" : "")
            }
            aria-pressed={picked === v.variant}
            onClick={() => setPicked(v.variant)}
          >
            <Thumb src={v.preview} />
            <span className="font-semibold">{v.label}</span>
          </button>
        ))}
      </div>
      {picked && (
        <div className="space-y-2">
          <Player src={WHATSAPP_VIDEOS.find((v) => v.variant === picked)!.preview} />
          <p className="whitespace-pre-line break-words rounded-lg bg-muted p-3 text-sm">
            {previewBody(picked, name, needsLink ? (personal.data?.url ?? (personal.isError ? "Personal link unavailable" : "Preparing personal link…")) : portal + videos[picked].path, false)}
          </p>
          {approval !== "approved" && <p className="text-sm" role="status">{!approval ? "Checking WhatsApp approval…" :
            "WhatsApp template status: " + approval + ". You can send the walkthrough by text."}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={send.isPending || !phone || approval !== "approved" || (needsLink && !personal.data?.url)}
              onClick={() => send.mutate(picked)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {send.isPending ? "Sending…" : `Send on WhatsApp to ${name}`}
            </button>
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-lg border px-3 text-sm"
              onClick={() => setPicked(null)}
            >
              Cancel
            </button>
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
}: {
  firstName: string | null | undefined;
  onText: () => void;
  onWhatsApp: () => void;
}) {
  const btn =
    "inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold";
  return (
    <section className="rounded-xl border bg-background p-4" aria-label="Send a video">
      <h3 className="flex items-center gap-2 font-semibold">
        <Video size={18} /> Send {firstName?.trim() || "them"} a video
      </h3>
      <p className="mb-3 text-sm text-muted-foreground">
        Pick a video, watch the preview, check the message, then send it yourself.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btn + " bg-primary text-primary-foreground"} onClick={onText}>
          By text
        </button>
        <button type="button" className={btn + " bg-[#25D366] text-white"} onClick={onWhatsApp}>
          On WhatsApp
        </button>
      </div>
    </section>
  );
}
