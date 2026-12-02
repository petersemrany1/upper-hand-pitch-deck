// Reads a reply with AI (Lovable AI gateway, the same one invoices use).
// Only the message text is sent: no name, phone number or other details.
import { intentPrompt, isReplyIntent, ruleIntent, type ReplyIntent } from "./lead-auto-text-replies";
import { cleanWhen, hasWhen, ruleWhen, NO_WHEN, type When } from "./lead-callback-time";

export type ReadReply = { intent: ReplyIntent; source: "ai" | "rules"; when: When };

/** "When" only matters for "later"; the AI's reading first, keywords if it gave none. */
function whenFor(intent: ReplyIntent, body: string, fromAi: unknown): When {
  if (intent !== "later") return NO_WHEN;
  const ai = cleanWhen(fromAi);
  return hasWhen(ai) ? ai : ruleWhen(body);
}

export async function classifyReply(
  input: { body: string; sentText: string | null; answered: "intro" | "nudge" | "reply_ack"; business: "hair" | "legal"; now?: string },
  request: typeof fetch = fetch,
): Promise<ReadReply> {
  const ruled = ruleIntent(input.body, input.answered);
  const fallback = { intent: ruled, source: "rules" as const, when: whenFor(ruled, input.body, null) };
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
          { role: "system", content: intentPrompt(input.business, input.now) },
          {
            role: "user",
            content: JSON.stringify({ we_sent: input.sentText ?? "", their_reply: input.body.slice(0, 1000) }),
          },
        ],
      }),
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? "{}") as { intent?: unknown; when?: unknown };
    if (!isReplyIntent(parsed.intent)) return fallback;
    return { intent: parsed.intent, source: "ai", when: whenFor(parsed.intent, input.body, parsed.when) };
  } catch {
    return fallback;
  }
}
