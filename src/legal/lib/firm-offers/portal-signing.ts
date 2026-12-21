// In-portal signing (replaces Annature for proposals, Peter 2026-12-17).
// Pure helpers shared by the signing page and the server: which fields each
// party fills, their labels, and checking what was submitted. No reminders:
// the proposal is emailed once and Peter doesn't chase (Peter, 2026-12-17).
import { agreementFields } from "./uploaded-agreement";
import type { SigningField } from "./documents.server";

export type SigningParty = "firm" | "peter";

/** A field as the signing page sees it. `key` is stable for one document. */
export type PortalField = {
  key: string;
  party: SigningParty;
  type: "signature" | "date" | "input";
  label: string;
  page: number;
  required: boolean;
  /** Where it sits on its page (PDF points), so the signing page can put a "Sign here" tag on it. */
  box: { x: number; w: number; h: number; top: number };
};

const EXTRA_LABELS: Record<string, string> = {
  firm_full_name: "Full name",
  firm_position: "Position",
  firm_legal_name: "Firm legal name",
  firm_registration: "ABN or ACN",
  firm_address: "Registered address",
  bold_full_name: "Full name",
};

export function fieldKey(f: Pick<SigningField, "id">, index: number) {
  return f.id ? String(f.id) : `field_${index}`;
}

export function portalFields(fields: SigningField[]): PortalField[] {
  return fields.map((f, i) => {
    const key = fieldKey(f, i);
    const type = f.type === "signature" || f.type === "date" ? f.type : "input";
    const known = (agreementFields as Record<string, readonly unknown[]>)[key];
    const label =
      type === "signature"
        ? "Signature"
        : type === "date"
          ? "Date signed"
          : EXTRA_LABELS[key] ?? (known ? String(known[0]) : "Text");
    return {
      key,
      party: f.party === "peter" ? "peter" : "firm",
      type,
      label,
      page: f.page,
      required: f.required !== false,
      box: fieldBox(f, type),
    };
  });
}

/**
 * The field's box. The template's own signature/date fields (no id) give the
 * line they sit on; everything else gives its top edge (same rule as stamp()).
 * `top` is the box's top edge measured up from the page's bottom (PDF points).
 */
export function fieldBox(f: SigningField, type: PortalField["type"]) {
  const lineField = !f.id && (type === "signature" || type === "date");
  // Signatures rise a little above their short (18pt) line; any taller and the tag covers the heading above.
  const h = type === "signature" ? Math.max(f.height * 1.3, 22) : Math.max(f.height, 14);
  const bottom = lineField ? f.y_coordinate : f.y_coordinate - f.height;
  return { x: f.x_coordinate, w: f.width, h, top: bottom + h };
}

export type SignatureInput = { kind: "drawn"; png: string } | { kind: "typed"; text: string };

export const CONSENT_TEXT =
  "I agree to sign this agreement electronically, and that my electronic signature is as legally binding as a handwritten one.";

/** Checks one party's submission. Returns the cleaned text values or throws a plain-English error. */
export function checkSubmission(
  fields: PortalField[],
  party: SigningParty,
  values: Record<string, unknown>,
  signature: SignatureInput | null | undefined,
  consent: boolean,
) {
  if (!consent) throw new Error("Tick the box to agree to sign electronically.");
  const mine = fields.filter((f) => f.party === party);
  if (mine.some((f) => f.type === "signature")) {
    if (!signature) throw new Error("Add your signature.");
    if (signature.kind === "typed") {
      const t = signature.text.trim();
      if (t.length < 2 || t.length > 80) throw new Error("Type your full name as your signature.");
    } else if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(signature.png) || signature.png.length > 400_000)
      throw new Error("Draw your signature again.");
  }
  const clean: Record<string, string> = {};
  for (const f of mine) {
    if (f.type !== "input") continue;
    const raw = values[f.key];
    const v = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
    if (!v && f.required) throw new Error(`Fill in ${f.label.toLowerCase()}.`);
    if (v.length > 240) throw new Error(`${f.label} is too long.`);
    if (f.key === "firm_registration" && v && !/^(\d{9}|\d{11})$/.test(v.replace(/\s/g, "")))
      throw new Error("Enter a 9-digit ACN or 11-digit ABN.");
    clean[f.key] = v;
  }
  return clean;
}

/** "17/12/2026" in the given zone, as Annature stamped dates. */
export function signedDate(at: Date, zone: string) {
  return new Intl.DateTimeFormat("en-AU", { timeZone: zone, day: "2-digit", month: "2-digit", year: "numeric" }).format(at);
}

/** "Thu 17 Dec 2026, 6:42 pm AEDT" for the certificate. */
export function certificateTime(iso: string, zone: string) {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: zone,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(new Date(iso));
}
