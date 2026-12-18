import type { Business, Placement } from "./engine";
import posters from "./posters.server.json";
import snippets from "./snippets.server.json";

// Ads Manager artwork verified on 18 Dec 2026. Keep the media behind the
// account checks on getLeaderboard and getAdPreview. Never use ad names.
// An ad can be edited in place, so the ad ID alone is insufficient.
type Still = { video?: string; creative?: string; poster: string };
const byAccount: Record<Business, Record<string, Still>> = posters;
const clips: Record<string, string> = snippets;
type Identity = {
  id: string;
  video?: string;
  creative?: string;
  changed?: boolean;
};
function match(b: Business, ad: Identity) {
  if (ad.changed || !/^\d+$/.test(ad.id)) return;
  const still = byAccount[b][ad.id];
  if (still) {
    if (
      still.video
        ? still.video !== ad.video
        : !still.creative || still.creative !== ad.creative
    )
      return;
    return { id: ad.id, still };
  }
  // Ads in another city can point to the very same video upload.
  if (!ad.video) return;
  const found = Object.entries(byAccount[b]).find(
    ([, item]) => item.video === ad.video,
  );
  if (found) return { id: found[0], still: found[1] };
}

export function savedPoster(b: Business, ad: Identity) {
  const item = match(b, ad);
  if (item) return { thumbnail: item.still.poster, hasClip: !!clips[item.id] };
}

export function savedClip(b: Business, ad: Identity) {
  const item = match(b, ad);
  if (item) return clips[item.id];
}

export function attachPosters(
  b: Business,
  ads: Pick<
    Placement,
    "id" | "creative" | "video" | "changed" | "thumbnail" | "hasClip"
  >[],
) {
  for (const ad of ads) {
    const local = savedPoster(b, ad);
    if (local) {
      ad.thumbnail = local.thumbnail;
      ad.hasClip = local.hasClip;
    }
  }
}
