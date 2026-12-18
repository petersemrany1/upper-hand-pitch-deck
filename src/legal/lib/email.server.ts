// Ported from the Legal app (family-law-floater/src/lib/email.server.ts). Re-run the port script to refresh.
import { legalEnv } from "@/legal/runtime/env";
// Keep the Legal booking sender on its verified domain.
export const HANDOVER_FROM =
  legalEnv["HANDOVER_FROM_EMAIL"] ?? "Bold Marketing <bookings@bold-marketing.com.au>";
export const INTERNAL_ALERT_TO = legalEnv["INTERNAL_ALERT_EMAIL"] ?? "peter@gobold.com.au";

type EmailInput = {
  to: string[];
  cc?: string[];
  subject: string;
  html?: string;
  text?: string;
  from?: string;
  replyTo?: string;
  redactErrors?: boolean;
  idempotencyKey?: string;
  /** Base64 file contents (Resend attachments). */
  attachments?: { filename: string; content: string }[];
};

type EmailResult = { ok: boolean; error?: string; receipt?: string; status?: number };

// One key check for every Legal email. A Resend-issued key (re_) sends
// directly; a Lovable connection credential (lovc_) goes through the gateway
// with the project's platform key, which may live in either env.
function emailAuth(): { auth: { key: string; gateway?: string } } | { error: string } {
  const key = legalEnv["RESEND_API_KEY"]?.trim();
  if (!key) return { error: "Email is not configured (missing keys)" };
  if (key.startsWith("re_")) return { auth: { key } };
  const gateway = legalEnv["LOVABLE_API_KEY"] || process.env.LOVABLE_API_KEY;
  if (!gateway) return { error: "Email is not configured (missing keys)" };
  return { auth: { key, gateway } };
}

export async function sendEmail(input: EmailInput): Promise<EmailResult> {
  const a = emailAuth();
  if ("error" in a) return { ok: false, error: a.error };
  return submitEmail(input, a.auth, false);
}

export async function sendFirmHandover(input: EmailInput): Promise<EmailResult> {
  const a = emailAuth();
  if ("error" in a) return { ok: false, error: a.error };
  try {
    return await submitEmail({ ...input, redactErrors: true }, a.auth, true);
  } catch {
    return { ok: false, error: "Sending could not be confirmed. Check the Legal email log before sending again." };
  }
}

async function submitEmail(
  input: EmailInput,
  auth: { key: string; gateway?: string },
  requireReceipt: boolean,
): Promise<EmailResult> {
  const endpoint = auth.gateway ? "https://connector-gateway.lovable.dev/resend/emails" : "https://api.resend.com/emails";
  const response = await fetch(endpoint, {
    method: "POST",
    ...(input.idempotencyKey || requireReceipt ? { signal: AbortSignal.timeout(requireReceipt ? 20000 : 10000) } : {}),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${auth.gateway ?? auth.key}`,
      ...(auth.gateway ? { "X-Connection-Api-Key": auth.key } : {}),
      ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: input.from ?? HANDOVER_FROM,
      to: input.to,
      ...(input.cc?.length ? { cc: input.cc } : {}),
      subject: input.subject,
      ...(input.html ? { html: input.html } : {}),
      ...(input.text ? { text: input.text } : {}),
      ...(input.replyTo ? { reply_to: input.replyTo } : {}),
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
    }),
  });
  if (!response.ok) {
    const errorBody = await response.text();
    console.error(
      `[email] send failed [${response.status}]${input.redactErrors ? "" : `: ${errorBody}`}`,
    );
    return {
      ok: false,
      status: response.status,
      error: `Email send failed [${response.status}]${input.redactErrors ? "" : `: ${errorBody}`}`,
    };
  }
  if (requireReceipt) {
    const receipt = await response.json();
    if (typeof receipt?.id !== "string" || !receipt.id.trim()) {
      return { ok: false, error: "The email provider did not confirm sending. Check the Legal email log before sending again." };
    }
    return { ok: true, receipt: receipt.id };
  }
  return { ok: true };
}
