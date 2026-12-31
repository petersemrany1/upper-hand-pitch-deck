import type { Biz } from "./model";

export type Concern = {
  label: string;
  ask: string;
  follow: string;
  note: string;
  times?: boolean;
};

// Staff prompts only. Keep the next question separate so the caller pauses to listen.
export function concerns(business: Biz, when: string): Concern[] {
  const hair = business === "hair";
  const practice = hair ? "clinic" : "firm";
  return [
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
      label: "Too expensive",
      ask: hair
        ? "Is it the cost of the appointment itself, or what treatment might cost afterwards?"
        : "Is it the cost of this meeting, or what it might cost to have a lawyer take things further?",
      follow: hair
        ? "If it’s the treatment, would it help to find out what’s realistic for you and what it would cost before making that decision?"
        : "If it’s the ongoing fees, would it help to ask the lawyer what the first step alone would cost, then decide from there?",
      note: `If it’s the consultation fee, check their pass and the ${practice}’s terms first. Never guess a price, promise a refund or use the deposit as pressure.`,
    },
    {
      label: "I already paid",
      ask: "Of course. Are you worried you’ll be charged again when you get there?",
      follow: "Let’s check what you’ve paid and what your pass covers together, so there are no surprises. Have you got it handy?",
      note: "Verify the payment, pass and fee terms for this booking. Resolve any mismatch before asking them to confirm.",
    },
    {
      label: "I’ll call back",
      ask: "Sure. What do you need to check first?",
      follow: "When will you know? If it helps, I can ring you then so you don’t have to chase us.",
      note: "Agree a specific time before the visit and choose “They want a call later”. Leave it unconfirmed if they’re unsure.",
    },
    {
      label: "Missing pass",
      ask: "Thanks for letting me know. Did you get the booking text but no pass, or did neither come through?",
      follow: "Is this a safe number for the booking details? Let’s check the date and time together while I look into it.",
      note: "Check the number, delivery history and current pass. If needed, review it in the booking before sending. Check they can open it.",
    },
    {
      label: "Phone or video?",
      ask: "Would a call make it easier because of travel, or is finding a private time the issue?",
      follow: `Let me check what the ${practice} offers for this appointment. If we can keep the same time, would that work for you?`,
      note: "Check the format with the provider first. Changing the time alone won’t switch the appointment to phone or video.",
    },
    {
      label: "I’m not sure",
      ask: "That’s fair. When you first booked, what was the main thing you wanted to find out?",
      follow: hair
        ? `So for you it’s [their priority]. Would it be worth keeping ${when} to ask about that before deciding on treatment?`
        : `So you want clarity on [their priority]. Would it be worth keeping ${when} to ask about your options, even if you’re not ready to act?`,
      note: "Let them finish. Reflect the answer back once. If the appointment no longer helps, respect their decision.",
    },
    {
      label: hair ? "Not ready for surgery" : "I don’t want court",
      ask: hair ? "Is it the surgery you’re unsure about, or the idea of going in for a chat?" : "Are you worried that speaking to a lawyer means you have to start proceedings?",
      follow: hair
        ? "What if you used the visit to ask whether you even need surgery and what other options you have? Would that be useful?"
        : "You can start by telling the lawyer you’d prefer to avoid court. Would it help to ask what options you have for sorting things out privately?",
      note: hair ? "Keep the decision with them. Leave the treatment discussion to the clinician." : "Don’t promise a particular outcome. Leave advice and next steps to the lawyer.",
    },
    ...(hair ? [
      {
        label: "Will it work for me?",
        ask: "What’s worrying you most about the result?",
        follow: "That’s a good question to take to the clinic. Would you like to keep the time and ask what’s realistic for you, including whether it’s worth doing at all?",
        note: "Leave suitability and results to the clinician. Don’t promise a hairline, graft count or outcome.",
      },
      {
        label: "I’m comparing clinics",
        ask: "What would help you choose between them?",
        follow: "You could ask each clinic the same question about [their priority]. Would you like to keep this visit so you can compare the answers?",
        note: "Let them compare the plan, who performs the procedure and what’s included. Don’t criticise another clinic.",
      },
    ] : [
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
      ask: "Sorry to hear that. Would you like to look at another day, or would you prefer a call when you’re feeling better?",
      follow: "When would suit you best?",
      note: "Don’t push them to attend while sick. Only arrange a callback if they want one.",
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
