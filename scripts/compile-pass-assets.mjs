// Run once after changing the blank artwork. No native modules in the deployed worker.
// These dev tools come from Vite's sharp and pdfjs-dist's optional canvas dependency.
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import sharp from "sharp";

const ink = [2, 10, 34],
  paper = [252, 248, 241],
  gold = [255, 218, 133];
const ramp = (a, b, n) =>
  Array.from({ length: n }, (_, i) =>
    a.map((v, k) => Math.round(v + ((b[k] - v) * i) / (n - 1))),
  );
const colors = [
  ...ramp(ink, paper, 160),
  ...ramp(ink, gold, 64),
  ...ramp(gold, paper, 32),
];
const rgb = await sharp("scripts/booking-pass-master.jpg")
  .removeAlpha()
  .raw()
  .toBuffer();
if (rgb.length !== 1080 * 1500 * 3) throw Error("Check template dimensions");
const pixels = Buffer.alloc(1081 * 1500);
for (let p = 0; p < 1080 * 1500; p++) {
  const [r, g, b] = [rgb[3 * p], rgb[3 * p + 1], rgb[3 * p + 2]];
  const normal = Math.max(
    0,
    Math.min(159, Math.round(((r + g + b - 46) * 159) / 705)),
  );
  const tint =
    r - b > 18
      ? r > 245
        ? 224 + Math.max(0, Math.min(31, Math.round(((b - 133) * 31) / 108)))
        : 160 + Math.round((r / 255) * 63)
      : normal;
  // Avoid wasting the MMS payload on high-frequency paper noise.
  pixels[p + 1 + Math.floor(p / 1080)] =
    tint < 4 ? 0 : tint > 155 && tint < 160 ? 159 : tint;
}
const masks = [pixels],
  metrics = [];
let offset = pixels.length;
for (const style of ["Regular", "Bold"]) {
  const face = "Pass" + style;
  if (
    !GlobalFonts.registerFromPath(
      "node_modules/pdfjs-dist/standard_fonts/LiberationSans-" + style + ".ttf",
      face,
    )
  )
    throw Error("Missing typeface");
  const context = createCanvas(250, 240).getContext("2d");
  const size = style === "Bold" ? 128 : 80;
  context.font = size + "px " + face;
  const widths = {};
  const charset =
    " " +
    Array.from({ length: 0x180 - 33 }, (_, i) => String.fromCharCode(33 + i))
      .filter((c) => /[\x21-\x7e\p{L}]/u.test(c))
      .join("") +
    "’‘“”–—·°•" +
    Array.from({ length: 0x60 }, (_, i) => String.fromCharCode(0x1ea0 + i))
      .filter((c) => /\p{L}/u.test(c))
      .join("");
  for (const char of charset) {
    context.clearRect(0, 0, 250, 240);
    context.fillText(char, 30, 176);
    const data = context.getImageData(0, 0, 250, 240).data;
    let x0 = 249,
      x1 = 0,
      y0 = 239,
      y1 = 0;
    for (let i = 0; i < 250 * 240; i++)
      if (data[4 * i + 3]) {
        x0 = Math.min(x0, i % 250);
        x1 = Math.max(x1, i % 250);
        y0 = Math.min(y0, Math.floor(i / 250));
        y1 = Math.max(y1, Math.floor(i / 250));
      }
    if (char === " ") {
      x0 = x1 = 30;
      y0 = y1 = 176;
    }
    if (x1 < x0 || y1 < y0) throw Error("Missing glyph " + char);
    const w = x1 - x0 + 1,
      h = y1 - y0 + 1;
    const mask = Buffer.alloc(w * h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        mask[j * w + i] = data[4 * ((j + y0) * 250 + x0 + i) + 3];
    widths[char] = [
      +context.measureText(char).width.toFixed(2),
      x0 - 30,
      y0 - 176,
      w,
      h,
      offset,
    ];
    masks.push(mask);
    offset += mask.length;
  }
  metrics.push({ size, widths });
}
const zip = deflateSync(Buffer.concat(masks), { level: 9 });
writeFileSync(
  "src/lib/booking-pass/artwork.json",
  JSON.stringify({
    palette: Buffer.from(colors.flat()).toString("base64"),
    metrics,
    zip: zip.toString("base64"),
  }) + "\n",
);
console.log(zip.length, "compressed bytes");
