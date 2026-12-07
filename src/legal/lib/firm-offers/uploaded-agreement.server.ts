import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts, rgb, PDFName } from "pdf-lib";
import {
  MAX_AGREEMENT_BYTES,
  agreementFields,
  neededFields,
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
function mappedFields(
  pdf: PDFDocument,
  placements: Placement[],
  needed: FieldName[],
) {
  if (
    placements.length !== needed.length ||
    !needed.every((k) => placements.some((p) => p.field === k))
  )
    throw new Error("Place each required signing field before saving.");
  for (const [i, p] of placements.entries()) {
    const [, , , w, h] = agreementFields[p.field];
    for (const other of placements.slice(0, i)) {
      if (other.page !== p.page) continue;
      const [, , , ow, oh] = agreementFields[other.field];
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
        "This PDF has rotated or cropped pages. Choose Add a signing page, or export the PDF with standard page orientation.",
      );
    const [, , , w, h] = agreementFields[p.field];
    if (p.x + w > 1.00001 || p.y + h > 1.00001)
      throw new Error("Move the signing field inside the page.");
    return signingField(
      p.field,
      p.page,
      p.x * crop.width,
      (1 - p.y) * crop.height,
      w * crop.width,
      h * crop.height,
    );
  });
}
export async function prepareUploadedAgreement(
  upload: AgreementUpload,
  firmCompletes: boolean,
) {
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
  const needed = neededFields(firmCompletes);
  let bytes: Uint8Array = source;
  let fields: SigningField[];
  if (upload.placements !== null) {
    fields = mappedFields(pdf, upload.placements, needed);
  } else {
    // Copy the incoming pages without rewriting their contents. Use an unsigned agreement for execution.
    const page = pdf.addPage([595, 842]);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const label = (
      text: string,
      x: number,
      y: number,
      size = 10,
      strong = false,
    ) =>
      page.drawText(text, {
        x,
        y,
        size,
        font: strong ? bold : font,
        color: rgb(0.13, 0.16, 0.21),
      });
    label("Agreement signatures", 46, 776, 23, true);
    label("Client", 46, 720, 15, true);
    const fieldsOnPage: SigningField[] = [];
    const row = (key: FieldName, y: number) => {
      label(agreementFields[key][0], 46, y);
      const height = agreementFields[key][2] === "signature" ? 34 : 18;
      const top = y + 15;
      fieldsOnPage.push(
        signingField(key, pdf.getPageCount(), 199, top, 335, height),
      );
      page.drawLine({
        start: { x: 198, y: top - height - 2 },
        end: { x: 537, y: top - height - 2 },
        thickness: 0.6,
        color: rgb(0.65, 0.68, 0.72),
      });
    };
    let y = 669;
    for (const key of needed.filter((k) => agreementFields[k][1] === "firm")) {
      row(key, y);
      y -= 51;
    }
    label("BOLD", 46, y - 6, 15, true);
    y -= 57;
    for (const key of needed.filter((k) => agreementFields[k][1] === "peter")) {
      row(key, y);
      y -= 51;
    }
    fields = fieldsOnPage;
    bytes = await pdf.save();
  }
  return {
    bytes,
    fields,
    pages: pdf.getPageCount(),
    digest: createHash("sha256").update(bytes).digest("hex"),
  };
}
