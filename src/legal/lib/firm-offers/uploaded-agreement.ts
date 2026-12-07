import { z } from "zod";
export const MAX_AGREEMENT_BYTES = 50 * 1024 * 1024;
export const agreementFields = {
  firm_signature: ["Client signature", "firm", "signature", 0.28, 0.04],
  firm_full_name: ["Client full name", "firm", "input", 0.29, 0.025],
  firm_position: ["Client position", "firm", "input", 0.29, 0.025],
  firm_date: ["Client date signed", "firm", "date", 0.2, 0.025],
  bold_signature: ["BOLD signature", "peter", "signature", 0.28, 0.04],
  bold_full_name: ["BOLD full name", "peter", "input", 0.29, 0.025],
  bold_date: ["BOLD date signed", "peter", "date", 0.2, 0.025],
  firm_legal_name: ["Firm legal name", "firm", "input", 0.44, 0.025],
  firm_registration: ["ABN or ACN", "firm", "input", 0.3, 0.025],
  firm_address: ["Registered address", "firm", "input", 0.52, 0.035],
} as const;
export type FieldName = keyof typeof agreementFields;
export function neededFields(firmCompletes: boolean) {
  return (Object.keys(agreementFields) as FieldName[]).slice(
    0,
    firmCompletes ? 10 : 7,
  );
}
export const placementSchema = z
  .object({
    field: z.enum(Object.keys(agreementFields) as [FieldName, ...FieldName[]]),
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
    // A null placement list requests a prepared signing page after the uploaded terms.
    placements: z.array(placementSchema).max(10).nullable(),
  })
  .strict();
export type AgreementUpload = z.infer<typeof agreementUploadSchema>;
