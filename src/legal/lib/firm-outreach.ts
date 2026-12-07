export const portal = "https://theboldportal.com";
export const mainPath = "/firm-walkthroughs/v1/Main-Walkthrough.mp4";
export const afterPath = "/firm-walkthroughs/v1/After-Hours-Walkthrough.mp4";
export const personalPrefix = "/api/public/firm-video/";
const missed =
  "Hi {{1}}, Peter again from BOLD. We haven’t been able to get through, so I made you this video. Speak soon.";
export const videos = {
  after_hours: {
    label: "After-hours video",
    text: "Hi {{1}}, Peter here from BOLD. It’s after hours, so I thought I’d send this to you now and call you when we’re back in the office.",
    path: afterPath,
    link: false,
  },
  business: {
    label: "Main walkthrough",
    text: "Hi {{1}}, Peter here from BOLD. Someone from the team will call you very soon to discuss more vetted family law clients. In the meantime, I’ve recorded this for you so you can watch and understand everything before we meet. Look forward to meeting with you.",
    path: mainPath,
    link: true,
  },
  booked: {
    label: "Booked · main walkthrough",
    text: "Hi {{1}}, Peter here from BOLD. Thanks for setting an appointment with us for vetted family law clients. In the meantime, I’ve recorded this for you so you can watch and understand everything before we meet. Look forward to meeting with you.",
    path: mainPath,
    link: true,
  },
  personal_full: {
    label: "Three unanswered calls · personalised walkthrough",
    text: missed,
    path: personalPrefix + "{{2}}",
    link: true,
  },
  personal_short: {
    label: "Three unanswered calls · personalised benefits",
    text: missed,
    path: personalPrefix + "{{2}}",
    link: true,
  },
} as const;
export type OutreachVariant = keyof typeof videos;
export const isPersonal = (key: OutreachVariant) =>
  key === "personal_full" || key === "personal_short";
export function templateBody(key: OutreachVariant) {
  return videos[key].text;
}
export function previewBody(
  key: OutreachVariant,
  name: string,
  url: string,
  sms: boolean,
) {
  const video = videos[key];
  return (
    video.text.replace("{{1}}", () => name) + (sms || video.link ? " " + url : "")
  );
}
