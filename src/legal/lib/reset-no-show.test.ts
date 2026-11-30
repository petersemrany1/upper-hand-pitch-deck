import { beforeEach, describe, expect, mock, test } from "bun:test";

// A tiny in-memory stand-in for the two tables the reset touches.
type Row = Record<string, unknown>;
let appointments: Row[] = [];
let notes: Row[] = [];
function table(name: string) {
  const rows = () => (name === "firm_appointments" ? appointments : notes);
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  const q: Record<string, unknown> = {
    select: () => q,
    limit: () => q,
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    is: (k: string, v: unknown) => (filters.push((r) => (r[k] ?? null) === v), q),
    update: (p: Row) => ((patch = p), q),
    insert: (r: Row) => (notes.push(r), Promise.resolve({ error: null })),
    maybeSingle: () => {
      const hit = rows().find((r) => filters.every((f) => f(r)));
      return Promise.resolve({ data: hit ? { ...hit } : null, error: null });
    },
    then: (resolve: (v: unknown) => void) => {
      const hit = rows().filter((r) => filters.every((f) => f(r)));
      if (patch) hit.forEach((r) => Object.assign(r, patch));
      resolve({ data: hit.map((r) => ({ id: r.id })), error: null });
    },
  };
  return q;
}
mock.module("@/legal/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: table } }));

const { resetNoShow } = await import("./firm-portal.server");
const admin = { isAdmin: true, firmId: null };
const base = { id: "a1", firm_id: "f1", lead_id: "l1", appointment_date: "2026-11-30", appointment_time: "10:00am",
  conflict_status: "clear", chase_status: null, client_name: "Bruce", client_phone: null, stripe_refund_id: null, location_id: null };

describe("Reset no-show", () => {
  beforeEach(() => {
    appointments = [{ ...base, status: "booked", outcome: "noshow", consult_summary: "Didn't turn up" }];
    notes = [];
  });
  test("puts a no-show back to upcoming and keeps the firm's note as a note", async () => {
    await resetNoShow("a1", { note: "Client attended, firm wasn't ready" }, admin);
    expect(appointments[0]).toMatchObject({ outcome: null, consult_summary: null, status: "booked" });
    expect(String(notes[0]?.body)).toContain("Client attended, firm wasn't ready");
    expect(String(notes[0]?.body)).toContain("Didn't turn up");
    expect(notes[0]).toMatchObject({ author_type: "admin", firm_id: "f1" });
  });
  test("firms can't reset", async () => {
    await expect(resetNoShow("a1", {}, { isAdmin: false, firmId: "f1" })).rejects.toThrow("Admins only");
    expect(appointments[0]?.outcome).toBe("noshow");
  });
  test("only no-shows can be reset", async () => {
    appointments[0]!.outcome = "show";
    await expect(resetNoShow("a1", {}, admin)).rejects.toThrow("Only a no-show");
  });
  test("refuses when the client was already rebooked from this no-show", async () => {
    appointments.push({ ...base, id: "a2", status: "booked", outcome: null, rebooked_from: "a1" });
    await expect(resetNoShow("a1", {}, admin)).rejects.toThrow("already has a new appointment");
    expect(appointments[0]?.outcome).toBe("noshow");
  });
  test("legacy no_show status goes back to booked", async () => {
    appointments[0] = { ...base, status: "no_show", outcome: null, consult_summary: null };
    await resetNoShow("a1", {}, admin);
    expect(appointments[0]).toMatchObject({ status: "booked", outcome: null });
  });
});
