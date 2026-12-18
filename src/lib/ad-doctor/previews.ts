import { safeThumbnail } from "./workspace";

// Meta's generic creative thumbnail may be the Page's profile picture.
// Only use artwork linked to this story or an exact video or image match.
export function artwork(input: unknown) {
  const url = safeThumbnail(input);
  if (!url) return;
  const path = new URL(url).pathname;
  if (/\/t[\d.]+-1\//i.test(path) || /\/picture\/?$/i.test(path)) return;
  return url;
}
// Restrict generic creative thumbnails to the video-frame and ad-image
// paths observed in Ads Manager. Other paths can point at a Page avatar.
export function creativeImage(input: unknown) {
  const url = artwork(input);
  if (url && /^\/v\/(?:t15\.5256-10|t45\.1600-4)\//.test(new URL(url).pathname))
    return url;
}

export type CoverKey = { video?: string; hash?: string };
type Read = (
  path: string,
  query: Record<string, string>,
) => Promise<{
  data?: {
    id?: string;
    picture?: string;
    thumbnails?: { data?: { uri?: string; is_preferred?: boolean }[] };
    hash?: string;
    url?: string;
    url_256?: string;
  }[];
  paging?: { next?: string; cursors?: { after?: string } };
}>;
export async function readCovers(
  account: string,
  keys: CoverKey[],
  read: Read,
) {
  if (!/^act_\d+$/.test(account)) throw Error("Missing account");
  const videos = new Set<string>(),
    hashes = new Set<string>();
  for (const key of keys) {
    if (key.video && /^\d+$/.test(key.video)) videos.add(key.video);
    if (key.hash && /^[a-f0-9]{32}$/i.test(key.hash)) hashes.add(key.hash);
  }
  // Only read account-scoped collections. No user-selected arbitrary graph paths.
  const videoCovers = new Map<string, string>(),
    imageCovers = new Map<string, string>();
  async function byVideo() {
    let fields = "id,picture,thumbnails.limit(4){uri,is_preferred}",
      after = "";
    const seen = new Set<string>();
    while (videos.size && seen.size < 6 && !seen.has(after)) {
      seen.add(after);
      const page = async () =>
        read(account + "/advideos", {
          fields,
          limit: "100",
          ...(after ? { after } : {}),
        });
      const results = await page().catch(() => {
        fields = "id,picture";
        return page();
      });
      for (const row of results.data ?? []) {
        if (!row.id || !videos.has(row.id)) continue;
        const frames = row.thumbnails?.data ?? [];
        const url =
          artwork(frames.find((f) => f.is_preferred)?.uri) ||
          artwork(row.picture) ||
          frames.map((f) => artwork(f.uri)).find(Boolean);
        if (url) {
          videoCovers.set(row.id, url);
          videos.delete(row.id);
        }
      }
      if (!results.paging?.next || !results.paging.cursors?.after) break;
      after = results.paging.cursors.after;
    }
  }
  async function byImage() {
    if (!hashes.size) return;
    const results = await read(account + "/adimages", {
      fields: "hash,url_256,url",
      hashes: JSON.stringify([...hashes]),
      limit: "100",
    });
    for (const row of results.data ?? []) {
      if (!row.hash || !hashes.has(row.hash)) continue;
      const url = artwork(row.url_256) || artwork(row.url);
      if (url) imageCovers.set(row.hash, url);
    }
  }
  await Promise.allSettled([byVideo(), byImage()]);
  return keys.map(
    ({ video, hash }) =>
      (video && videoCovers.get(video)) ||
      (hash && imageCovers.get(hash)) ||
      null,
  );
}
