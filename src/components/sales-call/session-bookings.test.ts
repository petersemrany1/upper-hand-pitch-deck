import { expect, test } from "bun:test";
import { paidSessionBookings } from "./session-bookings";

test("the booking counter credits the booking rep once, within the paid session window", async () => {
  const start = "2026-12-01T00:00:00Z";
  const paid = "booked_deposit_paid";
  const row = (lead: string, owner: string, status = paid, at = start) => ({
    lead_id: lead,
    booking_rep_id: owner,
    "meta_leads.status": status,
    "meta_leads.deposit_paid_at": at,
  });
  const appointments = [
    row("a", "nina"),
    row("b", "nina"),
    row("c", "nina"),
    row("a", "nina"),
    row("shared-lead", "bec"),
    row("another", "bec"),
    row("unpaid", "nina", "new"),
    row("old", "nina", paid, "2026-11-30"),
  ];
  const db = {
    from(table: string) {
      expect(table).toBe("clinic_appointments");
      let rows = [...appointments];
      const q = {
        select: (columns: string) => {
          expect(columns).toContain("!inner");
          return q;
        },
        eq: (key: keyof (typeof rows)[number], value: string) => {
          rows = rows.filter((r) => r[key] === value);
          return q;
        },
        gte: (key: keyof (typeof rows)[number], value: string) => {
          rows = rows.filter((r) => r[key] >= value);
          return q;
        },
        order: () => q,
        range: (a: number, b: number) =>
          Promise.resolve({ data: rows.slice(a, b + 1), error: null }),
      };
      return q;
    },
  };
  expect(await paidSessionBookings(db as never, "nina", start)).toBe(3);
  expect(await paidSessionBookings(db as never, "bec", start)).toBe(2);
});
