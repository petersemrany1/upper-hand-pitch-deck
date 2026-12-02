import { beforeEach, expect, mock, test } from "bun:test";

let handler: (request: Request) => Promise<Response>;
let valid = true;
let storageError: { code: string } | null = null;
let processorError: Error | null = null;
let throwOnLookup = false;
let processed = 0;
let consumeResult: Record<string, unknown> = { matched: false };
let autoTextCalls: Record<string, unknown>[] = [];
let kicks: string[] = [];
globalThis.fetch = (async (url: string) => { kicks.push(String(url)); return new Response("{}"); }) as typeof fetch;
mock.module("https://deno.land/std@0.168.0/http/server.ts", () => ({ serve: (fn: typeof handler) => { handler = fn; } }));
mock.module("../_shared/twilio-signature.ts", () => ({ validateTwilioSignature: async () => valid }));
mock.module("https://esm.sh/@supabase/supabase-js@2.45.4", () => ({ createClient: () => ({
  from: () => ({
    insert: async () => ({ error: storageError }),
  }),
  rpc: async (name: string, args: Record<string, unknown>) => {
    if (name === "record_lead_auto_text_reply") { autoTextCalls.push(args); return { error: null }; }
    if (name === "ensure_sms_thread") {
      if (throwOnLookup) throw new Error("Fixture database unavailable");
      return { data: "thread", error: null };
    }
    if (name !== "consume_appointment_confirmation_reply") throw new Error("Unexpected RPC: " + name);
    processed++;
    return { data: consumeResult, error: processorError };
  },
}) }));
Object.defineProperty(globalThis, "Deno", { configurable: true, value: { env: { get: () => "fixture" } } });
await import("./index.ts");
beforeEach(() => { valid = true; storageError = null; processorError = null; throwOnLookup = false; processed = 0; consumeResult = { matched: false }; autoTextCalls = []; kicks = []; });
const request = (Body = "YES") => new Request("https://example.test", { method: "POST", body: new URLSearchParams({ From: "+61400000000", To: "+61480887591", Body, MessageSid: "SMfixture", NumMedia: "0" }) });

test("signed replies on replacement numbers reach the processor", async () => {
  expect((await handler(request())).status).toBe(200); expect(processed).toBe(1);
});
test("invalid signatures never reach storage or confirmation processing", async () => {
  valid = false; expect((await handler(request())).status).toBe(403); expect(processed).toBe(0);
});
test("duplicate inbox deliveries still retry the independent confirmation processor", async () => {
  storageError = { code: "23505" }; expect((await handler(request())).status).toBe(200); expect(processed).toBe(1);
});
test("storage and processing failures are retryable HTTP errors", async () => {
  storageError = { code: "08006" }; expect((await handler(request())).status).toBe(500); expect(processed).toBe(0);
  storageError = null; processorError = new Error("Fixture processing unavailable");
  expect((await handler(request())).status).toBe(500); expect(processed).toBe(1);
});
test("unexpected exceptions no longer acknowledge a failed webhook", async () => {
  throwOnLookup = true; expect((await handler(request())).status).toBe(500); expect(processed).toBe(0);
});

test("a YES to an appointment reminder never gets the lead-text 'we'll call you' answer, and wakes the thank-you", async () => {
  consumeResult = { matched: true, confirmed: true };
  expect((await handler(request())).status).toBe(200);
  expect(autoTextCalls).toEqual([]);
  expect(kicks).toEqual(["fixture/functions/v1/send-appointment-reminders"]);
});
test("other reminder replies and Twilio retries of them also skip lead-text handling", async () => {
  for (const result of [{ matched: true, confirmed: false }, { duplicate: true }]) {
    consumeResult = result; autoTextCalls = []; kicks = [];
    expect((await handler(request("Running 10 min late"))).status).toBe(200);
    expect(autoTextCalls).toEqual([]); expect(kicks).toEqual([]);
  }
});
test("a STOP to a reminder still opts out of lead texts; unrelated replies still reach them", async () => {
  consumeResult = { matched: true };
  await handler(request("STOP"));
  expect(autoTextCalls).toHaveLength(1); expect(autoTextCalls[0].p_opt_out).toBe(true);
  consumeResult = { matched: false }; autoTextCalls = [];
  await handler(request("yes call me"));
  expect(autoTextCalls).toHaveLength(1); expect(autoTextCalls[0].p_opt_out).toBe(false); expect(kicks).toEqual([]);
});
