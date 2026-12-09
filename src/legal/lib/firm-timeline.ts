// Portal-owned. Everything that happens to a firm outside texts, calls and notes:
// WhatsApp videos, contract steps, reminders, payments, invites and walkthrough views.
// Pure mapping so it can be tested; the reads live in firm-timeline.functions.ts.

export type TimelineKind = "whatsapp" | "contract" | "reminder" | "payment" | "meeting" | "video" | "scheduled";

export type TimelineItem = {
  id: string;
  at: string;
  kind: TimelineKind;
  title: string;
  /** The words that went out, when there are any (WhatsApp body). */
  body?: string;
  /** Short status, e.g. "Delivered", "Read", "Failed". */
  status?: string;
  tone?: "ok" | "warn" | "bad";
};

export type WaJobRow = {
  id: string;
  parent_id: string | null;
  phase: string | null;
  status: string;
  variant: string | null;
  reason: string | null;
  due_at: string | null;
  submitted_at: string | null;
  approved_at: string | null;
  updated_at: string | null;
  body: string | null;
};

const VIDEO_NAME: Record<string, string> = {
  after_hours: "after-hours video",
  business: "intro video",
  booked: "walkthrough video",
  personal_full: "personal video",
  personal_short: "personal video",
};

const WAITING = new Set(["queued", "review", "held", "call"]);
const STATUS_WORD: Record<string, { word: string; tone?: TimelineItem["tone"] }> = {
  accepted: { word: "Sent" },
  sending: { word: "Sending" },
  sent: { word: "Sent" },
  delivered: { word: "Delivered", tone: "ok" },
  read: { word: "Read", tone: "ok" },
  failed: { word: "Failed", tone: "bad" },
  unknown: { word: "Not confirmed", tone: "warn" },
};

export function waJobItems(rows: WaJobRow[]): TimelineItem[] {
  const out: TimelineItem[] = [];
  for (const r of rows) {
    const video = VIDEO_NAME[r.variant ?? ""] ?? "video";
    if (!r.parent_id) {
      if (r.submitted_at) {
        const s = STATUS_WORD[r.status] ?? { word: "Sent" };
        out.push({
          id: "wa-" + r.id,
          at: r.submitted_at,
          kind: "whatsapp",
          title: `WhatsApp ${video} sent`,
          body: r.body ?? undefined,
          status: s.word,
          tone: s.tone,
        });
      } else if (WAITING.has(r.status)) {
        out.push({
          id: "wa-" + r.id,
          at: r.due_at ?? r.updated_at ?? new Date().toISOString(),
          kind: "scheduled",
          title: r.status === "review" ? `WhatsApp ${video} is waiting for your approval` : `WhatsApp ${video} scheduled`,
          tone: r.status === "review" ? "warn" : undefined,
        });
      }
      continue;
    }
    // Follow-up texts show as normal texts once sent; only the pending ones need saying.
    if (!r.submitted_at && WAITING.has(r.status)) {
      out.push({
        id: "wa-" + r.id,
        at: r.due_at ?? r.updated_at ?? new Date().toISOString(),
        kind: "scheduled",
        title: r.status === "review" ? "Follow-up text is waiting for your approval" : "Follow-up text scheduled",
        tone: r.status === "review" ? "warn" : undefined,
      });
    }
  }
  return out;
}

