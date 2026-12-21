// In-portal signing for proposals: does what Annature did, from the portal
// (Peter, 2026-12-17). The firm gets one email from Peter with a private link,
// reads and signs the PDF on theboldportal.com, Peter countersigns, and both get
// the signed agreement plus a signing certificate. No reminder emails.
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { legalEnv } from "@/legal/runtime/env";
import { PORTAL_ORIGIN } from "@/lib/legal-host";
import { HANDOVER_FROM, sendFirmHandover } from "@/legal/lib/email.server";
import { generateDocument, type SigningField } from "./documents.server";
import { startDateLabel, type Offer, type PortalSigner } from "./model";
import {
  CONSENT_TEXT,
  certificateTime,
  checkSubmission,
  fieldKey,
  portalFields,
  signedDate,
  type PortalField,
  type SignatureInput,
  type SigningParty,
} from "./portal-signing";
import { claimOperation, db, finishOperation, hash, loadOffer, privateDownload, privateUpload, saveOffer } from "./store.server";

// ---------- links ----------

function tokenKey() {
  const key = legalEnv["BOLD_OFFER_TOKEN_SECRET"] ?? "";
  if (key.length < 16) throw new Error("Signing links are not configured (BOLD_OFFER_TOKEN_SECRET).");
  return key;
}

function token(o: Offer, party: SigningParty, forwardAt = party === "firm" ? o.portalSigning?.forwards?.at(-1)?.at : undefined) {
  const digest = o.portalSigning?.documentDigest ?? o.documentDigest ?? "";
  // Each "send to someone else" gives the firm a new link, and the old one stops working (as DocuSign does).
  const base = `portal-sign:${party}:${o.id}:${o.revision}:${digest}`;
  return createHmac("sha256", tokenKey()).update(forwardAt ? `${base}:fwd:${forwardAt}` : base).digest("base64url");
}

/** Who signs for the firm now: the original contact, or whoever it was last sent on to. */
export function firmSigner(o: Offer) {
  const f = o.portalSigning?.forwards?.at(-1);
  return f ? { name: f.name, email: f.email } : { name: o.draft.contactName, email: o.details?.signatoryEmail ?? o.draft.email };
}

/** theboldportal.com/sign-proposal#<offer>.<f|p>.<token> — the hash never reaches server logs. */
export function signingUrl(o: Offer, party: SigningParty) {
  return `${PORTAL_ORIGIN}/sign-proposal#${o.id}.${party === "firm" ? "f" : "p"}.${token(o, party)}`;
}

export type SigningRef = { ref: string };

async function fromRef(ref: string) {
  const m = /^([0-9a-f-]{36})\.([fp])\.([\w-]{43})$/.exec(ref);
  if (!m) throw new Error("This signing link isn't valid. Check you copied the whole link.");
  const rate = await db.rpc("firm_offer_rate_limit", { _key: hash(`portal-sign:${m[1]}`) });
  if (rate.error || !rate.data) throw new Error("Too many requests. Please wait a minute and try again.");
  let o: Offer;
  try {
    o = await loadOffer(m[1]!);
  } catch {
    throw new Error("This signing link isn't valid any more.");
  }
  const party: SigningParty = m[2] === "f" ? "firm" : "peter";
  const expected = Buffer.from(token(o, party));
  const given = Buffer.from(m[3]!);
  const same = (t: string) => {
    const b = Buffer.from(t);
    return b.length === given.length && timingSafeEqual(b, given);
  };
  if (!o.portalSigning || !same(expected.toString())) {
    // An older firm link from before it was sent on to someone else.
    const forwards = o.portalSigning?.forwards ?? [];
    const old = party === "firm" && forwards.findIndex((_, i) => same(token(o, "firm", i === 0 ? undefined : forwards[i - 1]!.at)));
    if (typeof old === "number" && old >= 0)
      throw new Error(`This proposal was sent to ${forwards[old]!.name} to sign, so this link no longer works.`);
    throw new Error("This signing link isn't valid any more. Ask Peter for a new one.");
  }
  return { o, party };
}

// ---------- the document ----------

