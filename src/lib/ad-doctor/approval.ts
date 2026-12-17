import { z } from "zod";
export const verifiedTarget = z.object({
  id: z.string().regex(/^\d+$/),
  account_id: z.string().regex(/^\d+$/),
  name: z.string(),
  effective_status: z.literal("ACTIVE"),
  adset: z.object({
    id: z.string().regex(/^\d+$/),
    name: z.string(),
    daily_budget: z.string().regex(/^\d+$/).optional(),
  }),
  campaign: z.object({
    id: z.string().regex(/^\d+$/),
    name: z.string(),
    daily_budget: z.string().regex(/^\d+$/).optional(),
  }),
});
export const approval = z.object({
  business: z.enum(["legal", "hair", "partners"]),
  id: z.string().regex(/^\d{1,30}$/),
  decision: z.enum(["pause", "increase"]),
  expected: verifiedTarget,
  approved: z.literal(true),
  inspectedAt: z.number().int(),
  cents: z.number().int().nonnegative().safe(),
});
export function changes(
  input: z.infer<typeof approval>,
  now: number,
  actual: z.infer<typeof verifiedTarget>,
  siblings: number,
) {
  const d = approval.parse(input),
    a = verifiedTarget.parse(actual);
  if (
    d.inspectedAt > now + 5000 ||
    now - d.inspectedAt > 120000 ||
    d.id !== a.id ||
    JSON.stringify(d.expected) !== JSON.stringify(a)
  )
    throw Error("The review expired or the Meta setup changed. Inspect again.");
  if (d.decision === "pause" && d.cents === 0)
    return {
      target: a.id,
      field: "status",
      value: "PAUSED",
      check: "configured_status",
    };
  if (
    d.decision !== "increase" ||
    siblings !== 1 ||
    Number(a.campaign.daily_budget) > 0 ||
    !Number(a.adset.daily_budget) ||
    d.cents <= Number(a.adset.daily_budget)
  )
    throw Error(
      "Budget must be a specific increase on a dedicated daily ad set.",
    );
  return {
    target: a.adset.id,
    field: "daily_budget",
    value: String(d.cents),
    check: "daily_budget",
  };
}
