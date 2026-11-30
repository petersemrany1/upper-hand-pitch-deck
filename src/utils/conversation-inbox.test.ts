import { expect, test } from "bun:test";
import { readInbox } from "./conversation-inbox.server";

function fixture(all: boolean) {
  const t = "2026-11-30T00:00:00Z";
  const data: Record<string, any[]> = {
    sales_reps: [
      {
        id: "r",
        email: "me@example.test",
        is_active: true,
        allowed_tabs: ["phone"],
      },
    ],
    sms_threads: [{ id: "hair", phone: "0400000001", last_message_at: t }],
    sms_messages: [
      { thread_id: "hair", sender_user_id: "me", direction: "outbound" },
    ],
    call_records: [],
    meta_leads: [],
    clinic_appointments: [],
    legal_firm_application_messages: [
      {
        id: "out",
        application_id: "firm",
        direction: "outbound",
        created_by: "me",
      },
      {
        id: "in",
        application_id: "firm",
        source_sms_id: "copy",
        twilio_sid: "SM123",
      },
    ],
    legal_firm_conversation_overview: [
      { application_id: "firm", preview: "Firm reply", last_activity_at: t },
    ],
    legal_firm_applications: [
      {
        id: "firm",
        first_name: "Test",
        firm_name: "Example Law",
        phone: "0400000001",
      },
    ],
    legal_firm_application_calls: [],
    legal_call_records: [],
    legal_sms_threads: [
      { id: "orphan", phone: "0400000001" },
      { id: "clientThread", lead_id: "client", phone: "0400000002" },
    ],
    legal_client_leads: [
      { id: "client", first_name: "Client", phone: "0400000002" },
    ],
    legal_sms_messages: [
      {
        id: "copy",
        thread_id: "orphan",
        twilio_sid: "SM123",
        direction: "inbound",
        created_at: t,
      },
      {
        id: "auto",
        thread_id: "clientThread",
        direction: "outbound",
        created_at: t,
        body: "Reminder",
      },
    ],
  };
  return {
    from: (table: string) => {
      let rows = data[table]!;
      const query = {
        select: () => query,
        order: () => query,
        eq: (k: string, v: unknown) => {
          rows = rows.filter((x) => x[k] === v);
          return query;
        },
        ilike: (k: string, v: string) => {
          rows = rows.filter((x) => x[k] === v);
          return query;
        },
        maybeSingle: () =>
          Promise.resolve({ data: rows[0] || null, error: null }),
        range: (a: number, b: number) =>
          Promise.resolve({ data: rows.slice(a, b + 1), error: null }),
      };
      return query;
    },
    rpc: async (name: string) => ({
      error: null,
      data:
        name === "legal_inbox_scope"
          ? { all, lead_ids: [] }
          : name === "legal_current_sales_rep_id"
            ? "r"
            : true,
    }),
  };
}
test("Mine includes actual participation across businesses. All respects the existing client grant and collapses only exact CRM copies.", async () => {
  const list = async (all: boolean, mine: boolean, search = "") =>
    (
      await readInbox(fixture(all) as never, "me", "me@example.test", {
        mine,
        search,
        offset: 0,
      })
    )
      .map((x) => x.source)
      .sort();
  expect(await list(true, true)).toEqual(["firm", "hair"]);
  expect(await list(true, false)).toEqual(["client", "firm", "hair"]);
  expect(await list(false, false)).toEqual(["firm", "hair"]);
  expect(await list(true, true, "Example Law")).toEqual(["firm"]);
});
