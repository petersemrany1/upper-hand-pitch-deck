import { enableSignerEmail, verifyEmailSigner, type SigningRecipient } from "./signing-email";
import { signingIssue } from "./uploaded-agreement";
// Ported from the Legal app (family-law-floater/src/lib/firm-offers/service.server.ts). Re-run the port script to refresh.
import { legalEnv } from "@/legal/runtime/env";
import { randomUUID } from "node:crypto";
import {
  detailsSchema,
  pricing,
  initialInvitationAt,
  TEMPLATE_VERSION,
  canActivate,
  preparedFirmDetails,
  type Offer,
  type PaymentRequest,
} from "./model";
import { generateDocument } from "./documents.server";
import * as portalSigning from "./portal-signing.server";
import {
  annatureCall,
  assertSigningReady,
  configurationBlockers,
  signingConfigurationBlockers,
  createSigningEnvelope,
  paymentAdapter,
  safeProviderUrl,
  SquareFirmAdapter,
  boldAnnatureAccountId,
  type Envelope,
} from "./providers.server";
import {
  db,
  loadOffer,
  listOffers,
  saveOffer,
  tokenFor,
  workspaceLink,
  hash,
  claimOperation,
  finishOperation,
  privateUpload,
  privateDownload,
} from "./store.server";
async function signingDocument(o: Offer) {
  if (!o.uploadedAgreement) return generateDocument(o);
  const { digest, fields, pages } = o.uploadedAgreement;
  const path = `${o.id}/${digest}.pdf`;
  if (o.documentPath !== path || o.documentDigest !== digest) throw new Error("The saved agreement has changed. Reopen its PDF.");
  const bytes = Buffer.from(await privateDownload(path), "base64");
  const { createHash } = await import("node:crypto");
  if (createHash("sha256").update(bytes).digest("hex") !== digest) throw new Error("The saved PDF could not be verified.");
  return { bytes, fields, digest, pages };
}
export async function preview(o: Offer) {
  const d = await signingDocument(o);
  return { pdf: Buffer.from(d.bytes).toString("base64"), digest: d.digest };
}
export async function approveSend(o: Offer) {
  if (o.proposal !== "draft") throw new Error("Only a draft can be sent");
  if (o.templateVersion !== TEMPLATE_VERSION)
    throw new Error("Save a new draft revision to use the current proposal wording before sending");
  const blockers = configurationBlockers();
  if (o.draft.reminderConsent !== true)
    blockers.push("Record permission for email/SMS reminders before sending");
  if (legalEnv["BOLD_TEMPLATE_APPROVED_VERSION"] !== TEMPLATE_VERSION)
    blockers.push(
      "BOLD_TEMPLATE_APPROVED_VERSION must match the reviewed combined template version",
    );
  if (blockers.length) throw new Error(`Sending blocked: ${blockers.join("; ")}`);
  // Sandbox allowlist prevents accidental real firm messages even with existing provider credentials.
  const allowed = (legalEnv["BOLD_TEST_RECIPIENT_EMAILS"] ?? "")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim());
  if (
    legalEnv["BOLD_OFFERS_MODE"] === "sandbox" &&
    !allowed.includes(o.draft.email.toLowerCase())
  )
    throw new Error("Recipient must be in BOLD_TEST_RECIPIENT_EMAILS");
  if (legalEnv["BOLD_OFFERS_MODE"] === "sandbox") {
    if (
      !(legalEnv["BOLD_TEST_RECIPIENT_MOBILES"] ?? "")
        .split(",")
        .map((v) => v.trim())
        .includes(o.draft.mobile) ||
      !allowed.includes(o.company.email.toLowerCase())
    )
      throw new Error("Allowlist the test mobile and test countersigner email before sending");
  }
  await new SquareFirmAdapter().verifyLocation();
  const built = await signingDocument(o);
  await privateUpload(`${o.id}/${built.digest}.pdf`, built.bytes);
  const now = initialInvitationAt(new Date(), o.timezone);
  const next = await saveOffer(
    {
      ...o,
      proposal: "sent",
      sentAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 30 * 86400000).toISOString(),
      documentPath: `${o.id}/${built.digest}.pdf`,
      documentDigest: built.digest,
    },
    "Invitation approved",
    undefined,
    hash(tokenFor(o)),
  );
  return { offer: next, link: workspaceLink(next) };
}
export async function confirmDetails(o: Offer, input: unknown) {
  if (o.draft.workflow === "call_signing")
    throw new Error("Firm details are prepared by Bold. Request a revision to change them.");
  if (o.proposal !== "sent" || o.signature !== "not_started")
    throw new Error("Firm details are frozen once signing starts; request a revision");
  const details = detailsSchema.parse(input);
  const allowed = (legalEnv["BOLD_TEST_RECIPIENT_EMAILS"] ?? "")
    .toLowerCase()
    .split(",")
    .map((s) => s.trim());
  if (
    legalEnv["BOLD_OFFERS_MODE"] === "sandbox" &&
    (!allowed.includes(details.signatoryEmail.toLowerCase()) ||
      !allowed.includes(details.billingEmail.toLowerCase()))
  )
    throw new Error("Sandbox signatory and billing emails must be allowlisted");
  const next = { ...o, details };
  const built = await generateDocument(next);
  await privateUpload(`${o.id}/${built.digest}.pdf`, built.bytes);
  return saveOffer(
    { ...next, documentPath: `${o.id}/${built.digest}.pdf`, documentDigest: built.digest },
    "Firm details confirmed",
  );
}
type SigningOpts = { emailSigner?: boolean };
export async function beginSigning(o: Offer, reviewedDigest: string, opts: SigningOpts = {}) {
  if (o.proposal !== "sent" || o.paused || !o.details || o.documentDigest !== reviewedDigest)
    throw new Error("Review the current populated document before signing");
  if (o.envelopeId) return signingLink(o, "firm");
  assertSigningReady(o);
  const built = await signingDocument(o);
  if (built.digest !== reviewedDigest) throw new Error("Document changed; review again");
  const key = `annature:${o.id}:${built.digest}`;
  if (!(await claimOperation(o, key, "envelope"))) {
    // Annature has no documented create idempotency key. Never blindly POST again.
    const result = await annatureCall<{ envelopes: { id: string }[]; has_more?: boolean }>(
      `/v2/envelopes?name=${encodeURIComponent(`Bold offer ${o.id} revision ${o.revision}`)}`,
    );
    // List/create responses can omit metadata. Retrieve each exact-name candidate
    // before verifying it; never treat an incomplete projection as a new envelope.
    if (result.has_more || result.envelopes.length > 10)
      throw new Error("Multiple signing records need review; no duplicate envelope was created.");
    const candidates = await Promise.all(
      result.envelopes.map((e) => retrieveSigningEnvelope(e.id)),
    );
    const accountId = await boldAnnatureAccountId();
    const matches = candidates.filter(
      (e) =>
        e.metadata?.["offer_id"] === o.id &&
        e.metadata?.["document_digest"] === built.digest &&
        e.metadata?.["revision"] === String(o.revision) &&
        e.account_id === accountId,
    );
    if (matches.length !== 1)
      throw new Error(
        "Signing creation outcome is uncertain. Admin reconciliation is required; no duplicate envelope was created.",
      );
    o = await attachEnvelope(await loadOffer(o.id), matches[0]!);
    await finishOperation(key, "succeeded", { envelopeId: matches[0]!.id });
    return opts.emailSigner ? null : signingLink(o, "firm");
  }
  try {
    o = await saveOffer({ ...o, signature: "pending" }, "Signing requested");
    const created = await createSigningEnvelope(o, built.bytes, built.fields, opts);
    const envelope = await retrieveSigningEnvelope(created.id);
    o = await attachEnvelope(o, envelope);
    await finishOperation(key, "succeeded", { envelopeId: envelope.id });
    return opts.emailSigner ? null : signingLink(o, "firm");
  } catch (error) {
    await finishOperation(key, "uncertain");
    throw error;
  }
}
async function retrieveSigningEnvelope(id: string): Promise<Envelope> {
  if (typeof id !== "string" || !id)
    throw new Error(
      "Annature did not return an envelope ID. Retry to recover the existing agreement.",
    );
  for (let attempt = 0; ; attempt++) {
    const envelope = await annatureCall<Envelope>(`/v1/envelopes/${encodeURIComponent(id)}`);
    if (envelope.id !== id) throw new Error("Envelope identity mismatch");
    if (envelope.status !== "created" || attempt === 3) return envelope;
    await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
  }
}
async function attachEnvelope(o: Offer, e: Envelope) {
  if (
    e.account_id !== (await boldAnnatureAccountId()) ||
    e.metadata?.["offer_id"] !== o.id ||
    e.metadata?.["revision"] !== String(o.revision) ||
    e.metadata?.["document_digest"] !== o.documentDigest
  )
    throw new Error("Envelope identity mismatch");
  if (!["created", "sent"].includes(e.status))
    throw new Error(
      "This Annature agreement is no longer available for signing. Review its status before continuing.",
    );
  const firm = e.recipients.find(
    (r) => r.order === 1 && r.email.toLowerCase() === o.details?.signatoryEmail.toLowerCase(),
  );
  const peter = e.recipients.find(
    (r) => r.order === 2 && r.email.toLowerCase() === o.company.email.toLowerCase(),
  );
  if (!firm || !peter) throw new Error("Both signing recipients are required");
  return saveOffer(
    { ...o, envelopeId: e.id, firmRecipientId: firm.id, peterRecipientId: peter.id },
    "Annature envelope attached",
  );
}
export async function signingLink(o: Offer, party: "firm" | "peter") {
  if (o.proposal !== "sent" || o.paused) throw new Error("This agreement is on hold");
  if (party === "peter" && o.signature !== "awaiting_peter")
    throw new Error("Firm signature must complete first");
  if (party === "firm" && o.signature !== "pending") throw new Error("Firm signing is not due");
  if (o.portalSigning) return { url: portalSigning.signingUrl(o, party), expiresAt: "" };
  const id = party === "firm" ? o.firmRecipientId : o.peterRecipientId;
  if (!id) throw new Error("Signing session is preparing; refresh shortly");
  // Annature only issues a token once the envelope has finished processing
  // (status "sent"), which can take several seconds after it is created.
  if (o.envelopeId) {
    const started = Date.now();
    while (Date.now() - started < 25_000) {
      const e = await annatureCall<Envelope>(`/v1/envelopes/${encodeURIComponent(o.envelopeId)}`);
      if (e.status !== "created") break;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const result = await annatureCall<{ endpoint: string; expiration: string }>(
        `/v1/recipients/${encodeURIComponent(id)}/token?token_duration=1`,
      );
      return {
        url: safeProviderUrl(result.endpoint, ["annature.com.au"]),
        expiresAt: result.expiration,
      };
    } catch (e) {
      lastError = e as Error;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
  throw lastError ?? new Error("Annature signing link unavailable");
}
export async function prepareCallSigning(
  o: Offer,
  reviewedDigest: string,
  opts: SigningOpts = {},
) {
  if (o.uploadedAgreement?.placements) {
    const issue = signingIssue(o.uploadedAgreement.placements);
    if (issue) throw new Error(issue);
  }
  if (o.draft.workflow !== "call_signing")
    throw new Error("Save a new proposal using the preparation form first");
  if (!["draft", "sent"].includes(o.proposal) || o.paused)
    throw new Error("This proposal is on hold");
  // Annature-era proposals keep their envelope; everything new signs in the portal.
  const portal = !o.envelopeId;
  const blockers = portal ? portalBlockers() : signingConfigurationBlockers();
  if (blockers.length) throw new Error(`Signing setup needed: ${blockers.join("; ")}`);
  const details = preparedFirmDetails(o.draft);
  if (
    Object.entries(details).some(
      ([key, value]) => o.details?.[key as keyof typeof details] !== value,
    )
  )
    throw new Error("Save the firm details again before signing");
  const built = await signingDocument(o);
  if (built.digest !== reviewedDigest)
    throw new Error("Preview the current PDF before creating its signing link");
  // An existing envelope already contains the approved, frozen document. A new
  // template release must not prevent retrieving that agreement's signing link.
  if (o.envelopeId) {
    const result = await beginSigning(o, reviewedDigest);
    return { link: result!.url, expiresAt: result!.expiresAt };
  }
  if (o.portalSigning) {
    if (o.signature !== "pending") throw new Error("The firm is no longer waiting to sign.");
    return { link: portalSigning.signingUrl(o, "firm") };
  }
  if (!portal) assertSigningReady(o);
  if (legalEnv["BOLD_OFFERS_MODE"] === "sandbox") {
    const allowed = (legalEnv["BOLD_TEST_RECIPIENT_EMAILS"] ?? "")
      .toLowerCase()
      .split(",")
      .map((s) => s.trim());
    if (
      !allowed.includes(details.signatoryEmail.toLowerCase()) ||
      !allowed.includes(o.company.email.toLowerCase())
    )
      throw new Error("Allowlist the test signer and countersigner emails before creating a link");
  }
  if (o.proposal === "draft") {
    if ((await listOffers(o.draft.applicationId))[0]?.id !== o.id)
      throw new Error("A newer proposal revision exists. Open it and review the PDF before sending.");
    if (!o.uploadedAgreement) await privateUpload(`${o.id}/${built.digest}.pdf`, built.bytes);
    o = await saveOffer(
      {
        ...o,
        proposal: "sent",
        sentAt: new Date().toISOString(),
        documentPath: `${o.id}/${built.digest}.pdf`,
        documentDigest: built.digest,
      },
      "Signing link requested after PDF review",
    );
  }
  if (portal) {
    o = await portalSigning.startPortalSigning(await loadOffer(o.id));
    return opts.emailSigner ? {} : { link: portalSigning.signingUrl(o, "firm") };
  }
  const result = await beginSigning(o, reviewedDigest, opts);
  return result ? { link: result.url, expiresAt: result.expiresAt } : {};
}

/** In-portal signing needs no outside provider: just the company details and the template approval. */
export function portalBlockers() {
  const missing: string[] = [];
  if (legalEnv["BOLD_COMPANY_APPROVED"] !== "true") missing.push("Confirm the saved Bold company details (BOLD_COMPANY_APPROVED)");
  if (legalEnv["BOLD_TEMPLATE_APPROVED_VERSION"] !== TEMPLATE_VERSION)
    missing.push(`Approve template ${TEMPLATE_VERSION} (BOLD_TEMPLATE_APPROVED_VERSION)`);
  if (!legalEnv["BOLD_COUNTERSIGNER_USER_ID"]) missing.push("BOLD_COUNTERSIGNER_USER_ID");
  return missing;
}
/** A repeat click on the same displayed invitation reuses its dispatch receipt. */
export async function emailSigning(o: Offer, reviewedDigest: string, previousSend?: string) {
  if (!o.envelopeId) {
    if (!o.portalSigning) {
      await prepareCallSigning(o, reviewedDigest, { emailSigner: true });
      o = await loadOffer(o.id);
    }
    if (o.proposal !== "sent" || o.paused) throw new Error("This proposal is on hold.");
    return portalSigning.emailInvite(o, previousSend);
  }
  const creating = !o.envelopeId;
  if (creating) {
    await prepareCallSigning(o, reviewedDigest, { emailSigner: true });
    o = await loadOffer(o.id);
  }
  if (o.proposal !== "sent" || o.paused || !o.details || !o.firmRecipientId)
    throw new Error("Open the active signing agreement before emailing it.");
  if (o.signature !== "pending") throw new Error("The firm is no longer waiting to sign.");
  const email = o.details.signatoryEmail;
  if (o.annatureEmailedAt && previousSend !== o.annatureEmailedAt)
    return { offer: o, emailedTo: email };
  if (previousSend && previousSend !== o.annatureEmailedAt)
    throw new Error("The email history changed. Refresh this agreement.");

  const path = `/v1/recipients/${encodeURIComponent(o.firmRecipientId)}`;
  let signer = await annatureCall<SigningRecipient>(path);
  verifyEmailSigner(signer, o.firmRecipientId, email);
  // A brand-new envelope is "created" for a few seconds while Annature prepares it.
  for (let i = 0; signer.status === "created" && i < 6; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    signer = await annatureCall<SigningRecipient>(path);
    verifyEmailSigner(signer, o.firmRecipientId, email);
  }
  // Made with email switched on: Annature emails them itself as soon as it's ready.
  const emailsItself = signer.status === "created" && !signer.muted;
  if (signer.status !== "sent" && !emailsItself)
    throw new Error(`Annature shows this signer as ${signer.status}. Refresh signing status before emailing.`);
  const key = `signing-email:${o.id}:${o.firmRecipientId}:${previousSend ?? "first"}`;
  let claimed = await claimOperation(o, key, "signing_email");
  let acceptedAt: string | undefined;
  let retry = false;
  if (!claimed) {
    const { data, error } = await db.from("firm_offer_operations").select("state,result,created_at").eq("key", key).single();
    if (error) throw new Error(error.message);
    if (data.state === "succeeded") acceptedAt = data.result?.acceptedAt;
    // A try that never finished (cut off mid-way) shouldn't block forever: after
    // 2 minutes it can be tried again. Worst case the firm gets a second copy.
    const stuck = (data.state === "claimed" || data.state === "uncertain") &&
      Date.now() - Date.parse(data.created_at) > 2 * 60_000;
    if (data.state === "failed" || stuck) {
      const result = await db.from("firm_offer_operations").update({ state: "claimed" })
        .eq("key", key).eq("state", data.state).select("key").maybeSingle();
      if (result.error) throw new Error(result.error.message);
      claimed = !!result.data;
      retry = claimed;
    }
    // An earlier try never finished here, but Annature has email on and the
    // signer is out for signing, so Annature has emailed them. Record that.
    if (!claimed && !acceptedAt && !signer.muted && signer.status === "sent") {
      acceptedAt = new Date().toISOString();
      await finishOperation(key, "succeeded", { acceptedAt, recorded: "annature_email_on" });
    }
    if (!claimed && !acceptedAt)
      throw new Error("An email request is already on record. Check Annature’s email history before sending another.");
  }
  if (claimed) {
    let dispatchStarted = false;
    try {
      if (signer.muted) {
        const changed = await annatureCall<SigningRecipient>(path, "PUT", enableSignerEmail(signer));
        verifyEmailSigner(changed, o.firmRecipientId, email);
        if (changed.muted) throw new Error("Annature still has email switched off for this signer.");
      }
      // Email already on and nothing recorded here yet: the envelope was made with
      // email on, so Annature has emailed them already. Record it; don't send a second copy.
      const alreadyEmailed = !signer.muted && !creating && !previousSend && !retry;
      if (!alreadyEmailed && !emailsItself && (signer.muted || !creating)) {
        dispatchStarted = true;
        await annatureCall(path + "/resend-email", "POST", {});
      }
      acceptedAt = new Date().toISOString();
    } catch (error) {
      const rejected = error instanceof Error && /failed \(4\d\d\)/.test(error.message);
      await finishOperation(key, dispatchStarted && !rejected ? "uncertain" : "failed");
      throw error;
    }
    await finishOperation(key, "succeeded", { acceptedAt });
  }
  const latest = await loadOffer(o.id);
  if (latest.annatureEmailedAt !== previousSend) return { offer: latest, emailedTo: email };
  const offer = await saveOffer(
    { ...latest, annatureEmailedAt: acceptedAt },
    "Annature emailed the agreement",
    `Signing email accepted for ${email}.`,
  );
  return { offer, emailedTo: email };
}
export async function requestInvoice(o: Offer, block: 1 | 2, dueDate?: string) {
  if (o.uploadedAgreement) throw new Error("Payment terms are recorded in the uploaded agreement.");
  if (o.signature !== "executed") throw new Error("Both signatures must be complete");
  if (o.payments.some((p) => p.block === block && p.invoiceId)) return o;
  if (block === 2 && (o.draft.arrangement !== "split" || !dueDate))
    throw new Error("Verified fifth-show milestone required");
  const amount = pricing(o.draft.priceCents, o.draft.arrangement);
  let p = o.payments.find((p) => p.block === block);
  if (!p) {
    p = {
      id: randomUUID(),
      block,
      paymentProvider: "square",
      amountCents: amount.blockCents,
      status: "not_requested",
      dueDate: dueDate ?? new Date().toISOString().slice(0, 10),
    };
    o = await saveOffer({ ...o, payments: [...o.payments, p] }, `Block ${block} request prepared`);
  }
  const key = `invoice:${p.id}`;
  // Square retries are safe with persisted request identity and identical request bodies.
  await claimOperation(o, key, "invoice");
  // Replaying a claimed operation after a crash is safe here: every Square POST
  // uses the same persisted request id and immutable payload, including publish.
  try {
    const updated = await paymentAdapter(p.paymentProvider).create(o, p);
    o = await saveOffer(
      { ...o, payments: o.payments.map((x) => (x.id === p!.id ? updated : x)) },
      `Block ${block} invoice ready`,
    );
    await finishOperation(key, "succeeded");
    return o;
  } catch (error) {
    await finishOperation(key, "uncertain");
    throw error;
  }
}
export async function requestChange(o: Offer, note: string) {
  if (!note.trim() || note.length > 2000)
    throw new Error("Describe the requested change (up to 2,000 characters)");
  return saveOffer({ ...o, paused: true }, "Change requested", note);
}
export async function adminAction(
  o: Offer,
  action: string,
  userId: string,
  note?: string,
  digest?: string,
) {
  if (o.uploadedAgreement?.placements && o.signature === "not_started" &&
      (action === "signing_link" || action === "email_signing") &&
      userId !== legalEnv["BOLD_COUNTERSIGNER_USER_ID"])
    throw new Error("Peter must approve the signing fields before sharing this agreement.");
  if (action === "signing_link") return prepareCallSigning(o, digest ?? "");
  if (action === "email_signing") return emailSigning(o, digest ?? "", note);
  if (action === "signed" || action === "certificate") return downloadDocument(o, action);
  if (action === "send") {
    if (o.draft.workflow === "call_signing")
      throw new Error("Use Create signing link for this proposal");
    return approveSend(o);
  }
  if (action === "preview") return preview(o);
  if (action === "link") {
    if (o.draft.workflow === "call_signing")
      throw new Error("Use Create signing link for this proposal");
    if (o.proposal !== "sent") throw new Error("Send this offer first");
    return { link: workspaceLink(o) };
  }
  if (action === "countersign") {
    if (userId !== legalEnv["BOLD_COUNTERSIGNER_USER_ID"])
      throw new Error("Only the configured countersigner can sign for Bold");
    return signingLink(o, "peter");
  }
  if (action === "pause")
    return { offer: await saveOffer({ ...o, paused: true }, "Reminders paused") };
  if (action === "resume")
    return { offer: await saveOffer({ ...o, paused: false }, "Eligible reminders resumed") };
  if (action === "withdraw" || action === "revision") {
    if (o.signature === "executed" || o.signature === "awaiting_peter")
      throw new Error("Signed terms require a reviewed agreement-change process");
    if (o.signature === "pending" && !o.portalSigning) {
      if (!o.envelopeId)
        throw new Error("Resolve the uncertain envelope creation before withdrawing");
      const e = await annatureCall<Envelope>(`/v1/envelopes/${encodeURIComponent(o.envelopeId)}`);
      if (e.account_id !== (await boldAnnatureAccountId()) || e.metadata["offer_id"] !== o.id)
        throw new Error("Envelope identity mismatch");
      if (e.recipients.some((r) => r.status === "completed"))
        throw new Error("A party has signed; a reviewed agreement-change process is required");
      // Void first. If the provider response is lost, a retry retrieves the voided state.
      if (e.status !== "voided")
        await annatureCall(`/v1/envelopes/${encodeURIComponent(o.envelopeId)}/void`, "POST", {});
    }
    return {
      offer: await saveOffer(
        {
          ...o,
          proposal: action === "withdraw" ? "withdrawn" : "revision_requested",
          paused: true,
        },
        action === "withdraw" ? "Offer withdrawn" : "Revision requested",
        note,
      ),
    };
  }
  if (action === "onboarding") {
    if (o.signature !== "executed" || o.payments[0]?.status !== "paid")
      throw new Error("Complete signatures and payment first");
    return {
      offer: await saveOffer({ ...o, onboardingComplete: true }, "Onboarding call completed", note),
    };
  }
  throw new Error("Unsupported offer action");
}
export async function downloadDocument(o: Offer, kind: "preview" | "signed" | "certificate") {
  const path =
    kind === "signed" ? o.signedPath : kind === "certificate" ? o.certificatePath : o.documentPath;
  if (!path) throw new Error("Document is not available yet");
  return { pdf: await privateDownload(path), digest: o.documentDigest };
}
export async function activatePack(o: Offer, firmId: string) {
  if (!canActivate(o)) throw new Error("Signatures, payment and onboarding must be complete");
  const { data, error } = await db.rpc("activate_firm_offer_pack", {
    _offer_id: o.id,
    _firm_id: firmId,
  });
  if (error) throw new Error(error.message);
  await saveOffer(o, "Funded pack activated", `Verified firm record ${firmId}`);
  return data;
}
