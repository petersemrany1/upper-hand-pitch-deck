import { expect, test } from "bun:test";
import { readInbox } from "./conversation-inbox.server";

function fixture(all: boolean, shared = false) {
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
      {
        id: "hair-sms",
        created_at: t,
        thread_id: "hair",
        sender_user_id: "me",
        direction: "outbound",
      },
    ],
    call_records: [],
    meta_leads: [],
    clinic_appointments: [],
    legal_firm_application_messages: [
      {
        id: "out",
        created_at: t,
        body: "My text",
        application_id: "firm",
        direction: "outbound",
        created_by: "me",
      },
      {
        id: "in",
        created_at: t,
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
  if (shared) {
    data.sales_reps.push({
      ...data.sales_reps[0],
      id: "rep-bec",
      email: "bec@example.test",
    });
    for (const [table, thread] of [
      ["sms_messages", "hair"],
      ["legal_sms_messages", "clientThread"],
      ["legal_firm_application_messages", "firm"],
    ]) {
      for (const [minute, actor, body] of [
        [1, "me", "Nina sent"],
        [2, null, "Reply to Nina"],
        [3, "bec", "Bec sent"],
        [4, null, "Reply to Bec"],
      ] as const) {
        data[table].push({
          id: "shared-" + minute,
          thread_id: thread,
          application_id: thread,
          sender_user_id: actor,
          created_by: actor,
          direction: actor ? "outbound" : "inbound",
          created_at: `2026-12-01T00:0${minute}:00Z`,
          body,
          from_number: actor ? "+61200000000" : "+61400000001",
          to_number: actor ? "+61400000001" : "+61200000000",
          local_number: "+61200000000",
        });
      }
    }
    data.sms_threads[0].last_message_preview = "Reply to Bec";
    data.legal_firm_conversation_overview[0].preview = "Reply to Bec";
  }
  return {
    from: (table: string) => {
      let rows = data[table] ?? [];
      const query = {
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ data: rows, error: null }).then(resolve),
        in: (key: string, values: unknown[]) => {
          rows = rows.filter((r) => values.includes(r[key]));
          return query;
        },
        or: (expression: string) => {
          const clauses = expression.split(/,(?=[a-z_]+\.)/);
          rows = rows.filter((r) =>
            clauses.some((c) => {
              const [key, op, value] = c.split(".");
              return op === "eq"
                ? r[key] === value
                : value.slice(1, -1).split(",").includes(r[key]);
            }),
          );
          return query;
        },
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

test("two signed-in rep identities get their own shared-client lists and timelines, with the chat's latest message as preview, across all three inbox sources", async () => {
  for (const source of ["hair", "client", "firm"] as const) {
    const list = (user: string, mine: boolean, search = "") =>
      readInbox(
        fixture(true, true) as never,
        user,
        user === "me" ? "me@example.test" : "bec@example.test",
        { source, id: source, mine, search, offset: 0 },
      );
    const nina = (await list("me", true))[0];
    const bec = (await list("bec", true))[0];
    // "Mine" picks the chats; the preview is the chat's latest message.
    expect(nina.preview, source).toBe("Reply to Bec");
    expect(bec.preview).toBe("Reply to Bec");
    expect(
      nina.personal_event_ids?.filter((id) => id.startsWith("shared-")).sort(),
    ).toEqual(["shared-1", "shared-2"]);
    expect(
      bec.personal_event_ids?.filter((id) => id.startsWith("shared-")).sort(),
    ).toEqual(["shared-3", "shared-4"]);
    expect(await list("me", true, "Reply to Bec")).toHaveLength(1);
    expect((await list("me", false))[0].preview).toBe("Reply to Bec");
  }
});

test("a Legal client we've only rung (outgoing) stays out of the Messages list", async () => {
  const base = fixture(true) as any;
  const from = base.from;
  base.from = (table: string) =>
    table === "legal_call_records"
      ? fromRows([
          {
            id: "call",
            lead_id: "rung",
            rep_id: "r",
            direction: "outbound",
            created_at: "2026-12-01T00:00:00Z",
            duration_seconds: 60,
          },
        ])
      : table === "legal_client_leads"
        ? fromRows([
            { id: "client", first_name: "Client", phone: "0400000002" },
            { id: "rung", first_name: "Rung", phone: "0400000003" },
          ])
        : from(table);
  for (const mine of [true, false]) {
    const rows = await readInbox(base, "me", "me@example.test", {
      mine,
      search: "",
      offset: 0,
    });
    expect(rows.some((r) => r.id === "rung")).toBe(false);
  }
});

function fromRows(rows: any[]) {
  const query: any = {
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null }).then(resolve),
    select: () => query,
    order: () => query,
    eq: () => query,
    or: () => query,
    in: () => query,
    range: (a: number, b: number) =>
      Promise.resolve({ data: rows.slice(a, b + 1), error: null }),
  };
  return query;
}
