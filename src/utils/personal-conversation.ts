import { normalizeAUPhone } from "./phone";

// Attribute replies within one contact's conversation, separately for each sending line.
// Unattributed group traffic stays in All. A later sender cannot claim an earlier reply.
export type ConversationText = {
  id: string;
  group: string;
  at: string;
  line: string | null;
  direction: string;
  sender: string | null;
  recipient?: string | null;
  automated?: boolean;
  failed?: boolean;
};

export function personalTextIds(texts: ConversationText[], user: string) {
  const ids = new Set<string>();
  const history = new Map<string, Map<string, string | null>>();
  const ordered = [...texts].sort((a, b) => a.at.localeCompare(b.at));
  for (let start = 0; start < ordered.length; ) {
    let end = start + 1;
    while (end < ordered.length && ordered[end].at === ordered[start].at) end++;
    const changes = new Map<string, Map<string, string | null>>();
    const incoming: ConversationText[] = [];
    for (const m of ordered.slice(start, end)) {
      const line = m.line?.replace(/\D/g, "") || "";
      if (m.direction === "outbound") {
        const owner = m.automated ? null : (m.sender ?? null);
        if (owner === user) ids.add(m.id);
        if (m.failed) continue;
        let updates = changes.get(m.group);
        if (!updates) changes.set(m.group, (updates = new Map()));
        updates.set(
          line,
          updates.has(line) && updates.get(line) !== owner ? null : owner,
        );
      } else if (m.direction === "inbound") {
        incoming.push(m);
      }
    }
    for (const m of incoming) {
      if (m.recipient) {
        if (m.recipient === user) ids.add(m.id);
        continue;
      }
      const line = m.line?.replace(/\D/g, "") || "";
      const updates = changes.get(m.group);
      // Same-time sends have no reliable order relative to this reply.
      if (updates && (!line || updates.has(line) || updates.has(""))) continue;
      const prior = history.get(m.group);
      if (!prior) continue;
      let owner = prior.get(line);
      if (!line || (!prior.has(line) && prior.size === 1 && prior.has(""))) {
        const possible = new Set(prior.values());
        owner = possible.size === 1 ? [...possible][0] : null;
      }
      if (owner === user) ids.add(m.id);
    }
    for (const [group, updates] of changes) {
      let prior = history.get(group);
      if (!prior) history.set(group, (prior = new Map()));
      for (const [line, owner] of updates) {
        // A send on an unknown line could supersede any earlier sender.
        if (!line) {
          for (const [knownLine, lastOwner] of prior) {
            if (knownLine && lastOwner !== owner) prior.set(knownLine, null);
          }
        } else if (prior.get("") === null) prior.delete("");
        prior.set(line, owner);
      }
    }
    start = end;
  }
  return ids;
}

type LegalText = {
  id: string;
  thread_id: string | null;
  lead_id: string | null;
  phone: string | null;
  created_at: string;
  direction: string;
  sender_user_id: string | null;
  auto_text_kind?: string | null;
  from_number: string | null;
  delivery_status: string | null;
};
export function personalLegalTexts(
  messages: LegalText[],
  threads: Map<string, { lead_id: string | null; phone: string | null }>,
  user: string,
) {
  return personalTextIds(
    messages.map((m) => {
      const thread = threads.get(m.thread_id ?? "");
      const contact = m.lead_id ?? thread?.lead_id ?? m.thread_id ?? m.id;
      return {
        id: m.id,
        group: contact + "/" + normalizeAUPhone(m.phone || thread?.phone || ""),
        at: m.created_at,
        direction: m.direction,
        sender: m.sender_user_id,
        automated: !!m.auto_text_kind,
        line: m.direction === "outbound" ? m.from_number : null,
        failed: ["failed", "undelivered"].includes(m.delivery_status ?? ""),
      };
    }),
    user,
  );
}