async function unsignedDocument(o: Offer): Promise<{ bytes: Uint8Array; fields: SigningField[] }> {
  const digest = o.portalSigning?.documentDigest ?? o.documentDigest;
  if (!o.documentPath || !digest) throw new Error("The proposal PDF isn't ready.");
  const bytes = new Uint8Array(Buffer.from(await privateDownload(o.documentPath), "base64"));
  if (createHash("sha256").update(bytes).digest("hex") !== digest)
    throw new Error("The saved proposal could not be verified. Ask Peter to send it again.");
  const fields = o.uploadedAgreement ? (o.uploadedAgreement.fields as SigningField[]) : (await generateDocument(o)).fields;
  return { bytes, fields };
}

function fit(font: PDFFont, text: string, width: number, start: number) {
  let size = start;
  while (size > 5 && font.widthOfTextAtSize(text, size) > width) size -= 0.25;
  return size;
}

export async function stamp(o: Offer, bytes: Uint8Array, fields: SigningField[], parties: SigningParty[]) {
  const pdf = await PDFDocument.load(bytes);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const script = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const ink = rgb(0.08, 0.1, 0.25);
  const zone = o.timezone || "Australia/Sydney";
  for (const [i, f] of fields.entries()) {
    const party: SigningParty = f.party === "peter" ? "peter" : "firm";
    if (!parties.includes(party)) continue;
    const signer = o.portalSigning?.[party];
    if (!signer) continue;
    const page: PDFPage = pdf.getPage(f.page - 1);
    // Fields placed by hand (uploaded agreements) and the typed lines give the box's
    // TOP edge. The template's built-in signature/date fields (no id) give the line
    // they sit on, i.e. the BOTTOM edge — measured against the PDF 2026-12-17.
    const lineField = !f.id && (f.type === "signature" || f.type === "date");
    const top = lineField ? f.y_coordinate + f.height : f.y_coordinate,
      bottom = lineField ? f.y_coordinate : f.y_coordinate - f.height;
    if (f.type === "signature") {
      if (signer.signature.kind === "drawn") {
        const png = await pdf.embedPng(Buffer.from(await privateDownload(signer.signature.path), "base64"));
        // Signature boxes are short (18pt); let the ink rise a little above the line.
        const maxH = f.height * 1.8;
        const scale = Math.min(f.width / png.width, maxH / png.height);
        page.drawImage(png, { x: f.x_coordinate, y: bottom, width: png.width * scale, height: png.height * scale });
      } else {
        const size = fit(script, signer.signature.text, f.width, Math.min(18, f.height * 1.2));
        page.drawText(signer.signature.text, { x: f.x_coordinate, y: bottom + 2, size, font: script, color: ink });
      }
    } else {
      const text = f.type === "date" ? signedDate(new Date(signer.signedAt), zone) : (signer.values[fieldKey(f, i)] ?? "");
      if (!text) continue;
      const size = fit(regular, text, f.width, f.font_size ?? 10);
      const baseline = lineField ? bottom + 2 : Math.max(bottom + 1, top - size);
      page.drawText(text, { x: f.x_coordinate, y: baseline, size, font: regular, color: ink });
    }
  }
  return pdf.save();
}

// ---------- certificate ----------

