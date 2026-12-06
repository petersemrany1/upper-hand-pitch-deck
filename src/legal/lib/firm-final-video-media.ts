// ISO BMFF movie header. A short voice test must never become a full applicant video.
export function requireCompleteVideo(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(i, i + 4));
  if (bytes.length > 16_000_000 || bytes.length < 64 || tag(4) !== "ftyp")
    throw Error("Use a complete WhatsApp-ready MP4 under 16 MB.");
  for (let pos = 0; pos + 8 <= bytes.length; ) {
    const size = view.getUint32(pos);
    if (size < 8 || pos + size > bytes.length) break;
    if (tag(pos + 4) === "moov") {
      for (let i = pos + 8; i + 8 <= pos + size; ) {
        const sub = view.getUint32(i);
        if (sub < 8 || i + sub > pos + size) break;
        if (tag(i + 4) === "mvhd" && sub >= 32) {
          const v = bytes[i + 8];
          const scale = i + (v === 1 ? 28 : 20);
          if ((v === 0 || v === 1) && scale + (v === 1 ? 12 : 8) <= i + sub) {
            const t = view.getUint32(scale),
              ticks =
                v === 1
                  ? Number(view.getBigUint64(scale + 4))
                  : view.getUint32(scale + 4);
            if (t > 0 && ticks / t >= 20 && ticks / t <= 3600) return;
          }
        }
        i += sub;
      }
    }
    pos += size;
  }
  throw Error(
    "Upload the finished applicant video with the full body. Short voice checks and openings belong in greeting review.",
  );
}

/** Check the addressee in the opening salutation, before the presenter introduces himself. */
export function greetsApplicant(
  words: { text: string; startMs: number }[],
  expected: string,
) {
  const letters = (text: string) =>
    text
      .normalize("NFC")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}]/gu, "");
  const name = letters(expected);
  if (
    !name ||
    !words.length ||
    !["hi", "hey", "hello"].includes(letters(words[0].text))
  )
    return false;
  let spoken = "";
  for (let index = 1; index < words.length; index++) {
    const word = words[index];
    if (!Number.isFinite(word.startMs) || word.startMs < 0 || word.startMs > 2500) break;
    spoken += letters(word.text);
    if (!name.startsWith(spoken)) break;
    if (spoken === name) {
      // Templates continue with Peter introducing himself. A matching prefix of
      // another person's name and a second given name are not sufficient.
      const next = words.slice(index + 1).map(w => letters(w.text)).find(Boolean);
      return next === "its" || next === "it" || next === "this" || next === "im" || next === "i";
    }
  }
  return false;
}
