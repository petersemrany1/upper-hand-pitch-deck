import { createHash } from "node:crypto";
import { PDFDocument, PDFName } from "pdf-lib";
import {
  MAX_AGREEMENT_BYTES,
  agreementFields,
  fieldWidth,
  fieldHeight,
  fieldParty,
  type AgreementUpload,
  type FieldName,
  type Placement,
} from "./uploaded-agreement";
import type { SigningField } from "./documents.server";

function signingField(
  key: FieldName,
  page: number,
  x: number,
  y: number,
  width: number,
  height: number,
): SigningField {
  const [, party, type] = agreementFields[key];
  return {
    id: key,
    party,
    type,
    page,
    x_coordinate: Math.round(x),
    y_coordinate: Math.round(y),
    width: Math.floor(width),
    height: Math.floor(height),
    required: true,
    ...(type !== "signature" ? { font_size: 10, font_type: "helvetica" } : {}),
    ...(type === "date" ? { date_format: "DD/MM/YYYY" } : {}),
  };
}
function mappedFields(pdf: PDFDocument, placements: Placement[]) {
  const ids = placements.map((p) => p.id ?? p.field);
  if (new Set(ids).size !== ids.length)
    throw new Error("Signing fields must have unique identifiers.");
  for (const [i, p] of placements.entries()) {
    const w = fieldWidth(p),
      h = fieldHeight(p);
    for (const other of placements.slice(0, i)) {
      if (other.page !== p.page) continue;
      const ow = fieldWidth(other),
        oh = fieldHeight(other);
      if (
        p.x < other.x + ow &&
        other.x < p.x + w &&
        p.y < other.y + oh &&
        other.y < p.y + h
      )
        throw new Error(
          `Move the overlapping fields: ${agreementFields[p.field][0]} and ${agreementFields[other.field][0]}.`,
        );
    }
  }
  return placements.map((p) => {
    const page = pdf.getPages()[p.page - 1];
    if (!page) throw new Error("A signing field is on a missing page.");
    const crop = page.getCropBox(),
      media = page.getMediaBox();
    if (
      page.getRotation().angle % 360 ||
      crop.x ||
      crop.y ||
      crop.width !== media.width ||
      crop.height !== media.height
    )
      throw new Error(
        "This PDF has rotated or cropped pages. Export it with standard page orientation before placing signing fields.",
      );
    const w = fieldWidth(p),
      h = fieldHeight(p);
    if (p.x + w > 1.00001 || p.y + h > 1.00001)
      throw new Error("Move the signing field inside the page.");
    return {
      ...signingField(
        p.field,
        p.page,
        p.x * crop.width,
        (1 - p.y) * crop.height,
        w * crop.width,
        h * crop.height,
      ),
      id: p.id ?? p.field,
      party: fieldParty(p),
    };
  });
}
export async function prepareUploadedAgreement(upload: AgreementUpload) {
  const source = Buffer.from(upload.base64, "base64");
  if (
    !source.length ||
    source.length > MAX_AGREEMENT_BYTES ||
    !source.subarray(0, 1024).includes(Buffer.from("%PDF-"))
  )
    throw new Error("Choose a PDF up to 50 MB.");
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(source, { updateMetadata: false });
  } catch {
    throw new Error(
      "The PDF could not be opened. Upload a readable, unlocked PDF.",
    );
  }
  if (!pdf.getPageCount()) throw new Error("The agreement has no pages.");
  if (
    pdf
      .getForm()
      .getFields()
      .some(
        (f) =>
          f.acroField.dict.get(PDFName.of("FT")) === PDFName.of("Sig") &&
          f.acroField.dict.has(PDFName.of("V")),
      )
  )
    throw new Error(
      "This PDF already contains a digital signature. Upload the unsigned revised agreement.",
    );
  if (!Array.isArray(upload.placements))
    throw new Error("Review the signing fields on the original PDF.");
  const fields = mappedFields(pdf, upload.placements);
  return {
    bytes: source,
    fields,
    pages: pdf.getPageCount(),
    digest: createHash("sha256").update(source).digest("hex"),
  };
}
