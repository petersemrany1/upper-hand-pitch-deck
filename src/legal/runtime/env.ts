// Legal app code reads its settings through this instead of process.env, so
// it only ever sees LEGAL_-prefixed values (TWILIO_AUTH_TOKEN reads
// LEGAL_TWILIO_AUTH_TOKEN). It can never pick up the Hair app's Twilio, Square
// or Stripe keys. Names that already start with LEGAL_ and the portal
// database connection pass through unchanged.
const PASSTHROUGH = new Set(["NODE_ENV", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"]);

export function legalEnvName(name: string): string {
  return PASSTHROUGH.has(name) || name.startsWith("LEGAL_") ? name : `LEGAL_${name}`;
}

const raw = (): Record<string, string | undefined> =>
  typeof process === "undefined" ? {} : (process.env as Record<string, string | undefined>);

// Legal keys can be added ahead of switch-over: until LEGAL_LIVE=true, Legal
// code sees none of them (only the portal database connection), so it can't
// call, text, email, charge or spend on AI from this app early.
// Plain settings (not keys) the Legal app needs and that are the same for
// everyone once boldfamilylaw.com.au points here. A LEGAL_ value overrides them.
// They only apply once LEGAL_LIVE is on.
const DEFAULTS: Record<string, string> = {
  LEGAL_APP_URL: "https://boldfamilylaw.com.au",
  LEGAL_BOLD_OFFER_ORIGIN: "https://boldfamilylaw.com.au",
  // Firm offers (Bold proposals signed in Annature). Live mode lets an admin's
  // "Create signing link" make a real (muted) Annature envelope; nothing is
  // sent by Annature itself. Offer reminders/SMS/email stay off (no
  // BOLD_SENDER_APPROVED / BOLD_OFFER_REMINDERS_ENABLED default).
  LEGAL_BOLD_OFFERS_MODE: "live",
  LEGAL_BOLD_OFFERS_LIVE_ENABLED: "true",
  LEGAL_BOLD_COMPANY_APPROVED: "true",
  // The reviewed proposal/agreement wording. A newer template in code needs
  // this bumped (on purpose) before it can be signed.
  LEGAL_BOLD_TEMPLATE_APPROVED_VERSION: "bold-combined-2026-10-21-v5",
  // Peter's Hair portal login: the only person who may countersign for Bold.
  LEGAL_BOLD_COUNTERSIGNER_USER_ID: "d9db9a1a-1c88-4668-9aee-72e2f4c3e66f",
  // Executed agreement + certificate download links (any *.annature.com.au).
  LEGAL_BOLD_ANNATURE_DOWNLOAD_HOSTS: "annature.com.au",
  // Senders for the older emailed-offer workflow (only used if its reminders
  // are switched on): Legal's Resend sender and the number Legal texts firms from.
  LEGAL_BOLD_OFFER_FROM_EMAIL: "Bold Marketing <bookings@bold-marketing.com.au>",
  LEGAL_BOLD_OFFER_SMS_FROM: "+61495051956",
};

const source = (): Record<string, string | undefined> => {
  // "auto" means "not set" (Lovable's secret form needs a value in every box).
  const env = Object.fromEntries(Object.entries(raw()).filter(([, v]) => v !== "auto"));
  if (/^\s*(true|1|yes|on)\s*$/i.test(env.LEGAL_LIVE ?? "")) {
    // Signs the conflict links in firm handover emails. Without its own value,
    // it's derived from this app's server key (never sent to browsers).
    // Firm-offer private links and the offer worker's doorbell are signed the
    // same way (links made with an old pasted secret stop opening).
    const derived: Record<string, string> = env.SUPABASE_SERVICE_ROLE_KEY
      ? {
          LEGAL_HANDOVER_LINK_SECRET: `legal-handover:${env.SUPABASE_SERVICE_ROLE_KEY}`,
          LEGAL_BOLD_OFFER_TOKEN_SECRET: `legal-bold-offer-token:${env.SUPABASE_SERVICE_ROLE_KEY}`,
          LEGAL_BOLD_OFFER_WORKER_SECRET: `legal-bold-offer-worker:${env.SUPABASE_SERVICE_ROLE_KEY}`,
        }
      : {};
    // Timed jobs here (Lovable's scheduler) sign with this app's own internal
    // secret, so Legal's doorbells accept it too.
    if (env.INTERNAL_FUNCTION_SECRET) derived.LEGAL_INTERNAL_FUNCTION_SECRET = env.INTERNAL_FUNCTION_SECRET;
    // Legal and Hair share one Twilio account: browser calling signs its tokens
    // with this app's proven API key pair rather than a separately pasted one.
    const sameTwilio = !!env.TWILIO_ACCOUNT_SID && env.LEGAL_TWILIO_ACCOUNT_SID === env.TWILIO_ACCOUNT_SID;
    if (sameTwilio && env.TWILIO_API_KEY_SID && env.TWILIO_API_KEY_SECRET)
      return {
        ...DEFAULTS,
        ...derived,
        ...env,
        LEGAL_TWILIO_API_KEY_SID: env.TWILIO_API_KEY_SID,
        LEGAL_TWILIO_API_KEY_SECRET: env.TWILIO_API_KEY_SECRET,
      };
    return { ...DEFAULTS, ...derived, ...env };
  }
  return Object.fromEntries(Object.entries(env).filter(([k]) => PASSTHROUGH.has(k) || k === "LEGAL_LIVE"));
};

export const legalEnv: Record<string, string | undefined> = new Proxy({} as Record<string, string | undefined>, {
  get(_, key) {
    return typeof key === "string" ? source()[legalEnvName(key)] : undefined;
  },
  has(_, key) {
    return typeof key === "string" && legalEnvName(key) in source();
  },
  ownKeys() {
    return Object.keys(source())
      .filter((k) => k.startsWith("LEGAL_") || PASSTHROUGH.has(k))
      .map((k) => (k.startsWith("LEGAL_") ? k.slice(6) : k));
  },
  getOwnPropertyDescriptor(_, key) {
    if (typeof key !== "string") return undefined;
    const value = source()[legalEnvName(key)];
    return value === undefined ? undefined : { value, enumerable: true, configurable: true, writable: false };
  },
  set() {
    return false;
  },
});