function wrap(font: PDFFont, text: string, size: number, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export async function certificate(o: Offer, signedDigest: string) {
  const s = o.portalSigning!;
  const zone = o.timezone || "Australia/Sydney";
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const script = await pdf.embedFont(StandardFonts.HelveticaOblique);
  let page = pdf.addPage([595.28, 841.89]);
  let y = 790;
  const ink = rgb(0.13, 0.13, 0.13),
    grey = rgb(0.4, 0.4, 0.4);
  const line = (text: string, opts: { size?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; gap?: number } = {}) => {
    const size = opts.size ?? 10;
    for (const l of wrap(opts.font ?? regular, text, size, 495)) {
      if (y < 60) {
        page = pdf.addPage([595.28, 841.89]);
        y = 790;
      }
      page.drawText(l, { x: 50, y, size, font: opts.font ?? regular, color: opts.color ?? ink });
      y -= size * 1.45;
    }
    y -= opts.gap ?? 0;
  };
  const row = (label: string, value: string) => line(`${label}: ${value}`);
  line("Signing certificate", { size: 20, font: bold, gap: 6 });
  line(`${o.draft.firmName} — Family Law Marketing Proposal`, { size: 12, font: bold, gap: 4 });
  row("Reference", `${o.id} (revision ${o.revision})`);
  row("Signed in", "BOLD portal, theboldportal.com");
  row("Original document SHA-256", s.documentDigest);
  row("Signed document SHA-256", signedDigest);
  y -= 10;
  for (const party of ["firm", "peter"] as const) {
    const p = s[party];
    if (!p) continue;
    line(party === "firm" ? `Signer for ${o.draft.firmName}` : `Countersigner for ${o.company.name}`, { size: 12, font: bold, gap: 2 });
    row("Name", p.name);
    row("Email", p.email);
    row("Signed", certificateTime(p.signedAt, zone));
    row("IP address", p.ip || "unknown");
    row("Device", p.userAgent.slice(0, 220) || "unknown");
    if (p.signature.kind === "typed") {
      line("Signature (typed):", { gap: 0 });
      line(p.signature.text, { size: 16, font: script });
    } else {
      line("Signature (drawn):");
      const png = await pdf.embedPng(Buffer.from(await privateDownload(p.signature.path), "base64"));
      const scale = Math.min(200 / png.width, 50 / png.height);
      if (y < 110) {
        page = pdf.addPage([595.28, 841.89]);
        y = 790;
      }
      page.drawImage(png, { x: 50, y: y - png.height * scale + 8, width: png.width * scale, height: png.height * scale });
      y -= png.height * scale + 6;
    }
    line(`Agreed: "${p.consent}"`, { size: 9, color: grey, gap: 10 });
  }
  line("History", { size: 12, font: bold, gap: 2 });
  const events: [string, string | undefined][] = [
    ["Sent for signing", s.startedAt],
    [`Emailed to ${o.details?.signatoryEmail ?? o.draft.email}`, o.annatureEmailedAt],
    [`First opened${s.viewIp ? ` (IP ${s.viewIp})` : ""}`, s.firstViewedAt],
    ...(s.forwards ?? []).map((f): [string, string] => [`Sent on by ${f.byName} to ${f.name} (${f.email}) to sign`, f.at]),
    [`Signed by ${s.firm?.name ?? "the firm"}`, s.firm?.signedAt],
    [`Countersigned by ${s.peter?.name ?? o.company.preparedBy}`, s.peter?.signedAt],
    ["Completed", s.completedAt],
  ];
  events.sort((a, b) => (a[1] ?? "").localeCompare(b[1] ?? ""));
  for (const [label, at] of events) if (at) line(`${certificateTime(at, zone)} — ${label}`, { size: 9.5 });
  pdf.setTitle(`${o.draft.firmName} — signing certificate`);
  pdf.setProducer("Bold Marketing");
  return pdf.save();
}

// ---------- emails ----------

function peterFrom() {
  const address = /<([^>]+)>/.exec(HANDOVER_FROM)?.[1] ?? HANDOVER_FROM;
  return `Peter from BOLD <${address}>`;
}
const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const firstName = (n: string) => n.trim().split(/\s+/)[0] || "there";

export function inviteEmail(o: Offer, url: string) {
  const to = firmSigner(o).email;
  const start = o.draft.startDate ? ` starting ${startDateLabel(o.draft.startDate)}` : "";
  const intro = `As discussed, here is the proposal for ${o.draft.firmName}${start}. You can read it and sign it online here:`;
  const after = "Once it's signed, I'll get you onboarded onto our software and we'll get started. Any questions, just reply to this email.";
  const text = [`Hi ${firstName(firmSigner(o).name)},`, intro, url, after, "Peter\nBOLD"].join("\n\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:560px">
<p>Hi ${esc(firstName(firmSigner(o).name))},</p>
<p>${esc(intro)}</p>
<p style="margin:22px 0"><a href="${esc(url)}" style="background:#1d33ff;color:#fff;text-decoration:none;padding:13px 24px;border-radius:6px;font-weight:bold;display:inline-block">Review and sign</a></p>
<p>${esc(after)}</p>
<p>Peter<br>BOLD</p>
</div>`;
  return { to: [to], subject: `Your proposal from BOLD — ${o.draft.firmName}`, text, html };
}

/** Emails the firm its private signing link, once per click ("Email it" / "Email again"). */
export async function emailInvite(o: Offer, previousSend?: string) {
  if (!o.portalSigning) throw new Error("Create the signing link first.");
  if (o.signature !== "pending") throw new Error("The firm is no longer waiting to sign.");
  const email = firmSigner(o).email;
  if (o.annatureEmailedAt && previousSend !== o.annatureEmailedAt) return { offer: o, emailedTo: email };
  const key = `portal-sign-email:${o.id}:${o.portalSigning.documentDigest}:${previousSend ?? "first"}`;
  if (!(await claimOperation(o, key, "signing_email"))) {
    const { data } = await db.from("firm_offer_operations").select("state,created_at,result").eq("key", key).single();
    if (data?.state === "succeeded") {
      const at = (data.result as { acceptedAt?: string } | null)?.acceptedAt ?? new Date().toISOString();
      const latest = await loadOffer(o.id);
      if (latest.annatureEmailedAt === at) return { offer: latest, emailedTo: email };
      return { offer: await saveOffer({ ...latest, annatureEmailedAt: at }, "Signing email sent"), emailedTo: email };
    }
    const retry = data?.state === "failed" || (data && Date.now() - Date.parse(data.created_at) > 2 * 60_000);
    if (!retry) throw new Error("That email is already being sent. Refresh in a minute.");
    await db.from("firm_offer_operations").update({ state: "claimed" }).eq("key", key);
  }
  const mail = inviteEmail(o, signingUrl(o, "firm"));
  const result = await sendFirmHandover({ ...mail, from: peterFrom(), replyTo: o.company.email, idempotencyKey: key });
  if (!result.ok) {
    await finishOperation(key, "failed");
    throw new Error(result.error ?? "The email didn't send.");
  }
  const at = new Date().toISOString();
  await finishOperation(key, "succeeded", { acceptedAt: at, receipt: result.receipt });
  const latest = await loadOffer(o.id);
  const offer = await saveOffer({ ...latest, annatureEmailedAt: at, firmDelivery: { status: "sent", sentAt: at, checkedAt: at } }, "Signing email sent", `Emailed from the portal to ${email}.`);
  return { offer, emailedTo: email };
}

async function emailCountersignDue(o: Offer) {
  const url = signingUrl(o, "peter");
  const who = o.portalSigning?.firm?.name ?? firmSigner(o).name;
  await sendFirmHandover({
    to: [o.company.email],
    from: peterFrom(),
    subject: `${o.draft.firmName} signed — countersign now`,
    text: `${who} signed the ${o.draft.firmName} proposal. Countersign it here:\n\n${url}\n\nOnce you sign, both of you get the signed copy and the payment link goes out.`,
    idempotencyKey: `portal-countersign-due:${o.id}:${o.revision}`,
  }).catch((e) => console.error("[portal-signing] countersign email", (e as Error).message));
}

async function emailSignedCopies(o: Offer) {
  if (!o.signedPath || !o.certificatePath) return o;
  const key = `portal-signed-copies:${o.id}:${o.revision}`;
  if (!(await claimOperation(o, key, "signed_copies"))) {
    // A failed send is tried again (the worker calls back every 10 minutes); anything else already went or is going.
    const { data } = await db.from("firm_offer_operations").update({ state: "claimed" }).eq("key", key).eq("state", "failed").select("key").maybeSingle();
    if (!data) return o;
  }
  const signer = firmSigner(o).email;
  // Whoever first got it still hears it's done when it was sent on to someone else.
  const original = o.details?.signatoryEmail ?? o.draft.email;
  const cc = [o.company.email, ...(original.toLowerCase() !== signer.toLowerCase() ? [original] : [])];
  const text = [
    `Hi ${firstName(o.portalSigning?.firm?.name ?? firmSigner(o).name)},`,
    `Thanks for signing. Attached is the fully signed agreement for ${o.draft.firmName}, plus its signing certificate.`,
    "I'll be in touch about onboarding and getting you started.",
    "Peter\nBOLD",
  ].join("\n\n");
  const result = await sendFirmHandover({
    to: [signer],
    cc,
    from: peterFrom(),
    replyTo: o.company.email,
    subject: `Signed: ${o.draft.firmName} agreement with BOLD`,
    text,
    attachments: [
      { filename: `${o.draft.firmName} - signed agreement.pdf`, content: await privateDownload(o.signedPath) },
      { filename: `${o.draft.firmName} - signing certificate.pdf`, content: await privateDownload(o.certificatePath) },
    ],
    idempotencyKey: key,
  });
  await finishOperation(key, result.ok ? "succeeded" : "failed", { receipt: result.receipt, error: result.error });
  if (!result.ok) return saveOffer(o, "Signed copy email failed", result.error);
  return saveOffer(
    { ...o, portalSigning: { ...o.portalSigning!, copiesEmailedAt: new Date().toISOString() } },
    "Signed copies emailed",
    `To ${signer}, cc ${cc.join(", ")}.`,
  );
}

// ---------- the flow ----------

/** Called when Peter creates the link or emails it: the PDF is frozen and signing opens. */
export async function startPortalSigning(o: Offer) {
  if (o.envelopeId) throw new Error("This proposal is already with Annature.");
  if (o.portalSigning) return o;
  if (o.proposal !== "sent" || o.paused || !o.documentDigest) throw new Error("Review the current PDF first.");
  return saveOffer(
    { ...o, signature: "pending", portalSigning: { documentDigest: o.documentDigest, startedAt: new Date().toISOString() } },
    "Signing requested",
  );
}

function open(o: Offer) {
  return o.proposal === "sent" && !o.paused;
}

export type Meta = { ip: string; userAgent: string };

/** What the signing page shows. Opening the firm link marks it viewed. */
export async function openSigning(ref: string, meta: Meta) {
  let { o, party } = await fromRef(ref);
  const s = o.portalSigning!;
  if (party === "firm" && !s.firm && open(o)) {
    const now = new Date().toISOString();
    if (!s.lastViewedAt || Date.now() - Date.parse(s.lastViewedAt) > 10 * 60_000)
      o = await saveOffer(
        { ...o, portalSigning: { ...s, firstViewedAt: s.firstViewedAt ?? now, viewIp: s.viewIp ?? meta.ip, lastViewedAt: now } },
        s.firstViewedAt ? "Signing page opened again" : "Signing page opened",
      ).catch(() => o);
  }
  const { fields } = await unsignedDocument(o);
  const signed = party === "firm" ? o.portalSigning!.firm : o.portalSigning!.peter;
  return {
    party,
    firmName: o.draft.firmName,
    signerName: party === "firm" ? firmSigner(o).name : o.company.preparedBy,
    signerEmail: party === "firm" ? firmSigner(o).email : o.company.email,
    startDate: o.draft.startDate ? startDateLabel(o.draft.startDate) : null,
    fields: portalFields(fields).filter((f) => f.party === party),
    consentText: CONSENT_TEXT,
    state: o.portalSigning?.declined && o.signature === "pending"
      ? ("declined" as const)
      : !open(o) && o.signature !== "executed"
      ? ("closed" as const)
      : signed
        ? ("signed" as const)
        : party === "peter" && o.signature !== "awaiting_peter"
          ? ("waiting" as const)
          : ("ready" as const),
    completed: o.signature === "executed",
    signedAt: signed?.signedAt ?? null,
    forwardedBy: party === "firm" ? (o.portalSigning?.forwards?.at(-1)?.byName ?? null) : null,
  };
}

/** The PDF for the page: unsigned for the firm, with the firm's signature for Peter, final once done. */
export async function signingPdf(ref: string) {
  const { o } = await fromRef(ref);
  if (o.signature === "executed" && o.signedPath) return { pdf: await privateDownload(o.signedPath) };
  const { bytes, fields } = await unsignedDocument(o);
  if (o.portalSigning?.firm) return { pdf: Buffer.from(await stamp(o, bytes, fields, ["firm"])).toString("base64") };
  return { pdf: Buffer.from(bytes).toString("base64") };
}

export async function submitSignature(
  ref: string,
  input: { values: Record<string, unknown>; signature: SignatureInput | null; consent: boolean },
  meta: Meta,
) {
  let { o, party } = await fromRef(ref);
  if (!open(o)) throw new Error("This proposal is no longer open for signing. Ask Peter for the latest one.");
  if (party === "firm" && o.signature !== "pending") throw new Error("This has already been signed.");
  if (party === "peter" && o.signature !== "awaiting_peter") throw new Error("Waiting for the firm to sign first.");
  const { fields } = await unsignedDocument(o);
  const pf: PortalField[] = portalFields(fields);
  const values = checkSubmission(pf, party, input.values ?? {}, input.signature, input.consent === true);
  const now = new Date().toISOString();
  let signature: PortalSigner["signature"];
  if (input.signature?.kind === "drawn") {
    const path = `${o.id}/${o.portalSigning!.documentDigest}/signature-${party}-${randomUUID()}.png`;
    const png = Buffer.from(input.signature.png.split(",")[1]!, "base64");
    if (png.subarray(1, 4).toString() !== "PNG") throw new Error("Draw your signature again.");
    const { error } = await db.storage.from("firm-offers").upload(path, png, { contentType: "image/png", upsert: false });
    if (error) throw new Error("Couldn't save your signature. Please try again.");
    signature = { kind: "drawn", path };
  } else signature = { kind: "typed", text: (input.signature as { text: string } | null)?.text.trim() ?? "" };
  const name =
    values["firm_full_name"] ||
    values["bold_full_name"] ||
    (input.signature?.kind === "typed" ? input.signature.text.trim() : "") ||
    (party === "firm" ? firmSigner(o).name : o.company.preparedBy);
  const signer: PortalSigner = {
    name,
    email: party === "firm" ? firmSigner(o).email : o.company.email,
    signedAt: now,
    ip: meta.ip,
    userAgent: meta.userAgent.slice(0, 400),
    values,
    signature,
    consent: CONSENT_TEXT,
  };
  // Re-read just before saving: a double click must not record two signatures.
  const latest = await loadOffer(o.id);
  if (latest.portalSigning?.[party]) throw new Error("This has already been signed.");
  o = await saveOffer(
    {
      ...latest,
      signature: party === "firm" ? "awaiting_peter" : latest.signature,
      firmDelivery: party === "firm" ? { status: "completed", sentAt: latest.firmDelivery?.sentAt ?? null, checkedAt: now } : latest.firmDelivery,
      portalSigning: { ...latest.portalSigning!, [party]: signer },
    },
    party === "firm" ? "Awaiting Peter’s countersignature" : "Countersigned",
    `${name} signed from IP ${meta.ip || "unknown"}.`,
  );
  if (party === "firm") {
    await emailCountersignDue(o);
    return { done: true };
  }
  await completeSigning(o);
  return { done: true };
}

/** Both signed: build the final PDF and certificate, mark executed, email copies, start payment. */
export async function completeSigning(o: Offer) {
  if (o.signature === "executed" && o.signedPath) return o.portalSigning?.copiesEmailedAt ? o : emailSignedCopies(o);
  if (!o.portalSigning?.firm || !o.portalSigning.peter) throw new Error("Both signatures are needed.");
  const { bytes, fields } = await unsignedDocument(o);
  const signed = await stamp(o, bytes, fields, ["firm", "peter"]);
  const signedDigest = createHash("sha256").update(signed).digest("hex");
  const base = `${o.id}/${o.portalSigning.documentDigest}`;
  const signedPath = `${base}/executed.pdf`;
  await privateUpload(signedPath, signed);
  const completedAt = new Date().toISOString();
  const withDone: Offer = { ...o, portalSigning: { ...o.portalSigning, signedDigest, completedAt } };
  const cert = await certificate(withDone, signedDigest);
  const certificatePath = `${base}/certificate.pdf`;
  await privateUpload(certificatePath, cert);
  o = await saveOffer({ ...withDone, signature: "executed", signedPath, certificatePath }, "Both signatures verified");
  o = await emailSignedCopies(o);
  // Same as the Annature path: the first payment link goes out once both have signed.
  if (o.draft.workflow === "call_signing" && o.proposal === "sent") {
    try {
      const { reconcileOffer } = await import("./worker.server");
      o = await reconcileOffer(o.id);
    } catch (e) {
      console.error("[portal-signing] payment request deferred to the worker", (e as Error).message);
    }
  }
  return o;
}

/** The signed PDF / certificate for the firm's "Download" buttons after completion. */
export async function signedFile(ref: string, kind: "signed" | "certificate") {
  const { o } = await fromRef(ref);
  const path = kind === "signed" ? o.signedPath : o.certificatePath;
  if (o.signature !== "executed" || !path) throw new Error("The signed copy isn't ready yet.");
  return { pdf: await privateDownload(path) };
}

// ---------- other actions: ask a question, send to someone else, decline ----------

const firmOnly = async (ref: string) => {
  const { o, party } = await fromRef(ref);
  if (party !== "firm") throw new Error("Only the firm can do this.");
  if (!open(o)) throw new Error("This proposal is no longer open for signing.");
  if (o.signature !== "pending") throw new Error("This has already been signed.");
  return o;
};

const cleanText = (v: string | undefined, max: number) => (v ?? "").replace(/\r/g, "").trim().slice(0, max);

/** "Ask Peter a question": emails Peter, who replies straight to the signer. */
export async function askQuestion(ref: string, message: string | undefined) {
  const o = await firmOnly(ref);
  const text = cleanText(message, 1500);
  if (text.length < 2) throw new Error("Type your question first.");
  if ((o.portalSigning!.questions ?? []).length >= 10) throw new Error("You've sent a lot of questions. Reply to Peter's email instead.");
  const who = firmSigner(o);
  const key = `portal-question:${o.id}:${hash(text)}`;
  if (!(await claimOperation(o, key, "signing_question"))) {
    // The same question again: only send it if the last try failed.
    const { data } = await db.from("firm_offer_operations").update({ state: "claimed" }).eq("key", key).eq("state", "failed").select("key").maybeSingle();
    if (!data) return { sent: true };
  }
  const result = await sendFirmHandover({
    to: [o.company.email],
    from: peterFrom(),
    replyTo: who.email,
    subject: `Question about the ${o.draft.firmName} proposal`,
    text: `${who.name} (${who.email}) asked a question from the signing page:\n\n${text}\n\nJust reply to this email to answer them.`,
    idempotencyKey: key,
  });
  await finishOperation(key, result.ok ? "succeeded" : "failed", { receipt: result.receipt, error: result.error });
  if (!result.ok) throw new Error("Your question didn't send. Please try again, or reply to Peter's email.");
  const latest = await loadOffer(o.id);
  const q = { at: new Date().toISOString(), by: who.name, text };
  await saveOffer({ ...latest, portalSigning: { ...latest.portalSigning!, questions: [...(latest.portalSigning!.questions ?? []), q] } }, "Firm asked a question", `${who.name}: ${text}`);
  return { sent: true };
}

/** "Send to someone else to sign": they get their own link, the old one stops working. */
export async function forwardSigning(ref: string, to: { name: string; email: string } | undefined, message: string | undefined) {
  const o = await firmOnly(ref);
  const name = cleanText(to?.name, 120).replace(/\s+/g, " ");
  const email = cleanText(to?.email, 180).toLowerCase();
  if (name.length < 2) throw new Error("Enter the name of the person who'll sign.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  const forwards = o.portalSigning!.forwards ?? [];
  if (forwards.length >= 3) throw new Error("This has been passed on a few times already. Ask Peter to send it to the right person.");
  const by = firmSigner(o);
  if (email === by.email.toLowerCase()) throw new Error("That's your own email. Enter the email of the person who'll sign.");
  const note = cleanText(message, 600);
  const at = new Date().toISOString();
  const next: Offer = {
    ...o,
    portalSigning: { ...o.portalSigning!, forwards: [...forwards, { name, email, byName: by.name, byEmail: by.email, at, ...(note ? { note } : {}) }] },
  };
  const url = signingUrl(next, "firm");
  const first = firstName(name);
  const intro = `${by.name} asked you to review and sign the BOLD proposal for ${o.draft.firmName}.`;
  const after = "Any questions, just reply to this email.";
  const result = await sendFirmHandover({
    to: [email],
    from: peterFrom(),
    replyTo: o.company.email,
    subject: `Please sign: BOLD proposal for ${o.draft.firmName}`,
    text: [`Hi ${first},`, intro, ...(note ? [`Their note: "${note}"`] : []), url, after, "Peter\nBOLD"].join("\n\n"),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:560px">
<p>Hi ${esc(first)},</p>
<p>${esc(intro)}</p>
${note ? `<p style="border-left:3px solid #d6d9e6;padding:4px 0 4px 12px;color:#444">${esc(note)}<br><span style="color:#888;font-size:13px">— ${esc(by.name)}</span></p>` : ""}
<p style="margin:22px 0"><a href="${esc(url)}" style="background:#1d33ff;color:#fff;text-decoration:none;padding:13px 24px;border-radius:6px;font-weight:bold;display:inline-block">Review and sign</a></p>
<p>${esc(after)}</p>
<p>Peter<br>BOLD</p>
</div>`,
    idempotencyKey: `portal-forward:${o.id}:${o.revision}:${forwards.length}:${email}`,
  });
  if (!result.ok) throw new Error("The email didn't send. Check the address and try again.");
  const latest = await loadOffer(o.id);
  if ((latest.portalSigning?.forwards ?? []).length !== forwards.length) return { sentTo: email };
  await saveOffer(
    { ...latest, annatureEmailedAt: at, firmDelivery: { status: "sent", sentAt: at, checkedAt: at }, portalSigning: { ...latest.portalSigning!, forwards: next.portalSigning!.forwards } },
    "Sent on to someone else to sign",
    `${by.name} sent it to ${name} (${email}).${note ? ` Note: ${note}` : ""}`,
  );
  await sendFirmHandover({
    to: [o.company.email],
    from: peterFrom(),
    subject: `${o.draft.firmName}: proposal sent on to ${name}`,
    text: `${by.name} sent the ${o.draft.firmName} proposal on to ${name} (${email}) to sign.${note ? `\n\nTheir note: ${note}` : ""}\n\nThey have their own signing link now; the one you sent ${firstName(by.name)} no longer works.`,
    idempotencyKey: `portal-forward-note:${o.id}:${o.revision}:${forwards.length}`,
  }).catch(() => undefined);
  return { sentTo: email };
}

