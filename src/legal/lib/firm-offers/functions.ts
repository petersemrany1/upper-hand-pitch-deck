// Ported from the Legal app (family-law-floater/src/lib/firm-offers/functions.ts). Re-run the port script to refresh.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { offerDraftSchema, type OfferDraft } from "./model";
import { agreementUploadSchema, reassignFields, signerChangeSchema, type SignerChange, type AgreementUpload } from "./uploaded-agreement";
type Context = { supabase: { rpc: (name: string) => Promise<{ data: unknown }> }; userId: string };
async function admin(ctx: unknown) {
  const c = ctx as Context;
  if (!c.userId || (await c.supabase.rpc("is_admin_user")).data !== true)
    throw new Error("Admins only");
  return c.userId;
}
export const offerWorkspaceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { applicationId: string }) =>
    z.object({ applicationId: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    await admin(context);
    const { listOffers, db } = await import("./store.server");
    const { configurationBlockers } = await import("./providers.server");
    const { portalBlockers } = await import("./service.server");
    const firms = await db.from("firms").select("id,firm_name").order("firm_name");
    if (firms.error) throw new Error(firms.error.message);
    const offers = await listOffers(data.applicationId);
    const delivery = offers.length
      ? await db
          .from("firm_offer_outbox")
          .select("offer_id,step,channel,state,updated_at")
          .in(
            "offer_id",
            offers.map((o) => o.id),
          )
          .order("created_at", { ascending: false })
          .limit(200)
      : { data: [], error: null };
    if (delivery.error) throw new Error(delivery.error.message);
    return {
      delivery: delivery.data as {
        offer_id: string;
        step: string;
        channel: string;
        state: string;
        updated_at: string;
      }[],
      offers,
      blockers: portalBlockers(),
      legacyBlockers: configurationBlockers(),
      firms: firms.data as { id: string; firm_name: string }[],
    };
  });
export const approvedAgreementRolesFn = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((key: string) => z.string().regex(/^[a-f0-9]{64}$/).parse(key))
  .handler(async ({data,context}) => {
    await admin(context);
    const { db } = await import("./store.server");
    const result = await db.from("firm_offers")
      .select("placements:snapshot->uploadedAgreement->placements")
      .eq("snapshot->uploadedAgreement->>layoutKey",data)
      .eq("snapshot->>proposal","sent")
      .not("snapshot->>envelopeId","is",null)
      .order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(result.error) throw new Error("Earlier signing field choices could not be loaded.");
    const fields = (result.data?.placements ?? []) as unknown as import("./uploaded-agreement").Placement[];
    return fields.filter(p => p.id && (p.party === "firm" || p.party === "peter"))
      .map(p => ({id:p.id!,field:p.field,party:p.party!}));
  });
export const saveAgreementSignersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { offerId: string; changes: SignerChange[] }) =>
    z.object({ offerId: z.string().uuid(), changes: z.array(signerChangeSchema).min(1).max(250) }).parse(input))
  .handler(async ({ data, context }) => {
    await admin(context);
    const { loadOffer, createDraft } = await import("./store.server");
    const source = await loadOffer(data.offerId);
    const agreement = source.uploadedAgreement;
    if (source.proposal !== "draft" || source.signature !== "not_started" || !agreement?.placements)
      throw new Error("Only an unsigned agreement draft can be changed.");
    const placements = reassignFields(agreement.placements, data.changes);
    const { pdf } = await (await import("./service.server")).preview(source);
    const updated = await createDraft(source.draft, {
      name: agreement.name, base64: pdf, placements, layoutKey: agreement.layoutKey, reviewPages: agreement.reviewPages,
    }, source.id);
    return { offerId: updated.id, digest: updated.documentDigest! };
  });
export const saveOfferDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: OfferDraft) => offerDraftSchema.parse(data))
  .handler(async ({ data, context }) => {
    await admin(context);
    const offer = await (await import("./store.server")).createDraft(data);
    return { offer, ...(await (await import("./service.server")).preview(offer)) };
  });
export const uploadOfferDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { draft: OfferDraft; upload: AgreementUpload }) =>
    z.object({ draft: offerDraftSchema, upload: agreementUploadSchema }).parse(data))
  .handler(async ({ data, context }) => {
    await admin(context);
    const offer = await (await import("./store.server")).createDraft(data.draft, data.upload);
    return { offer, ...(await (await import("./service.server")).preview(offer)) };
  });
export const offerActionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (data: { offerId: string; action: string; note?: string; firmId?: string; digest?: string }) =>
      z
        .object({
          offerId: z.string().uuid(),
          action: z.enum([
            "preview",
            "signing_link",
            "email_signing",
            "signed",
            "certificate",
            "send",
            "link",
            "pause",
            "resume",
            "revision",
            "withdraw",
            "countersign",
            "onboarding",
            "activate",
            "reconcile",
          ]),
          digest: z
            .string()
            .regex(/^[a-f0-9]{64}$/)
            .optional(),
          note: z.string().max(2000).optional(),
          firmId: z.string().uuid().optional(),
        })
        .parse(data),
  )
  .handler(async ({ data, context }) => {
    const userId = await admin(context);
    const { loadOffer } = await import("./store.server");
    const o = await loadOffer(data.offerId);
    const service = await import("./service.server");
    if (data.action === "activate") {
      if (!data.firmId)
        throw new Error("Select the verified firm record before activating its pack");
      return { packId: await service.activatePack(o, data.firmId) };
    }
    if (data.action === "reconcile") {
      const { reconcileOffer } = await import("./worker.server");
      return { offer: await reconcileOffer(o.id, true) };
    }
    return service.adminAction(o, data.action, userId, data.note, data.digest);
  });
