import type { Biz } from "./model";

export type Concern = {
  label: string;
  ask: string;
  follow: string;
  note: string;
  times?: boolean;
  callback?: { unsure: string; busy: string };
  verifiedRate?: string;
};

// Staff prompts only. Keep the next question separate so the caller pauses to listen.
export function concerns(business: Biz, when: string): Concern[] {
  const hair = business === "hair";
  return [
    {
      label: "I’ll call you back",
      ask: "No worries. Just before I let you go, is it the time you need to check, or are you having second thoughts about coming in?",
      follow: `If you’ve got your calendar handy, let’s save you a call. Does ${when} still work, or would another time be easier?`,
      callback: {
        unsure: hair
          ? `You mentioned wanting to know [their question]. That’s exactly what the free consult is for. Shall we keep ${when} so you can get a proper answer before you decide?`
          : `You wanted to know [their question]. The free consult gives you a chance to ask the lawyer privately. Shall we keep ${when} so you can get some clarity?`,
        busy: "No worries, I’ll let you go. Would it be easier if I called you at [time] or [alternative time]?",
      },
      note: "Offer two times before the visit. Only save a callback if they agree. A callback isn’t a confirmation.",
    },
    {
      label: "I might cancel",
      ask: "Of course. Is it the timing, or are you wondering whether it’s still worth going?",
      follow: hair
        ? "You mentioned wanting to know [their question]. If you could get that answered before deciding what to do, would you still want to keep the appointment?"
        : "You mentioned [their question]. Would it help to talk that through with the lawyer before deciding what to do next?",
      note: "Use their own words. If they’ve decided to cancel, confirm which booking and respect it. No second pitch.",
    },
    {
      label: "Work or kids",
      ask: "What’s the tricky part on the day? Is it getting there in time, or do you need to be back by a certain time?",
      follow: "Let’s work backwards from that. Would your current time still work? If it’s too tight, I can check another time with you now.",
      note: "Check the actual duration and travel time. If they need to move, offer two available times and read their choice back.",
      times: true,
    },
    {
      label: "Can we move it?",
      ask: "Absolutely. What day would be easier, and would morning or afternoon suit you better?",
      follow: "I’ve got [first available time] or [second available time]. Which one works better with your day?",
      note: "Offer only times you can see. Read back the new date, local time and location. Wait for agreement before saving. Check the new pass separately.",
      times: true,
    },
    {
      label: "Missing pass",
      ask: "Thanks for letting me know. Did you get the booking text but no pass, or did neither come through?",
      follow: "Is this a safe number for the booking details? Let’s check the date and time together while I look into it.",
      note: "Check the number, delivery history and current pass. If needed, review it in the booking before sending. Check they can open it.",
    },
    {
      label: "I’m not sure",
      ask: "That’s fair. When you first booked, what was the main thing you wanted to find out?",
      follow: hair
        ? `So for you it’s [their priority]. Would it be worth keeping ${when} to ask about that before deciding on treatment?`
        : `So you want clarity on [their priority]. Would it be worth keeping ${when} to ask about your options, even if you’re not ready to act?`,
      note: "Let them finish. Reflect the answer back once. If the appointment no longer helps, respect their decision.",
    },
    ...(hair ? [
      {
        label: "Will it work for me?",
        ask: "Are you wondering how many grafts survive, or what the result might look like for you?",
        verifiedRate: "Our reported graft survival rate is 95%. Your own result can vary.",
        follow: `The clinician can look at your hair and explain what’s realistic for you. Shall we keep ${when} so you can talk it through?`,
        note: "Graft survival isn’t a guarantee of how someone’s hair will look. Leave individual advice to the clinician.",
      },
      {
        label: "I’m comparing clinics",
        ask: "Yep, that’s exactly what the free consult is for. What’s the biggest thing you want to compare?",
        follow: `Great, let’s make sure you get an answer on [their priority] so you can compare like for like. Does ${when} still suit you?`,
        note: "Let them compare the plan, who performs the procedure and what’s included. Don’t criticise another clinic.",
      },
    ] : [
      {
        label: "I don’t want court",
        ask: "Are you worried that speaking to a lawyer means you have to start proceedings?",
        follow: "You can start by telling the lawyer you’d prefer to avoid court. Would it help to ask what options you have for sorting things out privately?",
        note: "Don’t promise a particular outcome. Leave advice and next steps to the lawyer.",
      },
      {
        label: "No paperwork yet",
        ask: "Is there something the firm asked you to bring that you haven’t been able to get?",
        follow: "Let me check what they actually need for the first meeting. If you can go ahead with what you’ve got, would you like to keep the time?",
        note: "Verify the firm’s requirements. Don’t ask them to send personal documents to the sales team.",
      },
      {
        label: "We’re talking again",
        ask: "I’m glad you’ve been able to talk. Has that answered what you wanted to ask, or is there still something you’d like to check privately?",
        follow: "If it would help, you can use the time to ask about [their question] and decide what to do afterwards. Would that still be useful?",
        note: "Don’t take sides or give legal advice. If they’re comfortable cancelling, leave it there.",
      },
    ]),
    {
      label: "I’m unwell",
      ask: "Sorry to hear that. Let’s book you in a bit later when you’re feeling better. How does [available day] sound?",
      follow: "I’ve got [available time] that day. Would that suit you?",
      note: "Check availability first. Read the new day and time back before saving. If they’re too unwell to choose, offer to call later.",
      times: true,
    },
    {
      label: "Can’t talk privately",
      ask: "Of course. Is it OK for me to call another time?",
      follow: "When and how would you prefer me to get in touch?",
      note: "Keep the subject private. If contact is unsafe, stop and flag any scheduled messages to the team before taking further action.",
    },
  ];
}
