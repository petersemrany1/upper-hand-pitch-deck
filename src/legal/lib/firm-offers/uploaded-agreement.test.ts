import { expect, test } from "bun:test";
import { detectPageFields } from "./detect-agreement-fields";
import { PDFDocument, degrees } from "pdf-lib";
import { offerDraftSchema, preparedFirmDetails } from "./model";
import { prepareUploadedAgreement } from "./uploaded-agreement.server";
import {
  reassignFields,
  applyApprovedRoles,
  signingIssue,
  type Placement,
  type FieldName,
} from "./uploaded-agreement";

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
const parties = { firm: "Example Legal", signer: "Jane Example" };
test("each document is mapped from its own layout and prefilled names are skipped", () => {
  const box = (text: string, x: number, y: number) => ({
    text,
    x,
    y,
    w: 0.22,
    h: 0.012,
  });
  for (const swap of [false, true]) {
    const left = swap ? "Client" : "Agency",
      right = swap ? "Agency" : "Client";
    const boxes = [
      box("Signed on behalf of the " + left, 0.1, 0.25),
      box("Signed on behalf of the " + right, 0.55, 0.25),
      box("Signature: __________", 0.1, 0.3),
      box("Signature: __________", 0.55, 0.3),
      box("Full name: Already Printed", 0.1, 0.35),
      box("Date: _________", 0.55, 0.37),
    ];
    const fields = detectPageFields(boxes, [], 4, parties);
    expect(fields.map((p) => [p.field, p.party, p.page])).toEqual([
      ["firm_signature", swap ? "firm" : "peter", 4],
      ["firm_signature", swap ? "peter" : "firm", 4],
      ["firm_date", swap ? "peter" : "firm", 4],
    ]);
    expect(signingIssue(fields)).toBe("");
    const repeated = [...fields, { ...fields[0], page: 1, id: "again" }];
    expect(signingIssue(repeated)).toBe("");
    expect(
      signingIssue([{ ...fields[0], party: "unassigned" }, ...fields.slice(1)]),
    ).toContain("Choose who");
  }
});
test("an agreement date with no named signer stays for review", () => {
  const date = detectPageFields(
    [{ text: "Effective Date: __________", x: 0.1, y: 0.2, w: 0.3, h: 0.02 }],
    [],
    1,
    parties,
  );
  expect(date[0]).toMatchObject({
    field: "agreement_date",
    party: "unassigned",
  });
  expect(signingIssue([])).toContain("signature for the client");
});
test("manual fields use the reviewed PDF bytes and the displayed top-left location", async () => {
  const file = await fixture();
  const placements: Placement[] = (
    ["firm_signature", "firm_date", "bold_signature"] as FieldName[]
  ).map((field, i) => ({
    field,
    page: 1,
    x: 0.1,
    y: 0.08 * i + 0.1,
  }));
  const built = await prepareUploadedAgreement({ ...file, placements });
  expect(built.pages).toBe(1);
  expect(Buffer.from(built.bytes).toString("base64")).toBe(file.base64);
  expect(built.fields[0]).toMatchObject({
    party: "firm",
    type: "signature",
    page: 1,
    x_coordinate: 60,
    y_coordinate: 720,
  });
  expect(
    (await prepareUploadedAgreement({ ...file, placements: [] })).fields,
  ).toEqual([]);
  await expect(
    prepareUploadedAgreement({
      ...file,
      placements: placements.map((p) => ({ ...p, y: 0 })),
    }),
  ).rejects.toThrow("overlapping");
  await expect(
    prepareUploadedAgreement({ ...(await fixture(true)), placements }),
  ).rejects.toThrow("rotated");
  await expect(
    prepareUploadedAgreement({
      ...file,
      placements: placements.map((p) => ({ ...p, page: 3 })),
    }),
  ).rejects.toThrow("missing page");
  await expect(
    prepareUploadedAgreement({
      ...file,
      placements: [],
      base64: "bm90IGEgUERG",
    }),
  ).rejects.toThrow("Choose a PDF");
});

test("matching fields can reuse an approved signer without copying someone else's details", () => {
  const found: Placement[] = [
    {
      id: "page-1-field-1",
      page: 1,
      x: 0.2,
      y: 0.2,
      field: "agreement_date",
      party: "unassigned",
    },
  ];
  expect(
    applyApprovedRoles(found, [
      { id: found[0].id, field: "agreement_date", party: "peter" },
    ]),
  ).toEqual([{ ...found[0], party: "peter" }]);
  expect(
    applyApprovedRoles(found, [
      { id: found[0].id, field: "firm_signature", party: "firm" },
    ]),
  ).toEqual(found);
});
test("respects PDF form boxes and recognises a separate blank line", () => {
  const caption = {
    text: "Signature of Client",
    x: 0.1,
    y: 0.34,
    w: 0.15,
    h: 0.012,
  };
  const rule = {
    text: "__________________",
    x: 0.1,
    y: 0.32,
    w: 0.32,
    h: 0.012,
  };
  const [field] = detectPageFields([rule, caption], [], 2, parties);
  expect(field).toMatchObject({
    field: "firm_signature",
    party: "firm",
    page: 2,
    x: 0.1,
  });
  expect(field.y).toBeLessThan(rule.y);
  const filled = {
    text: "clientSignature",
    x: field.x,
    y: field.y,
    w: field.w!,
    h: field.h!,
    signature: true,
    occupied: true,
  };
  expect(detectPageFields([rule, caption], [filled], 2, parties)).toEqual([]);
});

test("changing a signer updates just that box in the signing document and leaves the original draft intact", async () => {
  const placements: Placement[] = [
    {
      id: "left",
      field: "firm_signature",
      party: "peter",
      page: 1,
      x: 0.1,
      y: 0.2,
    },
    {
      id: "right",
      field: "firm_signature",
      party: "firm",
      page: 1,
      x: 0.56,
      y: 0.2,
    },
    { field: "firm_date", page: 1, x: 0.56, y: 0.4 },
  ];
  const changes = [
    { id: "left", party: "firm" },
    { id: "right", party: "peter" },
    { id: "firm_date", party: "peter" },
  ] as const;
  const edited = reassignFields(placements, [...changes]);
  const file = await fixture();
  const after = await prepareUploadedAgreement({ ...file, placements: edited });
  expect(after.fields.map((f) => [f.id, f.party, f.x_coordinate])).toEqual([
    ["left", "firm", 60],
    ["right", "peter", 336],
    ["firm_date", "peter", 336],
  ]);
  expect(signingIssue(edited)).toBe("");
  expect(placements[0].party).toBe("peter");
  expect(placements[2].party).toBeUndefined();
  expect(after.bytes.toString("base64")).toBe(file.base64);
  expect(() =>
    reassignFields(edited, [{ id: "missing", party: "peter" }]),
  ).toThrow("fields have changed");
  expect(() => reassignFields(edited, [changes[0], changes[0]])).toThrow(
    "fields have changed",
  );
});
