import { portal, mainPath, afterPath, videos, type OutreachVariant } from "./firm-outreach";

/** Videos staff can send a firm by text, with the words that go with each. */
export const FIRM_VIDEOS = [
  {
    id: "walkthrough",
    label: "Main walkthrough",
    blurb: "The full explainer of how Bold works",
    url: portal + mainPath,
    preview: mainPath,
    intro: "Here’s the Main walkthrough I mentioned, so you can see exactly how it works:",
  },
  {
    id: "before_call",
    label: "Before our call",
    blurb: "For firms who’ve booked a meeting",
    url: portal + "/firm-walkthroughs/v1/Booked-With-Walkthrough.mp4",
    preview: "/firm-walkthroughs/v1/Booked-With-Walkthrough.mp4",
    intro: "Thanks for booking a time with us. Here’s a short video to watch before our call:",
  },
  {
    id: "before_call_short",
    label: "Before our call (seen the walkthrough)",
    blurb: "Booked, and already watched the walkthrough",
    url: portal + "/firm-walkthroughs/v1/Booked-Already-Received.mp4",
    preview: "/firm-walkthroughs/v1/Booked-Already-Received.mp4",
    intro: "Thanks for booking a time with us. Here’s a quick video before our call:",
  },
  {
    id: "after_hours",
    label: "After-hours video",
    blurb: "When they enquire outside office hours",
    url: portal + afterPath,
    preview: afterPath,
    intro: "It’s after hours, so here’s a video for you now. We’ll call you when we’re back in the office:",
  },
  {
    id: "pay_per_show",
    label: "Pay-per-show explainer",
    blurb: "How paying per qualified show works",
    url: portal + "/pay-per-show",
    preview: "/media/pay-per-show-peter.mp4",
    intro: "Here’s a short video on how our pay-per-show model works:",
  },
  {
    id: "portal_guide",
    label: "Firm portal guide",
    blurb: "How to use the Bold firm portal",
    url: portal + "/portal-guide",
    preview: "/media/firm-portal-guide/guide.mp4",
    intro: "Here’s a quick guide to using your Bold portal:",
  },
] as const;
export type FirmVideo = (typeof FIRM_VIDEOS)[number];

export function firmVideoText(firstName: string | null | undefined, v: FirmVideo, url: string = v.url) {
  const hi = firstName?.trim() ? `Hi ${firstName.trim()}, ` : "Hi, ";
  return `${hi}Peter here from BOLD. ${v.intro} ${url}`;
}

/** WhatsApp can only start a chat with a Meta-approved template, so these are the fixed options. */
export const WHATSAPP_VIDEOS: {
  variant: OutreachVariant & ("business" | "after_hours" | "booked");
  label: string;
  preview: string;
}[] = [
  { variant: "business", label: videos.business.label, preview: mainPath },
  { variant: "booked", label: "Before our call (walkthrough link)", preview: mainPath },
  { variant: "after_hours", label: videos.after_hours.label, preview: afterPath },
];
