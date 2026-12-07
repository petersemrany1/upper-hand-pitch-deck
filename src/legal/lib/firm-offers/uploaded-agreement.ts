import { z } from "zod";
export const MAX_AGREEMENT_BYTES = 50 * 1024 * 1024;
export const agreementFields = {
  firm_signature: ["Signature", "firm", "signature", 0.28, 0.04],
  firm_full_name: ["Full name", "firm", "input", 0.29, 0.025],
  firm_position: ["Position", "firm", "input", 0.29, 0.025],
  firm_date: ["Date signed", "firm", "date", 0.2, 0.025],
  bold_signature: ["Signature", "peter", "signature", 0.28, 0.04],
  bold_full_name: ["Full name", "peter", "input", 0.29, 0.025],
  bold_date: ["Date signed", "peter", "date", 0.2, 0.025],
  firm_legal_name: ["Firm legal name", "firm", "input", 0.44, 0.025],
  firm_registration: ["ABN or ACN", "firm", "input", 0.3, 0.025],
  firm_address: ["Registered address", "firm", "input", 0.52, 0.035],
  firm_email: ["Firm email", "firm", "input", 0.34, 0.024],
  agreement_date: ["Agreement date", "peter", "input", 0.22, 0.024],
  initials: ["Initials", "firm", "input", 0.1, 0.024],
  other_text: ["Text", "firm", "input", 0.25, 0.024],
} as const;
export type FieldName = keyof typeof agreementFields;
export const placementSchema = z
  .object({
    field: z.enum(Object.keys(agreementFields) as [FieldName, ...FieldName[]]),
    id: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,80}$/)
      .optional(),
    party: z.enum(["firm", "peter", "unassigned"]).optional(),
    w: z.number().min(0.008).max(1).optional(),
    h: z.number().min(0.005).max(1).optional(),
    page: z.number().int().positive(),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  })
  .strict();
export type Placement = z.infer<typeof placementSchema>;
export const agreementUploadSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    base64: z
      .string()
      .min(8)
      .max(4 * Math.ceil(MAX_AGREEMENT_BYTES / 3)),
    placements: z.array(placementSchema).max(250),
    layoutKey: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    reviewPages: z.array(z.number().int().positive()).max(500).optional(),
  })
  .strict();
export type AgreementUpload = z.infer<typeof agreementUploadSchema>;

export const fieldParty = (p: Placement) =>
  p.party ?? agreementFields[p.field][1];
export const fieldWidth = (p: Placement) => p.w ?? agreementFields[p.field][3];
export const fieldHeight = (p: Placement) => p.h ?? agreementFields[p.field][4];
export function signingIssue(fields: Placement[]): string {
  if (fields.some((p) => fieldParty(p) === "unassigned"))
    return "Choose who completes each highlighted field before sending.";
  for (const party of ["firm", "peter"]) {
    if (
      !fields.some(
        (p) =>
          fieldParty(p) === party &&
          agreementFields[p.field][2] === "signature",
      )
    )
      return "Place a signature for the client and a signature for Peter before sending.";
  }
  return "";
}

export function applyApprovedRoles(
  found: Placement[],
  approved: Pick<Placement, "id" | "field" | "party">[],
) {
  return found.map((field) => {
    const match = approved.find(
      (p) => p.id === field.id && p.field === field.field,
    );
    return match?.party === "firm" || match?.party === "peter"
      ? { ...field, party: match.party }
      : field;
  });
}

export type SigningParty = NonNullable<Placement["party"]>;
export const signerChangeSchema = z
  .object({
    id: z.string().min(1).max(80),
    party: z.enum(["firm", "peter", "unassigned"]),
  })
  .strict();
export type SignerChange = z.infer<typeof signerChangeSchema>;
export const fieldId = (field: Placement) => field.id ?? field.field;

export function reassignFields(
  fields: Placement[],
  changes: SignerChange[],
): Placement[] {
  const byId = new Map(changes.map((change) => [change.id, change.party]));
  if (
    byId.size !== changes.length ||
    changes.some(
      (change) => !fields.some((field) => fieldId(field) === change.id),
    )
  )
    throw new Error(
      "The signing fields have changed. Reopen the draft to review them.",
    );
  return fields.map((field) => {
    const party = byId.get(fieldId(field));
    return party && party !== fieldParty(field) ? { ...field, party } : field;
  });
}
