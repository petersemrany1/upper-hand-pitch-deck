import { FIRM_VIDEOS } from "./firm-video-library";
import { portal } from "./firm-outreach";

export const watchBase = portal + "/watch/";
export const watchAssets = FIRM_VIDEOS.filter((v) =>
  v.preview.startsWith("/firm-walkthroughs/"),
);
export function watchAsset(path: string) {
  return watchAssets.find((video) => video.preview === path);
}
export const isPrivateMedia = (path: string) =>
  /^\/api\/public\/firm-video\/(?:manual-)?[0-9a-f-]{36}\.mp4$/i.test(path);
export type WatchActivity = {
  token: string;
  label: string;
  media_path: string;
  opened_at: string | null;
  played_at: string | null;
  duration_ms: number | null;
  watched_ms: number;
};
