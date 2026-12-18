import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { getCovers } from "@/lib/ad-doctor/doctor.functions";
import type { Business, Placement, Feed, Row } from "@/lib/ad-doctor/engine";
const coverKey = (b: Business, a: Placement) =>
  [b, a.video, a.coverHash].join("/");
export function useArtwork(feed: Feed | null, rows: Row[]) {
  const fetchFrames = useServerFn(getCovers);
  const [saved, setSaved] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (!feed) return;
    let current = true;
    const unique = new Map(
      feed.ads
        .filter(
          (a) =>
            !a.thumbnail?.startsWith("data:image/") &&
            (a.video || (a.coverHash && !a.thumbnail)),
        )
        .map((a) => [coverKey(feed.business, a), a]),
    );
    const ads = [...unique.values()];
    async function load(business: Business) {
      for (let i = 0; current && i < ads.length; i += 100) {
        const batch = ads.slice(i, i + 100);
        const list = await fetchFrames({
          data: {
            business,
            keys: batch.map((a) => ({ video: a.video, hash: a.coverHash })),
          },
        });
        if (!current) return;
        setSaved((old) => {
          const next = new Map(old);
          list.forEach((url, i) => {
            if (url) next.set(coverKey(business, batch[i]), url);
          });
          return next;
        });
      }
    }
    void load(feed.business).catch(() => {
      /* The embedded ad artwork still works. */
    });
    return () => {
      current = false;
    };
  }, [feed, fetchFrames]);
  return useMemo(
    () =>
      rows.map((a) => ({
        ...a,
        frame:
          feed && !a.thumbnail?.startsWith("data:image/")
            ? saved.get(coverKey(feed.business, a))
            : undefined,
      })),
    [feed, rows, saved],
  );
}
