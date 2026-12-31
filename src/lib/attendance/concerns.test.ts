import { expect, test } from "bun:test";
import { concerns } from "./concerns";
import { scriptTemplate } from "./flow";

test("both businesses have practical follow-ups and a clear stopping point", () => {
  for (const business of ["hair", "legal"] as const) {
    const prompts = concerns(business, "Tuesday 10am");
    expect(new Set(prompts.map(p => p.label)).size).toBe(prompts.length);
    expect(prompts.find(p => p.label === "Can we move it?")?.times).toBe(true);
    expect(prompts.find(p => p.label === "Missing pass")?.note).toContain("delivery history");
    expect(prompts.find(p => p.label === "I might cancel")?.note).toContain("respect it");
    expect(prompts.find(p => p.label === "Can’t talk privately")?.times).toBeUndefined();
    expect(prompts.find(p => p.label === "I’m not sure")?.follow).toContain("Tuesday 10am");
    expect(scriptTemplate(business).join(" ")).toContain("rest of your day");
  }
});

test("the two consults have distinct concerns and no cross-business responses", () => {
  const hair = JSON.stringify(concerns("hair", "tomorrow"));
  const law = JSON.stringify(concerns("legal", "tomorrow"));
  expect(hair).toContain("comparing clinics");
  expect(hair).not.toMatch(/lawyer|paperwork|\bfirm\b/i);
  expect(law).toContain("No paperwork");
  expect(law).not.toMatch(/transplant|graft|clinic|hairline/i);
});
