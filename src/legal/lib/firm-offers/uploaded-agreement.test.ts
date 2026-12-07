import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { PDFDocument, degrees } from "pdf-lib";
import { offerDraftSchema, preparedFirmDetails } from "./model";
import { prepareUploadedAgreement } from "./uploaded-agreement.server";
import { neededFields, type Placement } from "./uploaded-agreement";

async function fixture(rotated = false) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([600, 800]);
  page.drawText("Negotiated agreement for a fictional firm.");
  if (rotated) page.setRotation(degrees(90));
  return {
    name: "QA revised agreement.pdf",
    base64: Buffer.from(await pdf.save()).toString("base64"),
    placements: null,
  };
}
test("uploaded pricing is taken exclusively from the agreement", () => {
  const draft = offerDraftSchema.parse({
    workflow: "call_signing",
    documentSource: "uploaded",
    applicationId: crypto.randomUUID(),
    firmName: "Example firm",
    contactName: "Example Signer",
    email: "client@example.invalid",
    mobile: "",
    priceCents: null,
    arrangement: null,
  });
  expect(preparedFirmDetails(draft).signatoryEmail).toBe(
    "client@example.invalid",
  );
  expect(
    offerDraftSchema.safeParse({ ...draft, documentSource: undefined }).success,
  ).toBe(false);
  expect(
    offerDraftSchema.safeParse({ ...draft, priceCents: 185000 }).success,
  ).toBe(false);
});
test("automatic signing page adds client and countersigner boxes after the original terms", async () => {
  const uploaded = await fixture();
  for (const collect of [false, true]) {
    const built = await prepareUploadedAgreement(uploaded, collect);
    expect(built.pages).toBe(2);
    expect((await PDFDocument.load(built.bytes)).getPageCount()).toBe(2);
    expect(built.fields.map((f) => f.id).sort()).toEqual(
      neededFields(collect).sort(),
    );
    expect(
      built.fields.every(
        (f) => f.page === 2 && f.required && f.y_coordinate - f.height > 0,
      ),
    ).toBe(true);
    expect(
      built.fields.filter((f) => f.type === "signature").map((f) => f.party),
    ).toEqual(["firm", "peter"]);
    expect(createHash("sha256").update(built.bytes).digest("hex")).toBe(
      built.digest,
    );
  }
});
test("manual fields use the reviewed PDF bytes and the displayed top-left location", async () => {
  const file = await fixture();
  const placements: Placement[] = neededFields(false).map((field, i) => ({
    field,
    page: 1,
    x: 0.1,
    y: 0.08 * i + 0.1,
  }));
  const built = await prepareUploadedAgreement({ ...file, placements }, false);
  expect(built.pages).toBe(1);
  expect(Buffer.from(built.bytes).toString("base64")).toBe(file.base64);
  expect(built.fields[0]).toMatchObject({
    party: "firm",
    type: "signature",
    page: 1,
    x_coordinate: 60,
    y_coordinate: 720,
  });
  await expect(
    prepareUploadedAgreement({ ...file, placements: [] }, false),
  ).rejects.toThrow("each required");
  await expect(
    prepareUploadedAgreement(
      { ...file, placements: placements.map((p) => ({ ...p, y: 0 })) },
      false,
    ),
  ).rejects.toThrow("overlapping");
  await expect(
    prepareUploadedAgreement({ ...(await fixture(true)), placements }, false),
  ).rejects.toThrow("rotated");
  await expect(
    prepareUploadedAgreement(
      { ...file, placements: placements.map((p) => ({ ...p, page: 3 })) },
      false,
    ),
  ).rejects.toThrow("missing page");
  await expect(
    prepareUploadedAgreement({ ...file, base64: "bm90IGEgUERG" }, false),
  ).rejects.toThrow("Choose a PDF");
});
