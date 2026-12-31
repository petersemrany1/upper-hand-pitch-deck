import { deflateSync, inflateSync } from "node:zlib";
import { Buffer } from "node:buffer";
import artwork from "./artwork.json";

export interface PassFields {
  name: string;
  venue: string;
  date: string;
  time: string;
  number: string;
}

const WIDTH = 1080,
  HEIGHT = 1500,
  STRIDE = WIDTH + 1;
const master = inflateSync(Buffer.from(artwork.zip, "base64"));
const palette = Buffer.from(artwork.palette, "base64");
type Face = { size: number; widths: Record<string, number[]> };
const [regular, bold]: Face[] = artwork.metrics;

function integer(n: number) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

// Indexed PNG: the server needs no system fonts, writable files or native graphics bindings.
const crcTable = Array.from({ length: 256 }, (_, i) => {
  let n = i;
  for (let j = 0; j < 8; j++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

function chunk(type: string, bytes: Buffer) {
  const payload = Buffer.concat([Buffer.from(type), bytes]);
  let crc = -1;
  for (const v of payload) crc = (crc >>> 8) ^ crcTable[(crc ^ v) & 255];
  return Buffer.concat([integer(bytes.length), payload, integer(crc ^ -1)]);
}

export function printDate(input: string) {
  const day = new Date(input + "T12:00:00Z");
  if (
    !Number.isFinite(day.valueOf()) ||
    day.toISOString().slice(0, 10) !== input
  )
    throw Error("Check booking date.");
  return day.toLocaleDateString("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
}

// Wall clock from the saved appointment, never the server or phone's timezone.
export function clock(input: string) {
  const m = /^(\d{1,2}):([0-5]\d)(?::00)?\s*(am|pm)?$/i.exec(input.trim());
  if (!m || (m[3] ? +m[1] < 1 || +m[1] > 12 : +m[1] > 23))
    throw Error("Check booking time.");
  const hour = m[3]
    ? (+m[1] % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0)
    : +m[1];
  return {
    value: String(hour).padStart(2, "0") + ":" + m[2],
    label: (hour % 12 || 12) + ":" + m[2] + (hour >= 12 ? "pm" : "am"),
  };
}

export function clean(value: string) {
  if (!value || /[\p{C}]/u.test(value) || value.length > 180)
    throw Error("Check booking details.");
  const s = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  if (
    !s ||
    /^(unknown|n\/?a|tbc|patient|client|null|undefined|test|none|tbd|unassigned)$/i.test(
      s,
    )
  )
    throw Error("Missing booking details.");
  return s;
}

function layout(
  text: string,
  face: Face,
  max: number,
  min: number,
  width: number,
  wrap: boolean,
) {
  const measure = (s: string) =>
    Array.from(s).reduce((n, c) => {
      const glyph = face.widths[c];
      if (!glyph)
        throw Error(
          "This spelling needs a manual pass. Check the full name and venue.",
        );
      return n + glyph[0];
    }, 0);
  const limit = (s: string) => Math.floor((width * face.size) / measure(s));
  const fit = Math.min(max, limit(text));
  if (fit >= min)
    return [{ text, size: fit, width: (measure(text) * fit) / face.size }];
  if (wrap) {
    let best = 0,
      imbalance = Infinity,
      lines: string[] = [];
    for (let i = 1; i < text.length; i++) {
      if (text[i] !== " ") continue;
      const a = text.slice(0, i),
        b = text.slice(i + 1);
      const size = Math.min(limit(a), limit(b), max === 92 ? 54 : 46);
      const delta = Math.abs(measure(a) - measure(b));
      if (size > best || (size === best && delta < imbalance)) {
        best = size;
        imbalance = delta;
        lines = [a, b];
      }
    }
    if (best >= 38)
      return lines.map((t) => ({
        text: t,
        size: best,
        width: (measure(t) * best) / face.size,
      }));
  }
  throw Error(
    "The full booking details do not fit. Review this pass manually.",
  );
}

export function renderBookingPass(input: PassFields): Buffer {
  if (!/^[A-Z]{2}-\d{4}$/.test(input.number))
    throw Error("Invalid booking number.");
  const out = Buffer.from(master.subarray(0, STRIDE * HEIGHT));
  function field(
    text: string,
    face: Face,
    max: number,
    min: number,
    top: number,
    bottom: number,
    centre = false,
    wrap = false,
  ) {
    const lines = layout(clean(text), face, max, min, centre ? 775 : 920, wrap);
    for (const [line, { text: value, size, width }] of lines.entries()) {
      const scale = size / face.size;
      let pen = centre ? (WIDTH - width) / 2 : 73;
      const base = Math.round(
        (top + bottom) / 2 +
          size * 0.33 +
          (line - (lines.length - 1) / 2) * size * 1.08,
      );
      for (const c of value) {
        const [advance, left, up, w, h, offset] = face.widths[c];
        const x0 = Math.round(pen + left * scale),
          y0 = Math.round(base + up * scale);
        const ww = Math.round(w * scale),
          hh = Math.round(h * scale);
        if (x0 < 50 || x0 + ww > WIDTH - 50 || y0 < top || y0 + hh > bottom)
          throw Error("The pass text would overlap. Review before sending.");
        for (let y = 0; y < hh; y++) {
          const sy = Math.max(0, Math.min(h - 1, ((y + 0.5) * h) / hh - 0.5));
          const y1 = Math.floor(sy),
            dy = sy - y1;
          const row = offset + y1 * w,
            next = offset + Math.min(h - 1, y1 + 1) * w;
          for (let x = 0; x < ww; x++) {
            const sx = Math.max(0, Math.min(w - 1, ((x + 0.5) * w) / ww - 0.5));
            const a = Math.floor(sx),
              b = Math.min(w - 1, a + 1),
              dx = sx - a;
            const alpha =
              ((master[row + a] * (1 - dx) + master[row + b] * dx) * (1 - dy) +
                (master[next + a] * (1 - dx) + master[next + b] * dx) * dy) /
              255;
            const px = (y0 + y) * STRIDE + x0 + x + 1;
            if (alpha > 0)
              out[px] = Math.round(
                out[px] * (1 - alpha) + (centre ? 0 : 159) * alpha,
              );
          }
        }
        pen += advance * scale;
      }
    }
  }
  field(input.name, bold, 92, 54, 301, 435, false, true);
  field(input.venue, regular, 66, 45, 501, 617, false, true);
  field(printDate(input.date) + ",", regular, 67, 46, 682, 775);
  field(clock(input.time).label, bold, 111, 95, 777, 931);
  field(input.number, bold, 163, 110, 1109, 1303, true);
  const png = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk(
      "IHDR",
      Buffer.concat([
        integer(WIDTH),
        integer(HEIGHT),
        Buffer.from([8, 3, 0, 0, 0]),
      ]),
    ),
    chunk("PLTE", palette),
    chunk("IDAT", deflateSync(out, { level: 5 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  if (png.byteLength > 550000)
    throw Error("Booking pass exceeds the picture message size budget.");
  return png;
}
