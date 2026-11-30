import { afterEach, beforeEach, expect, test } from "bun:test";
import { sendFirmHandover } from "@/legal/lib/email.server";
import { sendViaHandoverMailer } from "./booking-handover-mailer.server";

const envKeys = ["LEGAL_LIVE", "LEGAL_RESEND_API_KEY", "LEGAL_LOVABLE_API_KEY", "LOVABLE_API_KEY", "RESEND_API_KEY", "HANDOVER_MAILER_URL", "HANDOVER_MAILER_SECRET"];
const original = new Map(envKeys.map((key) => [key, process.env[key]]));
const realFetch = globalThis.fetch;
const message = { to: ["firm@example.invalid"], cc: ["office@example.invalid"], subject: "Fixture", html: "<p>Sample</p>" };
let requests: { url: string; headers: Headers; body: Record<string, unknown> }[];
let reply: Response;

beforeEach(() => {
  for (const key of envKeys) delete process.env[key];
  process.env.LEGAL_LIVE = "true";
  process.env.LEGAL_RESEND_API_KEY = "re_fixture";
  process.env.HANDOVER_MAILER_URL = "https://clinic-mailer.invalid";
  process.env.HANDOVER_MAILER_SECRET = "fixture-secret";
  requests = [];
  reply = Response.json({ id: "fixture-receipt" });
  globalThis.fetch = (async (url, init) => {
    requests.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return reply;
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const [key, value] of original) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("Legal's issued key sends the reviewed email without a Lovable key", async () => {
  expect((await sendFirmHandover(message)).ok).toBe(true);
  expect(requests).toHaveLength(1);
  const [sent] = requests;
  expect(sent.url).toBe("https://api.resend.com/emails");
  expect(sent.headers.get("Authorization")).toBe("Bearer re_fixture");
  expect(sent.headers.has("X-Connection-Api-Key")).toBe(false);
  expect(sent.body).toEqual({ ...message, from: "Bold Marketing <bookings@bold-marketing.com.au>" });
});

test("Legal's connector uses the portal project key and Legal's own connection", async () => {
  process.env.LEGAL_RESEND_API_KEY = "lovc_fixture";
  process.env.LOVABLE_API_KEY = "fixture-project";
  process.env.RESEND_API_KEY = "lovc_other_business";
  expect((await sendFirmHandover(message)).ok).toBe(true);
  expect(requests[0].url).toBe("https://connector-gateway.lovable.dev/resend/emails");
  expect(requests[0].headers.get("Authorization")).toBe("Bearer fixture-project");
  expect(requests[0].headers.get("X-Connection-Api-Key")).toBe("lovc_fixture");
});

test("disabled Legal and missing Legal credentials cannot use Hair credentials", async () => {
  process.env.LEGAL_LIVE = "false";
  expect((await sendFirmHandover(message)).ok).toBe(false);
  process.env.LEGAL_LIVE = "true";
  delete process.env.LEGAL_RESEND_API_KEY;
  process.env.RESEND_API_KEY = "re_other_business";
  expect((await sendFirmHandover(message)).ok).toBe(false);
  expect(requests).toHaveLength(0);
});

test("Legal requires successful HTTP and a provider message ID", async () => {
  for (const response of [Response.json({ id: "ignored" }, { status: 401 }), Response.json({}), new Response("not JSON")]) {
    reply = response;
    expect((await sendFirmHandover(message)).ok).toBe(false);
  }
  expect(requests).toHaveLength(3);
});

const sendHair = (to = "clinic@example.invalid") =>
  sendViaHandoverMailer(to, ["clinic-office@example.invalid"], "Fixture", "Sample", "<p>Sample</p>");

test("Hair uses Google, the clinic's recipients and the owner's blind copy", async () => {
  reply = Response.json({ ok: true });
  expect((await sendHair()).success).toBe(true);
  expect(requests[0].url).toBe("https://clinic-mailer.invalid");
  expect(requests[0].body).toEqual({ secret: "fixture-secret", to: "clinic@example.invalid", cc: "clinic-office@example.invalid", bcc: "peter@gobold.com.au", fromName: "Hair Transplant Group", replyTo: "peter@gobold.com.au", subject: "Fixture", text: "Sample", html: "<p>Sample</p>" });
});

test("the internal Hair check addresses only the owner", async () => {
  reply = Response.json({ ok: true });
  await sendViaHandoverMailer("peter@gobold.com.au", [], "Test", "Sample", "<p>Sample</p>");
  expect(requests[0].body.to).toBe("peter@gobold.com.au");
  expect(requests[0].body.cc).toBeUndefined();
  expect(requests[0].body.bcc).toBeUndefined();
});

test("Hair rejects HTTP failures, refusals and missing acknowledgements", async () => {
  for (const response of [Response.json({ ok: true }, { status: 503 }), Response.json({ ok: false }), new Response("login")]) {
    reply = response;
    expect((await sendHair()).success).toBe(false);
  }
  expect(requests).toHaveLength(3);
});