/** "Decline to sign": closes this version and tells Peter why. */
export async function declineSigning(ref: string, reason: string | undefined, meta: Meta) {
  const o = await firmOnly(ref);
  const why = cleanText(reason, 1000);
  if (why.length < 2) throw new Error("Tell Peter briefly why, so he can help.");
  const who = firmSigner(o);
  const latest = await loadOffer(o.id);
  if (latest.signature !== "pending" || latest.portalSigning?.declined) return { declined: true };
  await saveOffer(
    { ...latest, proposal: "declined", paused: true, portalSigning: { ...latest.portalSigning!, declined: { at: new Date().toISOString(), by: who.name, reason: why, ip: meta.ip } } },
    "Declined to sign",
    `${who.name}: ${why}`,
  );
  await sendFirmHandover({
    to: [o.company.email],
    from: peterFrom(),
    replyTo: who.email,
    subject: `${o.draft.firmName} declined to sign`,
    text: `${who.name} (${who.email}) declined to sign the ${o.draft.firmName} proposal.\n\nTheir reason:\n${why}\n\nReply to this email to talk to them. To send a new version, prepare a new revision in the CRM.`,
    idempotencyKey: `portal-decline:${o.id}:${o.revision}`,
  }).catch((e) => console.error("[portal-signing] decline email", (e as Error).message));
  return { declined: true };
}
