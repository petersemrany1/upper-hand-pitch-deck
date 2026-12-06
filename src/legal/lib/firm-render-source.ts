export type RenderSource = { url: string; voiceId: string | null };
export function readRenderSource(value: string | null): RenderSource | null {
  if (!value) return null;
  if (value.startsWith("https://")) return { url: value, voiceId: null };
  try {
    const data = JSON.parse(value);
    return typeof data.url === "string" && data.url.startsWith("https://")
      ? {
          url: data.url,
          voiceId: typeof data.voiceId === "string" ? data.voiceId : null,
        }
      : null;
  } catch {
    return null;
  }
}
export function approvedSourceVoice(
  rows: { render_input: string | null }[],
  url: string,
) {
  for (const row of rows) {
    const previous = readRenderSource(row.render_input);
    if (previous?.url === url && previous.voiceId) return previous.voiceId;
  }
  return null;
}
