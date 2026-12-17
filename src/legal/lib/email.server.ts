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

export async function sendEmail(input: EmailInput): Promise<EmailResult> {
  const lovableKey = legalEnv["LOVABLE_API_KEY"];
  const resendKey = legalEnv["RESEND_API_KEY"];
  if (!lovableKey || !resendKey) {
    return { ok: false, error: "Email is not configured (missing keys)" };
  }
  return submitEmail(input, { key: resendKey, gateway: lovableKey }, false);
}

// A Resend-issued key authenticates directly. A Lovable connection credential
// authenticates via the gateway with this project's platform key.
export async function sendFirmHandover(input: EmailInput): Promise<EmailResult> {
  const key = legalEnv["RESEND_API_KEY"]?.trim();
  if (!key) return { ok: false, error: "The Legal handover email key is missing." };
  let gateway: string | undefined;
  if (!key.startsWith("re_")) {
    if (!key.startsWith("lovc_")) return { ok: false, error: "The Legal handover email key is invalid." };
    gateway = legalEnv["LOVABLE_API_KEY"] || process.env.LOVABLE_API_KEY;
    if (!gateway) return { ok: false, error: "The Legal handover email connection is missing its project key." };
  }
  try {
    return await submitEmail({ ...input, redactErrors: true }, { key, gateway }, true);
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
