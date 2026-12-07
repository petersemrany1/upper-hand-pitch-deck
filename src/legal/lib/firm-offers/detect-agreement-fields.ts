import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  agreementFields,
  type FieldName,
  type Placement,
} from "./uploaded-agreement";

type Party = NonNullable<Placement["party"]>;
type Box = { text: string; x: number; y: number; w: number; h: number };
type Widget = Box & { signature: boolean; occupied?: boolean };
const blank = /^[\s._–—-]*$/;
const labelPattern =
  /^(?:(?:the|your)\s+)?(?:(client|firm|agency|bold|provider|witness)(?:'s|’s)?\s+)?(signature|signed by|full name|printed name|name of signatory|signatory name|legal name|company name|business name|name|position|title|role|date signed|date of signature|signing date|agreement date|effective date|date|abn(?:\s*\/\s*acn)?|acn|registered address|address|e-?mail(?: address)?|initials?)\s*[:：]?\s*([_.–—-]*)$/i;
function role(value: string, names: { firm: string; signer: string }): Party {
  if (/\bwitness\b/i.test(value)) return "unassigned";
  if (
    /\b(the agency|agency|bold|provider|supplier|peter semrany)\b/i.test(value)
  )
    return "peter";
  if (/\b(client|firm|customer)\b/i.test(value)) return "firm";
  if (
    [names.firm, names.signer].some(
      (n) =>
        n.trim().length > 2 &&
        value.toLowerCase().includes(n.trim().toLowerCase()),
    )
  )
    return "firm";
  return "unassigned";
}
function fieldKind(
  label: string,
  party: Party,
  inSigning: boolean,
  company: boolean,
): FieldName {
  if (/signature|signed by/.test(label) && !/date/.test(label))
    return "firm_signature";
  if (/initial/.test(label)) return "initials";
  if (/date/.test(label))
    return /agreement|effective/.test(label) || (!inSigning && label === "date")
      ? "agreement_date"
      : "firm_date";
  if (/position|title|role/.test(label)) return "firm_position";
  if (/abn|acn/.test(label)) return "firm_registration";
  if (/address/.test(label) && !/mail/.test(label)) return "firm_address";
  if (/mail/.test(label)) return "firm_email";
  if (
    /legal name|company name|business name/.test(label) ||
    (company && label === "name" && party === "firm")
  )
    return "firm_legal_name";
  return "firm_full_name";
}
export function detectPageFields(
  boxes: Box[],
  widgets: Widget[],
  page: number,
  names: { firm: string; signer: string },
) {
  const sorted = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x);
  const anchors = sorted.filter((b) =>
    /^(?:signed (?:for|by|on behalf)|(?:for and )?on behalf|(?:the )?(agency|provider|client|firm|witness)(?: signature)?\s*[:：]?$)/i.test(
      b.text,
    ),
  );
  const rows: Placement[] = [];
  const add = (
    field: FieldName,
    party: Party,
    x: number,
    y: number,
    w: number,
    h: number,
  ) => {
    x = Math.max(0, x);
    y = Math.max(0, y);
    w = Math.min(w, 1 - x);
    h = Math.min(h, 1 - y);
    if (w < 0.008 || h < 0.005) return;
    rows.push({
      id: "page-" + page + "-field-" + (rows.length + 1),
      field,
      party,
      page,
      x,
      y,
      w,
      h,
    });
  };
  function headingAt(b: Box) {
    return anchors
      .filter(
        (a) =>
          a.y < b.y - 0.003 && b.y - a.y < 0.35 && Math.abs(a.x - b.x) < 0.2,
      )
      .sort((a, c) =>
        Math.abs(a.y - c.y) < 0.012
          ? Math.abs(a.x - b.x) - Math.abs(c.x - b.x)
          : c.y - a.y,
      )[0];
  }
  for (const b of widgets) {
    if (b.occupied) continue;
    const name = b.text
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_-]/g, " ")
      .toLowerCase();
    const nearby = sorted
      .filter(
        (t) =>
          t.y < b.y + b.h + 0.012 &&
          t.y > b.y - 0.045 &&
          t.x < b.x + b.w &&
          t.x + t.w > b.x - 0.17,
      )
      .sort((a, c) => Math.abs(a.y - b.y) - Math.abs(c.y - b.y))[0];
    const label = name + " " + (nearby?.text ?? "");
    const party =
      role(label, names) !== "unassigned"
        ? role(label, names)
        : role(headingAt(b)?.text ?? "", names);
    const type = b.signature
      ? "firm_signature"
      : /name|date|mail|address|initial|title|position|abn|acn|signature/i.test(
            label,
          )
        ? fieldKind(label.toLowerCase(), party, !!headingAt(b), true)
        : "other_text";
    add(type, party, b.x, b.y, b.w, b.h);
  }
  for (const b of sorted) {
    const normalized = b.text
      .trim()
      .replace(
        /^(signature|initials?|full name) of (?:the )?(client|firm|agency|provider|witness|bold)\b/i,
        "$2 $1",
      )
      .replace(
        /^(client|agency|firm|provider|witness|bold)(?:’s|'s)\s+/i,
        "$1 ",
      );
    const match = labelPattern.exec(normalized);
    if (!match) continue;
    const [, prefix, rawLabel, rule] = match;
    const heading = headingAt(b);
    const inSigning =
      (!!heading && !/^the agency:\s*$/i.test(heading.text)) ||
      /signature|date signed|signing date|initial/i.test(rawLabel);
    const party = prefix
      ? role(prefix, names)
      : inSigning && heading
        ? role(heading.text, names)
        : "unassigned";
    const field = fieldKind(rawLabel.toLowerCase(), party, inSigning, !!prefix);
    const peers = sorted.filter(
      (t) =>
        t !== b &&
        Math.abs(t.y - b.y) < Math.max(0.006, b.h * 0.65) &&
        t.x >= b.x + b.w - 0.003,
    );
    const next = peers.sort((a, c) => a.x - c.x)[0];
    const sideHeading = anchors
      .filter(
        (a) => heading && Math.abs(a.y - heading.y) < 0.014 && a.x > b.x + 0.08,
      )
      .sort((a, c) => a.x - c.x)[0];
    const right = sideHeading?.x ?? 0.94;
    let x = b.x + b.w + 0.009,
      w = agreementFields[field][3] as number;
    // Some forms print a caption under or over a separate line.
    const stackedLine =
      !rule &&
      sorted
        .filter(
          (t) =>
            /^[_–—.-]{3,}$/.test(t.text) &&
            Math.abs(t.x - b.x) < 0.018 &&
            Math.abs(t.y - b.y) < 0.045 &&
            !sorted.some(
              (other) =>
                other !== b &&
                labelPattern.test(other.text) &&
                Math.abs(other.x - t.x) < 0.018 &&
                Math.abs(other.y - t.y) < Math.abs(b.y - t.y),
            ),
        )
        .sort((a, c) => Math.abs(a.y - b.y) - Math.abs(c.y - b.y))[0];
    let baseline = b.y + b.h;
    if (stackedLine && (!next || next.x >= right - 0.005)) {
      x = stackedLine.x;
      w = stackedLine.w;
      baseline = stackedLine.y + stackedLine.h;
    } else if (rule.length >= 2) {
      // Underscores occupy about half an em in common PDF fonts. Bound the estimate to the printed run.
      const ruleWidth =
        (b.w * rule.length) /
        Math.max(1, (b.text.length - rule.length) * 0.95 + rule.length);
      x = b.x + b.w - ruleWidth + 0.003;
      w = ruleWidth - 0.005;
    } else if (next && next.x < right - 0.005) {
      if (!blank.test(next.text)) continue;
      x = next.x;
      w = next.w;
    } else {
      const guide = sorted
        .filter(
          (t) =>
            t.y < b.y &&
            b.y - t.y < 0.24 &&
            Math.abs(t.x - b.x) < 0.012 &&
            /^(the )?(agency|client|firm|company)\s*:/i.test(t.text),
        )
        .sort((a, c) => c.y - a.y)[0];
      const value =
        guide &&
        sorted.find(
          (t) =>
            t.x > guide.x + guide.w + 0.015 &&
            t.x < right &&
            Math.abs(t.y - guide.y) < 0.009 &&
            !blank.test(t.text),
        );
      if (value) x = value.x;
      // A standalone label with neither an underline, heading nor table context needs explicit manual review.
      if (!prefix && !heading && !rule && !/[:：]$/.test(b.text) && !inSigning)
        continue;
    }
    w = Math.min(w, right - x - 0.005);
    const h = Math.min(
      0.03,
      Math.max(b.h * 1.52, field === "firm_signature" ? 0.023 : 0.016),
    );
    const y = baseline - h + 0.001;
    if (
      widgets.some(
        (t) =>
          t.x < x + w &&
          x < t.x + t.w &&
          t.y < y + h + 0.006 &&
          y < t.y + t.h + 0.006,
      )
    )
      continue;
    add(field, party, x, y, w, h);
  }
  return rows;
}
export async function detectAgreementFields(
  pdf: PDFDocumentProxy,
  names: { firm: string; signer: string },
) {
  const layout: unknown[] = [pdf.numPages];
  const placements: Placement[] = [],
    reviewPages: number[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n);
    const v = p.getViewport({ scale: 1 });
    const words: Box[] = [];
    for (const item of (await p.getTextContent()).items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const [left, baseline] = v.convertToViewportPoint(
        item.transform[4],
        item.transform[5],
      );
      const h = Math.abs(item.height || item.transform[3]) / v.height;
      words.push({
        text: item.str.trim(),
        x: left / v.width,
        y: baseline / v.height - h,
        w: item.width / v.width,
        h,
      });
    }
    const widgets: Widget[] = [];
    for (const a of await p.getAnnotations()) {
      if (
        a.subtype !== "Widget" ||
        !["Tx", "Sig"].includes(a.fieldType) ||
        !a.rect
      )
        continue;
      const [x, y, x2, y2] = v.convertToViewportRectangle(a.rect);
      widgets.push({
        text: a.fieldName ?? "",
        signature: a.fieldType === "Sig",
        occupied: !!a.fieldValue || !!a.readOnly,
        x: Math.min(x, x2) / v.width,
        y: Math.min(y, y2) / v.height,
        w: Math.abs(x2 - x) / v.width,
        h: Math.abs(y2 - y) / v.height,
      });
    }
    if (words.length < 3 || p.rotate % 360) reviewPages.push(n);
    if (!(p.rotate % 360)) {
      const fields = detectPageFields(words, widgets, n, names);
      placements.push(...fields);
      if (!fields.length) continue;
      // Recognise the same signing layout across clients. Changed roles, labels,
      // geometry or surrounding signing instructions get a different key.
      const vicinity = words.filter((t) =>
        fields.some((f) => Math.abs(t.y - f.y) < 0.09),
      );
      layout.push([
        n,
        fields.map((f) => [f.field, f.party, f.x.toFixed(3), f.y.toFixed(3)]),
        vicinity.map((t) => {
          let label = t.text.toLowerCase().replace(/\s+/g, " ").trim();
          for (const name of [names.signer, names.firm])
            if (name.trim().length > 2)
              label = label.split(name.trim().toLowerCase()).join("{client}");
          return [t.x.toFixed(3), t.y.toFixed(3), label];
        }),
      ]);
    }
  }
  const bytes = new TextEncoder().encode(JSON.stringify(layout));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const layoutKey = Array.from(hash, (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { placements, reviewPages, layoutKey };
}
