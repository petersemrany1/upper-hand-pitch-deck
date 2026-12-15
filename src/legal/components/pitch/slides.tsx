// Ported from the Legal app (family-law-floater/src/components/pitch/slides.tsx). Re-run the port script to refresh.
import { motion } from "framer-motion";
import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  Clapperboard,
  Gift,
  Megaphone,
  Phone,
  PhoneCall,
  ShieldCheck,
} from "lucide-react";

import { DERISK_ILLUSTRATIVE, formatCurrency } from "./deck-utils";
import { ChapterLabel, Slide, SlideHeading, item } from "./SlideShell";

const INCLUDED = [
  {
    Icon: Clapperboard,
    title: "We create and film all the ads",
    copy: "On a regular basis. You don’t need to send us anything.",
  },
  {
    Icon: Megaphone,
    title: "Our brand, our ad spend",
    copy: "Facebook, Instagram and Google. That risk is on us.",
  },
  {
    Icon: Phone,
    title: "A proper phone call first",
    copy: "Every client speaks with our team before they’re booked.",
  },
  {
    Icon: BadgeCheck,
    title: "Every client can afford a lawyer",
    copy: "They have $750k+ in net assets, or $50k+ in savings plus a parenting matter. Or they’re eligible for JustFund.",
  },
  {
    Icon: CalendarCheck,
    title: "Deposit paid to book",
    copy: "So they’re serious about turning up. And they know your price before they meet you.",
  },
  {
    Icon: PhoneCall,
    title: "We call before the appointment",
    copy: "Not just a text to confirm.",
  },
];

export function OfferSlide({ pricePerShow }: { pricePerShow: number }) {
  return (
    <Slide>
      <motion.div variants={item} className="deck-offer-price">
        <p className="deck-offer-lead">Each vetted client costs</p>
        <p className="deck-offer-figure">
          {formatCurrency(pricePerShow)}
          <span className="deck-offer-gst">+ GST</span>
        </p>
        <p className="deck-offer-note">You only pay for the ones who show up.</p>
      </motion.div>
      <motion.div variants={item} className="deck-section-gap">
        <p className="deck-label">What’s included</p>
        <ul className="deck-offer-grid">
          {INCLUDED.map(({ Icon, title, copy }) => (
            <li key={title} className="deck-offer-item">
              <div className="deck-offer-icon">
                <Icon aria-hidden="true" />
              </div>
              <div>
                <h3 className="deck-offer-item-title">{title}</h3>
                <p className="deck-offer-item-copy">{copy}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="deck-offer-bonus">
          <Gift aria-hidden="true" />
          <span>
            <strong>Bonus: uncontested matters are free.</strong> If someone only needs a divorce,
            consent orders or a BFA, we still book them in, but you’re not charged for them.
          </span>
        </p>
      </motion.div>
    </Slide>
  );
}

export function DeRiskSlide({ matterValue }: { matterValue: number }) {
  const boxes = [
    { big: "10 clients", small: formatCurrency(DERISK_ILLUSTRATIVE) },
    { big: "Convert just 1", small: formatCurrency(matterValue) },
    { big: "2× your money", small: "already in front" },
  ];
  return (
    <Slide>
      <ChapterLabel>The Risk Sits With Us</ChapterLabel>
      <SlideHeading>Let's de-risk it.</SlideHeading>
      <motion.div variants={item} className="deck-risk-flow deck-section-gap">
        {boxes.map((b, i) => (
          <div key={b.big} className="deck-risk-step">
            <div className="deck-risk-card">
              <p className="deck-subheading">{b.big}</p>
              <p className="deck-copy">{b.small}</p>
            </div>
            {i < boxes.length - 1 && <ArrowRight className="deck-risk-arrow" aria-hidden="true" />}
          </div>
        ))}
      </motion.div>
      <motion.div variants={item} className="deck-guarantee deck-section-gap">
        <p className="deck-label text-primary">The Safety Net</p>
        <h3 className="deck-guarantee-title">Convert 0 of 10? We send 5 more — free.</h3>
        <p className="deck-copy">
          That's 15 deposit-paid, vetted clients for the same price. You need one to sign to be in
          front.
        </p>
        <p className="deck-guarantee-note">
          <ShieldCheck aria-hidden="true" />
          One-time offer — available on your first 10 clients only.
        </p>
      </motion.div>
    </Slide>
  );
}

const FAQ = [
  ["What if a client doesn't show?", "You don't pay. It doesn't count towards your clients."],
  [
    "Is this a referral fee?",
    "No. You're paying for an appointment, not a signed client. We take no share of your fees.",
  ],
  ["Are your team lawyers?", "No, and they never give legal advice. They qualify and hand over."],
  [
    "Whose ads are they?",
    "Ours. They run under our own brand and we carry the ad spend. Your firm's name never appears.",
  ],
  [
    "Which firms have you worked with?",
    "Confidentiality agreements prevent us naming them. The same protection applies to you.",
  ],
  [
    "Do I have to give a free consultation?",
    "For our clients, yes. We've already done the filtering you'd normally charge for.",
  ],
  ["Where's your team?", "Sydney, Australia."],
];

export function FaqSlide({ page = 0 }: { page?: 0 | 1 }) {
  return (
    <Slide>
      <ChapterLabel>Questions · {page + 1} of 2</ChapterLabel>
      <SlideHeading>Questions I Get Asked</SlideHeading>
      <motion.div variants={item} className="deck-faq deck-section-gap">
        {FAQ.slice(page * 4, page * 4 + 4).map(([q, a]) => (
          <div key={q} className="deck-faq-item">
            <h3 className="deck-subheading">{q}</h3>
            <p className="deck-copy">{a}</p>
          </div>
        ))}
      </motion.div>
    </Slide>
  );
}