/** The proposal's own activity log (Annature contract, invoices, payments). */
export function offerActivityItem(entry: { at: string; kind: string; note?: string }, i: string): TimelineItem | null {
  const k = entry.kind;
  const item = (kind: TimelineKind, title: string, tone?: TimelineItem["tone"]): TimelineItem => ({
    id: "offer-" + i,
    at: entry.at,
    kind,
    title,
    tone,
  });
  if (k === "Draft saved") return item("contract", "Proposal prepared");
  if (k === "Payment link ready") return null;
  if (k === "Payment request sent" || k === "Payment request failed")
    return { ...item("payment", k === "Payment request sent" ? "Payment link sent" : "Payment link couldn't be sent", k === "Payment request sent" && !entry.note?.includes("Couldn't") ? undefined : "bad"), ...(entry.note ? { body: entry.note } : {}) };
  if (k.startsWith("Invitation approved")) return item("contract", "Proposal sent");
  if (k.startsWith("Signing link requested")) return item("contract", "Signing link created");
  // "Emailed by Annature" comes from the proposal's own timestamp (see the reader), so skip the log copy.
  if (k.startsWith("Annature could not deliver")) return item("contract", "Contract email bounced · check the address", "bad");
  if (k.startsWith("Awaiting Peter")) return item("contract", "They signed the contract · your turn to countersign", "warn");
  if (k.startsWith("Both signatures verified")) return item("contract", "Contract fully signed", "ok");
  if (k.startsWith("Annature declined") || k.includes("voided")) return item("contract", "Contract declined or voided", "bad");
  if (k.startsWith("Delivery failed")) return item("contract", "Contract email didn't deliver", "bad");
  if (k.startsWith("Offer withdrawn")) return item("contract", "Proposal withdrawn");
  if (k.startsWith("Revision requested")) return item("contract", "Changes asked for on the proposal");
  if (k.startsWith("Reminders paused")) return item("reminder", "Reminders paused");
  if (k.startsWith("Eligible reminders resumed")) return item("reminder", "Reminders turned back on");
  if (k.startsWith("Onboarding call completed")) return item("meeting", "Onboarding call done", "ok");
  if (k.startsWith("Funded pack activated")) return item("payment", "Pack activated", "ok");
  const block = /^Block (\d+)[: ]+(.*)$/i.exec(k);
  if (block) {
    const [, n, rest] = block;
    if (/invoice ready/i.test(rest)) return item("payment", `Invoice ${n} sent`);
    if (/^partially_paid/i.test(rest)) return item("payment", `Part payment received (invoice ${n})`, "ok");
    if (/^paid/i.test(rest)) return item("payment", `Payment received (invoice ${n})`, "ok");
    if (/overdue|failed/i.test(rest)) return item("payment", `Invoice ${n} ${rest.replace(/_/g, " ")}`, "bad");
  }
  return null;
}

/** Reminders the proposal system sent (email or text). */
export function offerReminderItem(row: { id: string; step: string; channel: string; state: string; updated_at: string }): TimelineItem | null {
  if (row.state !== "submitted" || row.channel === "internal") return null;
  const how = row.channel === "sms" ? "texted" : "emailed";
  const title = /^\d+$/.test(row.step)
    ? `Contract reminder ${how}`
    : row.step === "block2"
      ? `Invoice 2 reminder ${how}`
      : row.step === "countersign"
        ? null
        : `Proposal update ${how}`;
  return title ? { id: "outbox-" + row.id, at: row.updated_at, kind: "reminder", title } : null;
}

/** Events from the older portal contracts. */
export function contractEventItem(row: { id: string; kind: string; detail: { kind?: string } | null; created_at: string }): TimelineItem | null {
  const map: Record<string, [TimelineKind, string, TimelineItem["tone"]?]> = {
    sent: ["contract", "Contract sent for signing"],
    viewed: ["contract", "They opened the contract"],
    signed: ["contract", "Contract signed", "ok"],
    declined: ["contract", "Contract declined", "bad"],
    voided: ["contract", "Contract voided", "bad"],
    sms_sent: ["reminder", "Contract link texted"],
    paid: ["payment", "Payment received", "ok"],
    b2_requested: ["payment", "Invoice 2 sent"],
    b2_charged: ["payment", "Invoice 2 card charged", "ok"],
  };
  if (row.kind === "reminder_sent")
    return {
      id: "contract-" + row.id,
      at: row.created_at,
      kind: "reminder",
      title: row.detail?.kind === "payment" ? "Payment reminder sent" : "Contract reminder sent",
    };
  const m = map[row.kind];
  return m ? { id: "contract-" + row.id, at: row.created_at, kind: m[0], title: m[1], tone: m[2] } : null;
}

export function watchItems(rows: { token: string; label: string | null; opened_at: string | null; played_at: string | null; watched_ms: number | null }[]): TimelineItem[] {
  const out: TimelineItem[] = [];
  for (const r of rows) {
    const name = r.label ? `“${r.label}”` : "the walkthrough video";
    if (r.played_at) {
      const mins = r.watched_ms ? Math.max(1, Math.round(r.watched_ms / 60_000)) : 0;
      out.push({ id: "watch-" + r.token, at: r.played_at, kind: "video", title: `Watched ${name}${mins ? ` · ${mins} min` : ""}`, tone: "ok" });
    } else if (r.opened_at) {
      out.push({ id: "watch-" + r.token, at: r.opened_at, kind: "video", title: `Opened ${name}` });
    }
  }
  return out;
}
