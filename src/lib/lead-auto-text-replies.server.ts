// Reads a reply with AI (Lovable AI gateway, the same one invoices use).
// Only the message text is sent: no name, phone number or other details.
import { intentPrompt, isReplyIntent, ruleIntent, type ReplyIntent } from "./lead-auto-text-replies";

export async function classifyReply(
  input: { body: string; sentText: string | null; answered: "intro" | "nudge" | "reply_ack"; business: "hair" | "legal" },
  request: typeof fetch = fetch,
): Promise<{ intent: ReplyIntent; source: "ai" | "rules" }> {
  const fallback = { intent: ruleIntent(input.body, input.answered), source: "rules" as const };
  const key = process.env.LOVABLE_API_KEY;
  if (!key || !input.body.trim()) return fallback;
  try {
    const res = await request("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: intentPrompt(input.business) },
          {
            role: "user",
            content: JSON.stringify({ we_sent: input.sentText ?? "", their_reply: input.body.slice(0, 1000) }),
          },
        ],
      }),
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "{}") as { intent?: unknown };
    return isReplyIntent(parsed.intent) ? { intent: parsed.intent, source: "ai" } : fallback;
  } catch {
    return fallback;
  }
}
