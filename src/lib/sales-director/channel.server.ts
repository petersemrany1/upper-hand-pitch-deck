import { clean } from "./evidence";
import { paymentRisk } from "./matching";
import type { Line } from "./script";

export const sensitiveAudio = (s: string) =>
  paymentRisk.test(s) ||
  /\b(?:card (?:ready|in front|digits)|digits on|read (?:it|them|that) out|security digits|valid (?:to|thru)|expir(?:es|ation)|cardholder|account number|three (?:numbers|digits) on|pin code)\b/i.test(
    s,
  );
export function safeLines(raw: string): Line[] {
  // Do not re-upload flagged recordings. Suppress the entire credential exchange
  // even when individual digits or the expiry are spoken in separate turns.
  let hide = 0;
  const parts = raw
    .replace(/\b(?:https?:\/\/|www\.)\S+|\S+@\S+/gi, "[private]")
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((s) => s.trim());
  return parts.map((s) => {
    if (sensitiveAudio(s)) hide = 16;
    else if (
      /\b(?:date of birth|e-?mail address|home address|street address|phone number|mobile number|postcode)\b/i.test(
        s,
      )
    )
      hide = Math.max(hide, 3);
    const text =
      hide > 0 ||
      /^(?:\s*(?:\d+|one|two|three|four|five|six|seven|eight|nine|zero|oh)[,.!? ]*)+$/i.test(
        s,
      )
        ? "[private]"
        : s
            .split(/(\$(?:\d{1,3}(?:,\d{3})+|\d{3,5})(?![\d,]))/g)
            .map((part, i) =>
              i % 2 ? part : clean("·" + part + "·").slice(1, -1),
            )
            .join("")
            .trim();
    hide--;
    return { text, who: "unknown", source: "unknown", at: null };
  });
}
export function splitWav(body: ArrayBuffer) {
  const src = new DataView(body);
  if (
    body.byteLength < 48 ||
    src.getUint32(0) !== 0x52494646 ||
    src.getUint32(8) !== 0x57415645
  )
    return null;
  let rate = 0;
  for (let p = 12; p + 8 <= body.byteLength; ) {
    const tag = src.getUint32(p),
      size = src.getUint32(p + 4, true);
    p += 8;
    if (p + size > body.byteLength) return null;
    if (tag === 0x666d7420) {
      if (
        size < 16 ||
        src.getUint16(p, true) !== 1 ||
        src.getUint16(p + 2, true) !== 2 ||
        src.getUint16(p + 14, true) !== 16
      )
        return null;
      rate = src.getUint32(p + 4, true);
    }
    if (
      tag === 0x64617461 &&
      rate >= 8000 &&
      rate <= 48000 &&
      size % 4 === 0 &&
      size >= rate * 4
    ) {
      const side = (ch: number) => {
        const v = new DataView(new ArrayBuffer(44 + size / 2));
        v.setUint32(0, 0x52494646);
        v.setUint32(4, 36 + size / 2, true);
        v.setUint32(8, 0x57415645);
        v.setUint32(12, 0x666d7420);
        v.setUint32(16, 16, true);
        v.setUint16(20, 1, true);
        v.setUint16(22, 1, true);
        v.setUint32(24, rate, true);
        v.setUint32(28, rate * 2, true);
        v.setUint16(32, 2, true);
        v.setUint16(34, 16, true);
        v.setUint32(36, 0x64617461);
        v.setUint32(40, size / 2, true);
        let voiced = 0;
        for (let i = 0; i < size; i += 4) {
          const a = src.getInt16(p + i + 2 * ch, true);
          if (Math.abs(a) > 300) voiced++;
          v.setInt16(44 + i / 2, a, true);
        }
        return voiced > rate / 10 ? v.buffer : null;
      };
      const a = side(0),
        b = side(1);
      return a && b ? { a, b, seconds: size / 4 / rate } : null;
    }
    p += size + (size % 2);
  }
  return null;
}
export type Word = { word: string; start: number; end: number };
const tokens = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, "")
    .match(/[a-z0-9]+/g) ?? [];
