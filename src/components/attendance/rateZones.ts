import { GOAL } from "@/lib/attendance/model";

export const ORANGE_START = 80;
export const rateZones = {
  red: { label: "Red zone", range: `Under ${ORANGE_START}%` },
  orange: { label: "Orange zone", range: `${ORANGE_START}–${GOAL - 0.1}%` },
  green: { label: "Green zone", range: `${GOAL}–100%` },
} as const;

// Classify the actual score, before formatting the displayed decimal or scaling to the goal.
export function rateZone(rate: number) {
  return rate >= GOAL ? "green" : rate >= ORANGE_START ? "orange" : "red";
}
