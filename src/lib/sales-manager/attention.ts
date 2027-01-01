// Only opaque alert fingerprints are remembered by this browser. Never store
// names, recording IDs, call reviews or the board in persistent browser storage.
const key = "bold.sales-manager.seen.v1";
export const readEvent = "bold:sales-manager-viewed";
export type Notices = { asOf: number; keys: string[] };
export function hasNew(notices: Notices, seen: Notices) {
  if (notices.asOf < seen.asOf) return false;
  const read = new Set(seen.keys);
  return notices.keys.some((k) => !read.has(k));
}
export function lastSeen(): Notices {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "null");
    if (parsed && Number.isFinite(parsed.asOf) && Array.isArray(parsed.keys))
      return parsed;
  } catch {}
  return { asOf: 0, keys: [] };
}
export function markSeen(current: Notices) {
  if (current.asOf < lastSeen().asOf) return;
  try {
    localStorage.setItem(key, JSON.stringify(current));
  } catch {}
  window.dispatchEvent(new CustomEvent(readEvent, { detail: current }));
}