// Use separate audio to identify speakers. Preserve the original transcript's
// order and wording. Never splice a second transcription into an existing one.
export function align(lines: Line[], rep: Word[], caller: Word[]) {
  const index = new Map<string, { who: Line["who"]; at: number } | null>();
  for (const who of ["rep", "caller"] as const) {
    const words = (who === "rep" ? rep : caller).flatMap((w) =>
      tokens(w.word).map((word) => ({ word, start: w.start })),
    );
    for (let i = 0; i < words.length; i++)
      for (const n of [2, 3, 4, 5]) {
        if (i + n > words.length) break;
        const k = words
          .slice(i, i + n)
          .map((w) => w.word)
          .join(" ");
        index.set(k, index.has(k) ? null : { who, at: words[i].start });
      }
  }
  let last = -1;
  return lines.map((line) => {
    const words = tokens(line.text);
    const hits = [];
    for (let i = 0; i < words.length; i++) {
      for (const n of words.length === 2 ? [2] : [5, 4, 3]) {
        if (i + n > words.length) continue;
        const hit = index.get(words.slice(i, i + n).join(" "));
        if (hit) {
          hits.push(hit);
          break;
        }
      }
    }
    const first = hits[0];
    if (
      !first ||
      hits.some((h) => h.who !== first.who) ||
      first.at < last - 2 ||
      hits.length < Math.max(1, Math.floor(words.length / 4))
    )
      return line;
    last = first.at;
    return {
      ...line,
      who: first.who,
      source: "channel" as const,
      at: first.at,
    };
  });
}
export function channelOnly(rep: Word[], caller: Word[]): Line[] {
  const turns: { text: string; at: number; who: "rep" | "caller" }[] = [];
  for (const w of [
    ...rep.map((w) => ({ ...w, who: "rep" as const })),
    ...caller.map((w) => ({ ...w, who: "caller" as const })),
  ].sort((a, b) => a.start - b.start)) {
    const prev = turns.at(-1);
    if (prev && prev.who === w.who && w.start - prev.at < 10)
      prev.text += " " + w.word;
    else turns.push({ who: w.who, at: w.start, text: w.word });
  }
  const cleanTurns = safeLines(
    turns.map((t) => t.text.replace(/[.!?]/g, "")).join("\n"),
  );
  return cleanTurns.map((t, i) => ({
    ...t,
    who: turns[i].who,
    at: turns[i].at,
    source: "channel",
  }));
}
// Process in bounded blocks. Long recordings can exceed the worker's memory
// ceiling if fetched and encoded as two complete multipart bodies.
export async function* blocks(body: ReadableStream<Uint8Array>, seconds = 240) {
  const reader = body.getReader();
  let chunk: Uint8Array = new Uint8Array(),
    pos = 0;
  const consume = async (n: number) => {
    const result = new Uint8Array(n);
    let offset = 0;
    while (offset < n) {
      if (pos >= chunk.length) {
        const x = await reader.read();
        if (x.done) throw Error("truncated");
        chunk = x.value;
        pos = 0;
      }
      const count = Math.min(n - offset, chunk.length - pos);
      result.set(chunk.subarray(pos, pos + count), offset);
      pos += count;
      offset += count;
    }
    return result;
  };
  try {
    const header = await consume(12);
    const view = new DataView(header.buffer);
    if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645)
      return;
    let rate = 0,
      fmt: Uint8Array | undefined;
    for (let i = 0; i < 64; i++) {
      const part = await consume(8),
        v = new DataView(part.buffer),
        len = v.getUint32(4, true);
      if (v.getUint32(0) === 0x64617461) {
        if (!fmt || rate !== 8000 || len % 4 !== 0 || len > 4 * rate * 7200)
          return;
        const max = seconds * rate * 4;
        for (let offset = 0; offset < len; offset += max) {
          const n = Math.min(len - offset, max);
          if (n < 4 * rate) break;
          const block = new Uint8Array(n + 44),
            b = new DataView(block.buffer);
          block.set(header);
          b.setUint32(4, n + 36, true);
          b.setUint32(12, 0x666d7420);
          b.setUint32(16, 16, true);
          block.set(fmt.subarray(0, 16), 20);
          block.set(part, 36);
          b.setUint32(40, n, true);
          block.set(await consume(n), 44);
          const pair = splitWav(block.buffer);
          if (pair) yield { ...pair, offset: offset / (4 * rate) };
        }
        return;
      }
      if (len > 65536) return;
      const contents = await consume(len + (len % 2));
      if (v.getUint32(0) === 0x666d7420 && len >= 16) {
        fmt = contents;
        const f = new DataView(fmt.buffer);
        if (
          f.getUint16(0, true) !== 1 ||
          f.getUint16(2, true) !== 2 ||
          f.getUint16(14, true) !== 16
        )
          return;
        rate = f.getUint32(4, true);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
// Drop extended silence on each channel, retain a half-second either side of
// speech and map every word back to the original recording for playback.
export function compact(wav: ArrayBuffer) {
  const bytes = new Uint8Array(wav),
    v = new DataView(wav),
    stride = v.getUint32(24, true) / 5;
  const included = new Set<number>();
  for (let i = 44, frame = 0; i < bytes.length; i += stride, frame++) {
    let samples = 0;
    for (let j = i; j < Math.min(i + stride, bytes.length); j += 4) {
      if (Math.abs(v.getInt16(j, true)) > 350 && ++samples > 5) {
        for (let p = frame - 5; p <= frame + 5; p++) included.add(p);
        break;
      }
    }
  }
  const times: number[] = [];
  let cursor = 44;
  for (let i = 44, frame = 0; i < bytes.length; i += stride, frame++) {
    if (!included.has(frame)) continue;
    const n = Math.min(stride, bytes.length - i);
    bytes.copyWithin(cursor, i, i + n);
    cursor += n;
    times.push(frame);
  }
  v.setUint32(4, cursor - 8, true);
  v.setUint32(40, cursor - 44, true);
  const restore = (n: number) => {
    const j = Math.min(times.length - 1, Math.max(0, Math.floor(n * 10)));
    return n + (times[j] - j) / 10;
  };
  return { wav: wav.slice(0, cursor), restore, seconds: times.length / 10 };
}
async function transcribeStream(
  body: ReadableStream<Uint8Array>,
  key: string,
  outbound: boolean,
) {
  const rep: Word[] = [],
    caller: Word[] = [];
  let seconds = 0;
  async function read(b: ArrayBuffer, offset: number, target: Word[]) {
    const part = compact(b);
    if (part.seconds < 0.5) return;
    const result = await transcribe(part.wav, key);
    seconds += part.seconds;
    for (const w of result)
      target.push({
        ...w,
        start: offset + part.restore(w.start),
        end: offset + part.restore(w.end),
      });
  }
  let pending: Promise<void>[] = [],
    failed: unknown = null;
  for await (const pair of blocks(body)) {
    if (failed) throw failed;
    const { a, b, offset } = pair;
    const task = Promise.all([
      read(outbound ? a : b, offset, rep),
      read(outbound ? b : a, offset, caller),
    ])
      .then(() => {})
      .catch((e) => {
        failed = e;
      });
    pending.push(task);
    if (pending.length >= 2) {
      await Promise.all(pending);
      pending = [];
    }
  }
  await Promise.all(pending);
  if (failed) throw failed;
  const byTime = (a: Word, b: Word) => a.start - b.start;
  return {
    rep: rep.sort(byTime),
    caller: caller.sort(byTime),
    seconds: Math.ceil(seconds),
  };
}
async function transcribe(audio: ArrayBuffer, key: string) {
  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/wav" }), "audio.wav");
  form.append("model", "whisper-1");
  form.append("language", "en");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    body: form,
    headers: { Authorization: "Bearer " + key },
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) throw Error("speech_" + res.status);
  const { words } = (await res.json()) as { words?: Word[] };
  if (!words?.length) throw Error("empty_channel");
  return words.filter(
    (w) => w.word?.trim() && Number.isFinite(w.start) && w.start >= 0,
  );
}
export async function hear(
  raw: string,
  sid: string | undefined,
  outbound: boolean,
) {
  const lines = safeLines(raw);
  const fallback = (mode: string) => ({ lines, mode, seconds: 0 });
  const {
    TWILIO_ACCOUNT_SID: account,
    TWILIO_AUTH_TOKEN: token,
    OPENAI_API_KEY: key,
  } = process.env;
  if (sensitiveAudio(raw)) return fallback("protected");
  if (!sid || !/^RE[a-f0-9]{32}$/i.test(sid)) return fallback("no_audio");
  if (!account || !token || !key) return fallback("config");
  try {
    const res = await fetch(
      "https://api.twilio.com/2010-04-01/Accounts/" +
        account +
        "/Recordings/" +
        sid +
        ".wav?RequestedChannels=2",
      {
        headers: { Authorization: "Basic " + btoa(account + ":" + token) },
        signal: AbortSignal.timeout(105000),
      },
    );
    if (!res.ok) return fallback("audio_" + res.status);
    if (!res.body) return fallback("no_audio");
    const { rep, caller, seconds } = await transcribeStream(
      res.body,
      key,
      outbound,
    );
    if (!rep.length || !caller.length) return fallback("mixed");
    const result = lines.length
      ? align(lines, rep, caller)
      : channelOnly(rep, caller);
    return { lines: result, mode: "dual", seconds };
  } catch (e) {
    return fallback(
      e instanceof Error && /^speech_\d+$/.test(e.message)
        ? e.message
        : "audio_unavailable",
    );
  }
}
