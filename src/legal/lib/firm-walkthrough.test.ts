import { beforeEach, expect, mock, test } from "bun:test";
const notes = new Map<string, string>();
let blocked = false;
let providerFails = false;
let messagePrefix = "MM";
let phone = "0412345678";
const send = mock(async () => ({ ok: !providerFails, status: providerFails ? 403 : 201,
  json: providerFails ? { code: 20003 } : { sid: messagePrefix + "a".repeat(32) } }));
mock.module("@/legal/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: (table: string) => {
  if (table === "firm_applications") return { select: () => ({ eq: () => ({ maybeSingle: async () => ({
    data: { id: "app", phone }, error: null }) }) }) };
  return {
    insert: async (row: { id: string; body: string }) => {
      if (notes.has(row.id)) return { error: { code: "23505" } };
      notes.set(row.id, row.body);
      return { error: null };
    },
    update: ({ body }: { body: string }) => ({ eq: (_: string, id: string) => ({ eq: async () => {
      notes.set(id, body);
      return { error: null };
    } }) }),
  };
} } }));
mock.module("./firm-conversations.server", () => ({ firmTextBlocked: async () => blocked }));
const actual = await import("./twilio.server");
mock.module("./twilio.server", () => ({ ...actual, twilioEnv: () => ({}), twilioForm: send }));
const { sendFirmWalkthrough, walkthroughRecipient } = await import("./firm-walkthrough.server");
const valid = () => ({ form_id: "1878354043168698", page_id: "1209516142251694", lead_id: "123456789",
  wa_checkbox_key: "consent", wa_checkbox_checked: "1", first_name: "Alex Jones",
  phone: "0412345678", meta_created_at: new Date().toISOString() });
beforeEach(() => { notes.clear(); send.mockClear(); blocked = false; providerFails = false; messagePrefix = "MM"; phone = "0412345678"; });
test("other forms, missing data, stale submissions and unchecked boxes never send", async () => {
  for (const patch of [{form_id: "old"}, {page_id:"another"}, {wa_checkbox_checked:"0"},
    {wa_checkbox_checked:"false"}, {wa_checkbox_checked:""}, {wa_checkbox_key:""}, {lead_id:"test"},
    {meta_created_at:"2020-01-01"}, {meta_created_at:""}, {phone:"0412345678 or another number"}]) {
    expect(await sendFirmWalkthrough({...valid(), ...patch}, "app")).toBe("skipped");
  }
  expect(send).not.toHaveBeenCalled();
});
test("normalises a mobile and greets by first name", () => {
  expect(walkthroughRecipient(valid())).toEqual({phone:"+61412345678",firstName:"Alex",leadId:"123456789"});
});
test("concurrent deliveries and replays submit the approved template once", async () => {
  const results = await Promise.all([sendFirmWalkthrough(valid(), "app"),sendFirmWalkthrough(valid(), "app")]);
  expect(results.sort()).toEqual(["accepted","already_processed"]);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]).toEqual(["/Messages.json", { From:"whatsapp:+61495051956", To:"whatsapp:+61412345678",
    ContentSid:"HXc04917f2fc69a56bc45b67b2468ace63", ContentVariables:'{"1":"Alex"}' },true]);
});
test("respects a recorded stop and a different saved number", async () => {
  blocked = true; expect(await sendFirmWalkthrough(valid(), "app")).toBe("opted_out");
  phone = "0499999999"; expect(await sendFirmWalkthrough(valid(), "app")).toBe("no_matching_application");
  expect(send).not.toHaveBeenCalled();
});
test("records a provider failure and holds an automatic replay", async () => {
  providerFails = true; expect(await sendFirmWalkthrough(valid(), "app")).toBe("provider_error");
  expect([...notes.values()][0]).toContain("20003");
  expect(await sendFirmWalkthrough(valid(), "app")).toBe("already_processed");
  expect(send).toHaveBeenCalledTimes(1);
});

test("records both Twilio media and standard message receipts", async () => {
  for (const [index, prefix] of ["MM", "SM"].entries()) {
    messagePrefix = prefix;
    expect(await sendFirmWalkthrough({ ...valid(), lead_id: String(123456789 + index) }, "app")).toBe("accepted");
    expect([...notes.values()].at(-1)).toContain(prefix + "a".repeat(32));
  }
});

test("a fresh request attaches to an existing firm only when email and mobile identify a unique record", async () => {
  const { matchRecentFirmContact } = await import("./firm-leads.server");
  const row = { id: "one", email: "Peter@example.com", phone: "0412345678" };
  const match = (rows: typeof row[], phone: string, email: string) =>
    matchRecentFirmContact(rows, phone, email);
  expect(match([row], "+61412345678", "peter@example.com")?.applicationId).toBe("one");
  expect(match([row], "0499000000", "peter@example.com")?.applicationId).toBeUndefined();
  expect(match([row], "0412345678", "other@example.com")?.applicationId).toBeUndefined();
  expect(match([row, { ...row, id: "two" }], "0412345678", "peter@example.com")?.applicationId).toBeUndefined();
  expect(match([row], "0499000000", "other@example.com")).toBeNull();
});
