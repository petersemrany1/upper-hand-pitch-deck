import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Image as Photo, Play, X, LoaderCircle, Maximize2 } from "lucide-react";
import { getAdPreview } from "@/lib/ad-doctor/doctor.functions";
import type { Business, Row } from "@/lib/ad-doctor/engine";

function Poster({ ad }: { ad: Row }) {
  const [failed, setFailed] = useState<string[]>([]);
  const image = [ad.frame, ad.thumbnail].find((v) => v && !failed.includes(v));
  return image ? (
    <img
      referrerPolicy="no-referrer"
      alt=""
      loading={image.startsWith("data:") ? "eager" : "lazy"}
      src={image}
      onError={() => setFailed((prev) => [...prev, image])}
    />
  ) : (
    <span className="lb-missing">Image unavailable</span>
  );
}
type Media = Awaited<ReturnType<typeof getAdPreview>>;
function Player({ ad, business }: { ad: Row; business: Business }) {
  const get = useServerFn(getAdPreview);
  const [media, setMedia] = useState<Media>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ad.creative || !ad.hasClip) return;
    let active = true;
    get({
      data: { business, id: ad.id, creative: ad.creative, video: ad.video },
    })
      .then((m) => {
        if (active) setMedia(m);
      })
      .catch(() => {
        if (active) setMedia({ src: undefined });
      });
    return () => {
      active = false;
    };
  }, [business, ad.id, ad.creative, ad.video, ad.hasClip, get]);
  if (media?.src && !failed)
    return (
      <video
        className="lb-film"
        autoPlay
        muted
        loop
        playsInline
        controls
        poster={ad.frame || ad.thumbnail}
        src={media.src}
        onError={() => setFailed(true)}
      />
    );
  return (
    <>
      <div className="lb-still">
        <Poster ad={ad} />
      </div>
      {ad.hasClip && !media && (
        <p role="status">
          <LoaderCircle size={15} className="dd-spin" /> Loading clip…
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
  const available = !!ad.id && !!(ad.frame || ad.thumbnail) && !ad.changed;
  const text = "Preview ad — " + ad.name;
  const tile = (
    <span
      className="dd-preview"
      title={available ? undefined : "No verified image"}
      aria-hidden="true"
    >
      {available ? (
        <Poster ad={ad} />
      ) : (
        <Photo className="lb-placeholder" size={18} />
      )}
      {available && (
        <span className="lb-play">
          {ad.hasClip ? (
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
        title={ad.hasClip ? "Play 4-second clip" : "Enlarge ad image"}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
          ref.current?.showModal();
        }}
      >
        {label ? (
          <>
            {ad.hasClip ? <Play size={15} /> : <Maximize2 size={15} />} Preview
            ad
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
          </div>
        )}
      </dialog>
    </>
  );
}
