import type { Stage } from "./model";
export const practice: Record<Stage, string> = {
  opening:
    "Invite them to explain their enquiry, then give them room to speak.",
  discovery: "Ask what changed recently and give them time to answer.",
  depth: "Pick up one detail they shared and ask how it affects their day.",
  reflection:
    "Summarise their situation in their words and check you got it right.",
  education:
    "Ask what they already know and fill in the gaps that matter to them.",
  future:
    "Use their own example to help them picture the change they want. Pause for their reply.",
  commitment: "Ask where they stand before assuming they want to proceed.",
  consult: "Connect the consultation to the question they most want answered.",
  funding: "Check which funding path fits without promising approval.",
  booking:
    "Confirm the appointment details and explain when the deposit is refunded.",
  callback: "Agree on a specific time and check who will make the call.",
};

// Name the behaviour directly so a manager can act without learning the stage labels.
export const focusTitle: Record<Stage,string> = {
  opening: "Give the caller room to talk",
  discovery: "Find out why they enquired now",
  depth: "Dig deeper into what’s bothering them",
  reflection: "Confirm you’ve understood the problem",
  education: "Explain the options in their words",
  future: "Help them picture the result they want",
  commitment:"Find out if they’re ready to book",
  consult: "Explain what the consultation will answer",
  funding:"Ask what they can afford",
  booking:"Explain the deposit before booking",
  callback:"Agree on an exact callback time",
};
