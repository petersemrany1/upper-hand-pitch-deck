// Resolve only the video already linked to the verified ad. Never substitute
// a similar title, a different upload, or a second ad account.
type Read = (
  path: string,
  fields: Record<string, string>,
) => Promise<{
  id?: string;
  source?: string;
  data?: { id: string; source?: string }[];
  paging?: { next?: string; cursors?: { after?: string } };
}>;
export async function authorisedVideo(
  account: string,
  video: string,
  read: Read,
  scanAccount = true,
) {
  if (!/^act_\d+$/.test(account) || !/^\d+$/.test(video))
    throw Error("Could not verify this video's account.");
  const item = await read(video, { fields: "id,source" }).catch(() => null);
  let source = item?.id === video ? item.source : undefined;
  const seen = new Set<string>();
  let after = "";
  // A video may be listed on the account even if direct lookup fails.
  while (scanAccount && !source && seen.size < 10 && !seen.has(after)) {
    seen.add(after);
    const page = await read(account + "/advideos", {
      fields: "id,source",
      limit: "100",
      ...(after ? { after } : {}),
    }).catch(() => null);
    if (!page || !Array.isArray(page.data)) break;
    source = page.data.find((row) => row.id === video)?.source;
    if (!page.paging?.next || !page.paging.cursors?.after) break;
    after = page.paging.cursors.after;
  }
  if (typeof source !== "string")
    throw Error(
      "Meta didn’t return the video file. Use Add videos in Creative studio to open the original from your Mac or Drive.",
    );
  const url = new URL(source);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !/(^|\.)(fbcdn\.net|facebook\.com)$/.test(url.hostname) ||
    [...url.searchParams.keys()].some((k) => k.toLowerCase() === "access_token")
  )
    throw Error("Video source could not be verified.");
  return url.href;
}
