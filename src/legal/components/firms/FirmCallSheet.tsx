// Ported from the Legal app (family-law-floater/src/components/firms/FirmCallSheet.tsx). Re-run the port script to refresh.
import { FIRM_CALL_ANSWER_LABELS } from "@/legal/lib/firm-calling";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { saveFirmCallSheet, type getFirmCallWorkspace } from "@/legal/lib/firm-calling.functions";
import { useFirmAutosave, firmSaveLabel } from "@/legal/hooks/use-firm-autosave";
import { FirmAutosavedNotes } from "./FirmAutosavedNotes";

const tabs = [
  "Prepare",
  "Opener",
  "Discovery",
  "Our offer",
  "Next step",
  "Price",
  "Closer process",
] as const;

export function FirmCallSheet({
  applicationId,
  userId,
  initialAnswers,
  contactName,
  repName,
  onSavingChange,
}: {
  applicationId: string;
  userId: string;
  initialAnswers: Record<string, string>;
  contactName: string;
  repName: string;
  onSavingChange: (unprotected: boolean) => void;
}) {
  const [tab, setTab] = useState(0);
  const tabsId = useId();
  const scriptRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const selectTab = (index: number) => {
    setTab(index);
    scriptRef.current?.scrollTo?.({ top: 0 });
  };
  useEffect(() => {
    tabListRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab]);
  const save = useServerFn(saveFirmCallSheet);
  const client = useQueryClient();
  const saveAnswers = async (patch: Record<string, string>) => {
    await save({ data: { applicationId, patch } });
    client.setQueryData<Awaited<ReturnType<typeof getFirmCallWorkspace>>>(
      ["firm-call-workspace", applicationId],
      (current) => (current ? { ...current, answers: { ...current.answers, ...patch } } : current),
    );
  };
  // Recover any pending answers from the previous form without requiring users to fill it out.
  const previous = useFirmAutosave(
    `firm-call-sheet:v1:${userId}:${applicationId}`,
    initialAnswers,
    saveAnswers,
  );
  // The notepad and calculator share one queue, so applying an estimate cannot
  // overwrite a newer note or save its inputs separately from the explanation.
  const notes = useFirmAutosave(
    `firm-notes:v1:${userId}:${applicationId}`,
    {
      team_notes: initialAnswers["team_notes"] ?? "",
      matter_value: initialAnswers["matter_value"] ?? "",
      matter_value_calculation: initialAnswers["matter_value_calculation"] ?? "",
    },
    saveAnswers,
  );
  useEffect(() => {
    onSavingChange(!previous.protected || !notes.protected);
  }, [previous.protected, notes.protected, onSavingChange]);
  const earlier = Object.entries({ ...previous.answers, ...notes.answers }).filter(
    ([key, value]) => !["team_notes", "matter_value_calculation"].includes(key) && value.trim(),
  );
  return (
    <div className="crm-call-readalong">
      <div
        className="crm-call-tabs"
        role="tablist"
        aria-label="Call guide sections"
        ref={tabListRef}
        onKeyDown={(event) => {
          let next: number;
          if (event.key === "ArrowRight") next = (tab + 1) % tabs.length;
          else if (event.key === "ArrowLeft") next = (tab + tabs.length - 1) % tabs.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = tabs.length - 1;
          else return;
          event.preventDefault();
          selectTab(next);
          event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
        }}
      >
        {tabs.map((title, index) => (
          <button
            key={title}
            type="button"
            role="tab"
            id={`${tabsId}-tab-${index}`}
            aria-controls={`${tabsId}-panel-${index}`}
            aria-selected={tab === index}
            tabIndex={tab === index ? 0 : -1}
            onClick={() => selectTab(index)}
          >
            <span aria-hidden="true">{index + 1}</span>
            {title}
          </button>
        ))}
      </div>
      <div
        className="crm-readalong-scroll"
        role="region"
        aria-label={`${tabs[tab]} script`}
        ref={scriptRef}
        tabIndex={0}
      >
        <Section number={1} title="Prepare" active={tab === 0} idBase={tabsId}>
          <p className="crm-coach-note">Look at their website before you call.</p>
          <ul className="crm-readalong-questions">
            <Question>What are their Google reviews like?</Question>
            <Question>How many people are in their team?</Question>
            <Question>Where are they located?</Question>
            <Question>Who looks like the decision maker?</Question>
          </ul>
        </Section>
        <Section number={2} title="Opener" active={tab === 1} idBase={tabsId}>
          <Script>
            Hi {contactName || "[NAME]"}, it’s {repName || "[rep name]"} from Bold. How are you?
          </Script>
          <p className="crm-coach-note">Pause and let them answer.</p>
          <Script>
            Good, thanks. The reason I’m calling is that you made a Facebook enquiry about family
            law clients, and the purpose of this call is to learn more about your firm, see if
            you’re a good fit, and answer your questions. But just to be transparent, we do
            currently have a waitlist and we’re quite selective with who we partner with. We just
            want to make sure it’s all going to make sense. So maybe tell me a bit about what the
            situation is at the moment, and we can go from there.
          </Script>
        </Section>
        <Section number={3} title="Discovery" active={tab === 2} idBase={tabsId}>
          <p className="crm-coach-note">
            <strong>GOAL:</strong> find out what their problem is and if you could actually help
            them.
          </p>
          <ol className="crm-readalong-questions">
            <Question>How many are you seeing per month?</Question>
            <Question>How many would you like to see per month?</Question>
            <Question>
              Out of 10 that you see who can actually afford you, how many do you think you would
              sign?
            </Question>
            <Question>
              Walk me through what happens when a new client books in. Who sees them, and for how
              long roughly?
            </Question>
            <Question>Do you charge for the first meeting?</Question>
            <Question>Do you offer litigation funding?</Question>
            <Question>What do you find is the most popular way people pay for it?</Question>
            <Question>
              Do you ever offer deferred fees, if litigation funding does not go ahead?
            </Question>
            <Question>What is your price per hour? And what increments do you charge?</Question>
          </ol>
        </Section>
        <Section number={4} title="Our offer" active={tab === 3} idBase={tabsId}>
          <p className="crm-coach-note">
            <strong>Only if they ask</strong> how it started:
          </p>
          <Script>
            We started as a traditional marketing company. We were generating thousands of leads,
            but the problem was you still had to call them, vet them, and get through all the people
            who can’t afford it or don’t answer their phone. So we niched down to family law and
            built a pay-per-show model.
          </Script>
          <p className="crm-coach-note">Then, to put it simply:</p>
          <ol className="crm-readalong-questions">
            <li>
              <p>
                We create and film all the ads, on a regular basis. You don’t need to send us
                anything.
              </p>
            </li>
            <li>
              <p>
                We run them under our own brand, and we pay for all the advertising: Facebook,
                Instagram and Google. That risk is on us.
              </p>
            </li>
            <li>
              <p>Every client has a proper phone call with our team before they’re booked.</p>
            </li>
            <li>
              <p>
                We check every client has at least $750k in net assets, or $50k in savings plus a
                parenting matter. So they either have the money to afford you, or they’re eligible
                for JustFund.
              </p>
            </li>
            <li>
              <p>
                They pay a deposit to book, so they’re serious about turning up. And we tell them
                your price, so they know what it costs before they meet you.
              </p>
            </li>
            <li>
              <p>We call them before the appointment, not just a text to confirm.</p>
            </li>
            <li>
              <p>The smallest start is 10 clients. No lock-in past that.</p>
            </li>
          </ol>
        </Section>
        <Section number={5} title="Next step" active={tab === 4} idBase={tabsId}>
          <p className="crm-coach-note">Say why you can’t say yes on the spot:</p>
          <Script>
            The main thing for us is, when we take on a new firm, we go through everything they
            offer, which is what we’ve just covered. Then we look at our existing firms and the
            numbers we’ve promised them, how many shows we’re delivering each month. And then we
            make sure we can actually hit the number you need.
          </Script>
          <p className="crm-coach-note">Confirm their number:</p>
          <Script>
            So from what you were saying, ideally you’d be looking for about [X] consults a month, is
            that right?
          </Script>
          <p className="crm-coach-note">Take it to the team and book the next call:</p>
          <Script>
            Great. I’m going to take all this to our team and go through it with them. Then let’s
            find a time to meet so I can go through our thoughts with you. What are your movements
            looking like next week?
          </Script>
          <p className="crm-coach-note">Lock in the time:</p>
          <Script>
            How about [day] at [time]? Great. I’ll send through a calendar invitation for [day] at
            [time].
          </Script>
          <p className="crm-coach-note">Say why there’s a gap:</p>
          <Script>
            That gives me a couple of days to go through everything, come back with any questions,
            and then we can talk about what the options are when we meet.
          </Script>
        </Section>
        <Section number={6} title="Price" active={tab === 5} idBase={tabsId}>
          <Script>
            Based on what you’ve said about your pricing, process and conversion, I really think
            you’d be a good fit.
          </Script>
          <Script>
            As you would have seen on the ad, it’s $1,850 plus GST per show, and the packs are
            prepaid. Based on you wanting [X] more matters a month, I’d recommend starting with [10,
            20 or 50] shows. Most firms start with either [X] or [X].
          </Script>
          <div className="crm-offer-checks">
            <p>
              <strong>Before you finish</strong>
            </p>
            <ul className="crm-next-step-checklist">
              <li>
                <span aria-hidden="true">☐</span>
                <strong>They know the price and know it’s prepaid.</strong>
              </li>
            </ul>
          </div>
        </Section>
        <Section number={7} title="Closer process" active={tab === 6} idBase={tabsId}>
          <p className="crm-coach-note">
            <strong>GOAL:</strong> state the offer plainly, answer their questions, leave it with
            them. No selling. The offer is the offer.
          </p>
          <p className="crm-coach-note">1. Play it back. Wait for the yes.</p>
          <Script>
            Last time you said [their problem], and you want about [X] new clients a month. Is that
            still right?
          </Script>
          <p className="crm-coach-note">2. Share the pitch deck. Slide 1, the price:</p>
          <Script>
            So I went through everything with the team, and I want to show you what we’ve put
            together. Each vetted client is $1,850 plus GST, and you only pay for the ones who show
            up. Here’s what’s included.
          </Script>
          <ol className="crm-readalong-questions">
            <li>
              <p>We create and film all the ads. You don’t need to send us anything.</p>
            </li>
            <li>
              <p>
                We run them under our own brand and pay for all the advertising. That risk is on
                us.
              </p>
            </li>
            <li>
              <p>Every client has a proper phone call with our team before they’re booked.</p>
            </li>
            <li>
              <p>
                We check every client can afford a lawyer: $750k+ in net assets, or $50k+ in savings
                plus a parenting matter. Or they’re eligible for JustFund.
              </p>
            </li>
            <li>
              <p>They pay a deposit to book, and they know your price before they meet you.</p>
            </li>
            <li>
              <p>We call them before the appointment, not just a text.</p>
            </li>
            <li>
              <p>The smallest start is 10 clients. No lock-in past that.</p>
            </li>
            <li>
              <p>
                And a bonus: if someone only needs a divorce, consent orders or a BFA, we still
                book them in, but you’re not charged for them.
              </p>
            </li>
          </ol>
          <p className="crm-coach-note">
            3. Slide 2, the calculator. Put in their numbers from discovery:
          </p>
          <Script>
            Most cases are worth between $40k and $200k. Let’s be conservative and call it $40k. Not
            everyone will qualify for funding, so say only 1 in 3 signs. That’s 3 clients through
            the door, about $5,550, for a case worth $40k.
          </Script>
          <p className="crm-coach-note">Then stop talking. Let it sink in. Silence is fine.</p>
          <p className="crm-coach-note">4. Start dates:</p>
          <Script>
            So we have 2 dates available to start. Unfortunately, because of our waitlist, we can’t
            get started any earlier than [date 1]. But we also have [date 2] if that doesn’t work
            for you.
          </Script>
          <p className="crm-coach-note">5. Proposal and onboarding:</p>
          <Script>
            I’ll send you the proposal, and once you sign it, I can onboard you on our software and
            get you going. We want to sound like we’re sitting at your front desk, so if people ask
            about parking and things like that, we don’t get caught out. The onboarding covers all
            of that.
          </Script>
          <p className="crm-coach-note">6. Leave it with them:</p>
          <Script>
            So I’ll leave it with you. That’s everything. If you’re interested, just let me know.
          </Script>
          <p className="crm-coach-note">Then stop. No pushing. End on something friendly.</p>
          <div className="crm-offer-checks">
            <p>
              <strong>If they ask</strong>
            </p>
            <ul>
              <li>
                <strong>Discount?</strong> “Unfortunately I can’t, there’s a lot of demand.” Say it
                friendly.
              </li>
              <li>
                <strong>Too expensive?</strong> “No worries.”
              </li>
            </ul>
          </div>
          <div className="crm-offer-checks">
            <p>
              <strong>Don’t</strong>
            </p>
            <ul>
              <li>Ask “what’s a client worth to you?”</li>
              <li>Push to get their partner on the call.</li>
              <li>Say “pack”. Say “10 clients”.</li>
              <li>Chase, hype or pressure.</li>
            </ul>
          </div>
          <p className="crm-coach-note">
            <strong>No-show?</strong> Send one text: “Looks like today got away from you. Here’s a
            link to rebook if you’d still like to chat.” Then leave it.
          </p>
        </Section>
        {tab === 0 && earlier.length > 0 && (
          <details className="crm-prep-reference crm-previous-answers">
            <summary>Earlier saved answers</summary>
            {earlier.map(([key, value]) => (
              <p key={key}>
                <strong>{FIRM_CALL_ANSWER_LABELS[key] ?? key.replaceAll("_", " ")}:</strong> {value}
              </p>
            ))}
            {previous.status !== "saved" && (
              <button
                type="button"
                className="crm-save-status"
                onClick={() => void previous.flush()}
              >
                {firmSaveLabel(previous.status, previous.protected)}
              </button>
            )}
          </details>
        )}
        <nav className="crm-readalong-navigation" aria-label="Continue call guide">
          {tab > 0 && (
            <button
              type="button"
              aria-label={`Previous section: ${tabs[tab - 1]}`}
              onClick={() => {
                selectTab(tab - 1);
                tabListRef.current
                  ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                  [tab - 1]?.focus();
              }}
            >
              <span aria-hidden="true">←</span> {tabs[tab - 1]}
            </button>
          )}
          {tab < tabs.length - 1 && (
            <button
              type="button"
              className="crm-readalong-next"
              aria-label={`Next section: ${tabs[tab + 1]}`}
              onClick={() => {
                selectTab(tab + 1);
                tabListRef.current
                  ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                  [tab + 1]?.focus();
              }}
            >
              Next: {tabs[tab + 1]} <span aria-hidden="true">→</span>
            </button>
          )}
        </nav>
      </div>
      <aside className="crm-readalong-notes" aria-label="Call notepad">
        <FirmAutosavedNotes form={notes} />
      </aside>
    </div>
  );
}
function Section({
  number,
  title,
  active,
  idBase,
  children,
}: {
  number: number;
  title: string;
  active: boolean;
  idBase: string;
  children: ReactNode;
}) {
  return (
    <section
      className="crm-readalong-section"
      role="tabpanel"
      hidden={!active}
      id={`${idBase}-panel-${number - 1}`}
      aria-labelledby={`${idBase}-tab-${number - 1}`}
      tabIndex={0}
    >
      <h3>
        <span>{number}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}
function Question({
  children,
  hint,
  action,
}: {
  children: ReactNode;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <li>
      <p>{children}</p>
      {hint && <p className="crm-question-hint">{hint}</p>}
      {action}
    </li>
  );
}
function Script({ children }: { children: ReactNode }) {
  return (
    <div className="crm-script">
      <p>“{children}”</p>
    </div>
  );
}
