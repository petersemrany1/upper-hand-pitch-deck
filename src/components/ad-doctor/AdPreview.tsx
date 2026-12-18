import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowUpRight,
  Image as Photo,
  Play,
  X,
  LoaderCircle,
  Maximize2,
} from "lucide-react";
import { getAdPreview } from "@/lib/ad-doctor/doctor.functions";
import type { Business, Row } from "@/lib/ad-doctor/engine";

function Poster({ ad }: { ad: Row }) {
  const [failed, setFailed] = useState<string[]>([]);
  const image = [ad.frame, ad.thumbnail].find((v) => v && !failed.includes(v));
  return image ? (
    <img
      referrerPolicy="no-referrer"
      alt=""
      loading="lazy"
      src={image}
      onError={() => setFailed((prev) => [...prev, image])}
    />
  ) : null;
}
type Media = Awaited<ReturnType<typeof getAdPreview>>;
function Player({ ad, business }: { ad: Row; business: Business }) {
  const get = useServerFn(getAdPreview);
  const [media, setMedia] = useState<Media>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ad.creative) return;
    let active = true;
    get({
      data: { business, id: ad.id, creative: ad.creative, video: ad.video },
    })
      .then((m) => {
        if (active) setMedia(m);
      })
      .catch(() => {
        if (active) setMedia({ frame: undefined, src: undefined });
      });
    return () => {
      active = false;
    };
  }, [business, ad.id, ad.creative, ad.video, get]);
  if (media?.src && !failed)
    return (
      <video
        className="lb-film"
        autoPlay
        muted
        playsInline
        controls
        poster={ad.frame || ad.thumbnail}
        src={media.src}
        onError={() => setFailed(true)}
      />
    );
  if (media?.frame)
    return (
      <iframe
        className="lb-hosted"
        title={"Meta preview of " + ad.name}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-presentation"
        allowFullScreen
        src={media.frame}
      />
    );
  return (
    <>
      <div className="lb-still">
        <Poster ad={ad} />
      </div>
      {!media ? (
        <p role="status">
          <LoaderCircle size={15} className="dd-spin" /> Loading ad…
        </p>
      ) : (
        <p>
          Meta couldn’t load the full preview here. Open the ad in Ads Manager.
        </p>
      )}
    </>
  );
}

export function Preview({
  ad,
  business,
  label = false,
}: {
  ad: Row;
  business: Business;
  label?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const available = !!ad.id && !!ad.creative && !ad.changed;
  const text = "Preview ad — " + ad.name;
  const tile = (
    <span className="dd-preview" aria-hidden="true">
      <Photo className="lb-placeholder" size={18} />
      <Poster ad={ad} />
      {available && (
        <span className="lb-play">
          {ad.video ? (
            <Play size={10} fill="currentColor" />
          ) : (
            <Maximize2 size={10} />
          )}
        </span>
      )}
    </span>
  );
  if (!available) return label ? null : tile;
  return (
    <>
      <button
        className={label ? "" : "lb-cover"}
        aria-label={text}
        title="Preview ad"
        aria-haspopup="dialog"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
          ref.current?.showModal();
        }}
      >
        {label ? (
          <>
            <Play size={15} /> Preview ad
          </>
        ) : (
          tile
        )}
      </button>
      <dialog
        className="lb-question lb-preview-modal"
        ref={ref}
        aria-label={text}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) ref.current?.close();
        }}
      >
        {open && (
          <div>
            <div className="ns-heading">
              <h2>{ad.name}</h2>
              <button
                aria-label="Close preview"
                onClick={() => ref.current?.close()}
              >
                <X size={18} />
              </button>
            </div>
            <Player ad={ad} business={business} />
            <a
              href={
                "https://adsmanager.facebook.com/adsmanager/manage/ads?selected_ad_ids=" +
                encodeURIComponent(ad.id)
              }
              target="_blank"
              rel="noreferrer"
            >
              Open in Meta <ArrowUpRight size={14} />
            </a>
          </div>
        )}
      </dialog>
    </>
  );
}
