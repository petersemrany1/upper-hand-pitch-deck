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

test("the first concern gives both teams three ways to handle a callback", () => {
  for (const business of ["hair", "legal"] as const) {
    const prompts = concerns(business, "Tuesday 10am");
    const first = prompts[0]!;
    expect(first.label).toBe("I’ll call you back");
    expect(first.follow).toContain("Tuesday 10am");
    expect(first.callback?.unsure).toContain("free consult");
    expect(first.callback?.busy).toContain("[alternative time]");
    expect(JSON.stringify(prompts)).not.toMatch(/Phone or video|Too expensive|I already paid|not ready for surgery|need surgery|cost of the (appointment|meeting)/i);
    const sick = prompts.find(p => p.label === "I’m unwell");
    expect(sick?.ask).toContain("How does [available day] sound?");
    expect(sick?.times).toBe(true);
  }
});

test("only Hair shows the conditional survival figure and clinic comparison", () => {
  const hair = concerns("hair", "Friday");
  const legal = concerns("legal", "Friday");
  expect(hair.find(p => p.label === "Will it work for me?")?.verifiedRate).toContain("95%");
  expect(hair.find(p => p.label === "I’m comparing clinics")?.ask).toContain("exactly what the free consult is for");
  expect(legal.some(p => p.verifiedRate)).toBe(false);
  expect(legal.some(p => p.label === "I don’t want court")).toBe(true);
});
