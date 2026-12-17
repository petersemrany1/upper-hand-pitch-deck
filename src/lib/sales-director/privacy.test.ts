import { expect, test, mock, afterAll } from "bun:test";
import { OWNER } from "./evidence";
import type { Detail } from "./review.server";

const member = { role: "admin", is_active: true };
let signedIn = "other";
const fake = {
  auth: {
    getUser: async () => ({
      data: { user: { id: signedIn, email: "owner@example.invalid" } },
    }),
  },
  from: (table: string) => {
    if (table !== "sales_reps") throw Error("Unexpected table");
    return {
      select: () => ({
        eq: () => ({ single: async () => ({ data: member }) }),
      }),
    };
  },
};
mock.module("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: fake,
}));
const { authorize } = await import("./review.server");
const { caseFacts, coachingRoles } = await import("./coach.server");
afterAll(() => mock.restore());

test("a second administrator and a mismatched token are both denied", async () => {
  await expect(authorize("other", "dummy")).rejects.toThrow(
    "Private review only",
  );
  await expect(authorize(OWNER, "dummy")).rejects.toThrow("Session expired");
});
test("inactive and downgraded owner accounts are denied and only the active owner passes", async () => {
  signedIn = OWNER;
  member.is_active = false;
  await expect(authorize(OWNER, "dummy")).rejects.toThrow(
    "Private review only",
  );
  member.is_active = true;
  member.role = "rep";
  await expect(authorize(OWNER, "dummy")).rejects.toThrow(
    "Private review only",
  );
  member.role = "admin";
  await expect(authorize(OWNER, "dummy")).resolves.toBeUndefined();
});
test("the model receives event and topic labels without identifiers, quotes, notes or audio", () => {
  const d = {
    call: {
      at: 500,
      secs: 134,
      id: "private_call_id",
      rep: "private_rep",
      lead: "private_lead",
    },
    hasText: true,
    passages: [{ topic: "Timing", quote: "private_text" }],
    feedback: [{ action: "correct", skill: "Callback", note: "private_note" }],
    trail: [
      {
        id: "private_id",
        at: 600,
        sameRep: true,
        outbound: true,
        answered: false,
      },
    ],
    audio: "private_audio",
  } as unknown as Detail;
  const facts = caseFacts(d);
  expect(JSON.stringify(facts)).not.toContain("private_");
  expect(facts.topicCues).toEqual(["Timing"]);
  expect(facts.laterCalls).toEqual([
    { sameRep: true, outbound: true, possiblyConnected: false },
  ]);
});

test("review and comparison identities are separate and validated", () => {
  expect(coachingRoles("Bec", "Nina")).toEqual({
    repUnderReview: "Bec",
    repInSeparateExample: "Nina",
  });
  expect(coachingRoles("Nina", "Bec")).toEqual({
    repUnderReview: "Nina",
    repInSeparateExample: "Bec",
  });
  expect(coachingRoles("Peter").repInSeparateExample).toBeNull();
  expect(() => coachingRoles("Nina", "Nina")).toThrow();
});
