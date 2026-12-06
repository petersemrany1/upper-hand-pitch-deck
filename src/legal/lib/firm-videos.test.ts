import { expect, test } from "bun:test";
import { reviewSummary, videoTemplate, type QueueRow } from "./firm-videos";

const row: QueueRow = {
  application_id: "fixture",
  enrolled_at: "2026-01-01",
  revision: 1,
  first_name: "Alex",
  walkthrough_status: "received",
  next_step: "benefits",
  clip_id: "sample",
  clip_name: "Alex",
  template: "benefits-v1",
  clip_state: "review",
};

test("shows the right no-answer selfie and asks for evidence when receipt is unknown", () => {
  expect(videoTemplate("received")).toBe("benefits-v1");
  expect(videoTemplate("not_received")).toBe("walkthrough-v1");
  expect(videoTemplate("unknown")).toBeNull();
  expect(
    reviewSummary({ ...row, walkthrough_status: "unknown", next_step: "check_delivery" }).label,
  ).toBe("Check walkthrough receipt");
});

test("only offers the correct greeting for review, with holds taking priority", () => {
  expect(reviewSummary(row)).toEqual({ group: "attention", label: "Review greeting" });
  expect(reviewSummary({ ...row, first_name: "Sam" }).label).toBe("Prepare greeting");
  expect(reviewSummary({ ...row, template: "walkthrough-v1" }).label).toBe("Prepare greeting");
  expect(reviewSummary({ ...row, next_step: "hold_replied" }).group).toBe("finished");
  expect(reviewSummary({ ...row, clip_state: "redo" }).label).toBe("New take needed");
});

test("approval does not imply a send and keeps pending calls visible", () => {
  expect(reviewSummary({ ...row, clip_state: "approved" })).toEqual({
    group: "waiting",
    label: "Greeting approved · full video still needed",
  });
  expect(reviewSummary({ ...row, clip_state: "approved", next_step: "await_calls" }).label).toBe(
    "Approved · waiting for calls",
  );
});

import { greetsApplicant } from "./firm-final-video-media";

test("requires the applicant’s name in the greeting, even when the presenter has the same name", () => {
  const words = (line: string) => line.split(" ").map((text, i) => ({text, startMs: 200 * i}));
  expect(greetsApplicant(words("Hey Peter, it’s Peter here"), "Peter")).toBe(true);
  expect(greetsApplicant(words("Hey John, it’s Peter here"), "Peter")).toBe(false);
  expect(greetsApplicant(words("It’s Peter here from BOLD"), "Peter")).toBe(false);
  expect(greetsApplicant(words("Hey Bonnie Jean, it’s Peter"), "Bonnie-Jean")).toBe(true);
  expect(greetsApplicant([{text:"Hey",startMs:0},{text:"Peter",startMs:7000}], "Peter")).toBe(false);
});
