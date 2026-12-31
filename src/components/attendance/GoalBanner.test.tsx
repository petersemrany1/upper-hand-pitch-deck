import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { scriptTemplate } from "@/lib/attendance/flow";
import { GoalBanner } from "./GoalBanner";
import { ScriptTab } from "./ScriptTab";

const banner = (now: number | null) => renderToStaticMarkup(<GoalBanner now={now} />);

test("the current show rate comes first and the end of the progress bar is the 90% target", () => {
  const html = banner(68.4);
  expect(html).toContain("Show rate this month");
  expect(html.indexOf("68.4%")).toBeLessThan(html.indexOf("90%"));
  expect(html).toContain('role="progressbar"');
  expect(html).toContain('aria-valuemax="90"');
  expect(html).toContain('aria-valuenow="68.4"');
  expect(html).toContain("width:76%");
  expect(html).not.toContain("Goal reached");
});

test("no outcomes, zero shows, and reaching or beating the goal stay distinct", () => {
  expect(banner(null)).toContain("No results yet");
  expect(banner(null)).not.toContain("aria-valuenow=");
  expect(banner(0)).toContain("width:0%");
  expect(banner(0)).not.toContain("No results yet");
  expect(banner(45)).toContain("width:50%");
  for (const showRate of [90, 96, 100]) {
    const html = banner(showRate);
    expect(html).toContain("Goal reached");
    expect(html).toContain("width:100%");
    expect(html).toContain(`<b>${showRate}%</b>`);
    expect(html).toContain('aria-valuenow="90"');
  }
});

test("both script templates work without a booking and keep the right fees", () => {
  const html = renderToStaticMarkup(<ScriptTab />);
  expect(html).toContain("Hair");
  expect(html).toContain("Family Law");
  expect(html).toContain("booking pass");
  for (const business of ["hair", "legal"] as const) {
    const words = scriptTemplate(business).join(" ");
    expect(words).toContain("[client name]");
    expect(words).toContain("[your name]");
    expect(words).toContain("[day] at [time]");
    expect(words).toContain(business === "hair" ? "$395" : "$695");
    expect(words).not.toContain(business === "hair" ? "$695" : "$395");
  }
});
