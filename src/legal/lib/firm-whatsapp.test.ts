import { test, expect } from "bun:test";
import {
  classifyApplication,
  applicationState,
  callAtOpening,
  media,
  mediaPath,
} from "./firm-whatsapp";
import { statSync } from "node:fs";
const hours = { opens: "09:00", closes: "17:00" },
  sunday = new Date("2026-12-06T09:00:00Z");
test("known hours respect local time including summer time", () => {
  const t = new Date("2026-12-07T06:30:00Z");
  expect(classifyApplication(t, "NSW", hours)).toBe("after_hours");
  expect(classifyApplication(t, "WA", hours)).toBe("business");
  expect(classifyApplication(t, null, hours)).toBe("unknown");
});
test("unknown hours and state only classify when all locations agree", () => {
  expect(classifyApplication(sunday, null, { opens: null, closes: null })).toBe(
    "after_hours",
  );
  expect(
    classifyApplication(new Date("2026-12-07T00:00:00Z"), "NSW", {
      opens: null,
      closes: null,
    }),
  ).toBe("unknown");
  expect(applicationState({ city: "Perth" })).toBe("WA");
  expect(applicationState({ campaign_name: "Legal SYD" })).toBeNull();
  expect(callAtOpening(sunday, "WA", hours)).toBe("2026-12-07T01:00:00.000Z");
});
test("each preview and template uses the same native MP4", () => {
  for (const key of Object.keys(media) as (keyof typeof media)[])
    expect(statSync("public" + mediaPath(key)).size).toBe(media[key].bytes);
});
