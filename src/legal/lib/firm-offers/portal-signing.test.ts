import { expect, test } from "bun:test";
import { checkSubmission, portalFields, signedDate } from "./portal-signing";

const template = [
  { party: "firm", type: "signature", page: 15, x_coordinate: 103, y_coordinate: 250, width: 150, height: 18, required: true },
  { party: "firm", type: "date", page: 15, x_coordinate: 103, y_coordinate: 193, width: 150, height: 12, required: true },
  { party: "peter", type: "signature", page: 15, x_coordinate: 357, y_coordinate: 250, width: 150, height: 18, required: true },
  { id: "firm_full_name", party: "firm", type: "input", page: 15, x_coordinate: 108, y_coordinate: 240, width: 175, height: 15, required: true },
  { id: "firm_registration", party: "firm", type: "input", page: 15, x_coordinate: 108, y_coordinate: 300, width: 200, height: 15, required: true },
  { id: "bold_full_name", party: "peter", type: "input", page: 15, x_coordinate: 361, y_coordinate: 240, width: 175, height: 15, required: true },
];
const fields = portalFields(template);
const PNG = "data:image/png;base64,iVBORw0KGgo=";

test("each party only fills its own fields, with plain labels", () => {
  expect(fields.filter((f) => f.party === "firm").map((f) => `${f.label}:${f.type}`)).toEqual([
    "Signature:signature",
    "Date signed:date",
    "Full name:input",
    "ABN or ACN:input",
  ]);
  expect(fields.find((f) => f.key === "bold_full_name")?.party).toBe("peter");
  // Template fields without ids still get stable keys.
  expect(fields[0]!.key).toBe("field_0");
});

test("signing needs consent, a signature and the required details", () => {
  const ok = { firm_full_name: " Alex   Morgan ", firm_registration: "12 345 678 901" };
  expect(() => checkSubmission(fields, "firm", ok, { kind: "drawn", png: PNG }, false)).toThrow("agree to sign electronically");
  expect(() => checkSubmission(fields, "firm", ok, null, true)).toThrow("Add your signature");
  expect(() => checkSubmission(fields, "firm", { ...ok, firm_full_name: "" }, { kind: "drawn", png: PNG }, true)).toThrow("full name");
  expect(() => checkSubmission(fields, "firm", { ...ok, firm_registration: "123" }, { kind: "drawn", png: PNG }, true)).toThrow("ACN");
  expect(() => checkSubmission(fields, "firm", ok, { kind: "drawn", png: "data:image/svg+xml;base64,AAA" }, true)).toThrow();
  expect(checkSubmission(fields, "firm", ok, { kind: "typed", text: "Alex Morgan" }, true)).toEqual({
    firm_full_name: "Alex Morgan",
    firm_registration: "12 345 678 901",
  });
  // The firm can't fill Peter's fields.
  expect(checkSubmission(fields, "firm", { ...ok, bold_full_name: "Mallory" }, { kind: "drawn", png: PNG }, true)).not.toHaveProperty("bold_full_name");
});

test("dates are stamped in the firm's own zone", () => {
  // 2:30pm UTC on 16 Dec is 1:30am 17 Dec in Sydney, 10:30pm 16 Dec in Perth.
  expect(signedDate(new Date("2026-12-16T14:30:00Z"), "Australia/Sydney")).toBe("17/12/2026");
  expect(signedDate(new Date("2026-12-16T14:30:00Z"), "Australia/Perth")).toBe("16/12/2026");
});
