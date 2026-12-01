/**
 * Search the Hair lead list by name or phone, so reps can text or call people
 * who have no conversation yet. Pure helpers: the query is built here and the
 * rows are ranked here, so both can be tested without a database.
 */
export type LeadRow = { id: string; first_name: string | null; last_name: string | null; phone: string | null };
export type LeadHit = { id: string; name: string; phone: string };

// PostgREST `or` filters treat , ( ) as syntax and * % as wildcards.
const clean = (s: string) => s.replace(/[,()*%\\:"']/g, " ").trim();

/** Digits to match against stored numbers (+614…, 04…, 4…): drop a leading 0 or 61. */
export function phoneDigits(q: string): string {
  const d = q.replace(/\D/g, "");
  if (d.startsWith("61")) return d.slice(2);
  if (d.startsWith("0")) return d.slice(1);
  return d;
}

/** The `or` filter for meta_leads, or null when the search is too short. */
export function leadSearchFilter(q: string): string | null {
  const text = clean(q).toLowerCase();
  const digits = phoneDigits(q);
  const words = text.split(/\s+/).filter((w) => w.length > 0 && !/^\d+$/.test(w));
  const parts: string[] = [];
  if (digits.length >= 4) parts.push(`phone.ilike.*${digits}*`);
  // Long words are matched on their first three letters so a typo later in the
  // word ("Betridge" for "Bettridge") still finds the lead; ranking checks the rest.
  const stem = (w: string) => (w.length >= 5 ? w.slice(0, 3) : w);
  if (words.length === 1 && words[0].length >= 2) {
    const w = words[0];
    parts.push(`first_name.ilike.*${w}*`, `last_name.ilike.*${w}*`);
    if (w.length >= 5) parts.push(`first_name.ilike.${stem(w)}*`, `last_name.ilike.${stem(w)}*`);
  } else if (words.length >= 2) {
    const [first, ...rest] = words;
    const last = rest.join(" ");
    parts.push(
      `and(first_name.ilike.*${stem(first)}*,last_name.ilike.*${stem(last)}*)`,
      `and(first_name.ilike.*${stem(last)}*,last_name.ilike.*${stem(first)}*)`,
      // Whole name typed into one field ("Jake Betridge" as first_name).
      `first_name.ilike.*${words.join(" ")}*`,
    );
  }
  return parts.length ? parts.join(",") : null;
}

const tail = (phone: string) => phone.replace(/\D/g, "").slice(-9);

/** Edit distance, stopping early once it is over `max`. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...row) > max) return false;
    prev = row;
  }
  return prev[b.length] <= max;
}

/** 0 = in the name as typed, 1 = close spelling (one slip, two for long words), -1 = no. */
function wordMatch(word: string, name: string): number {
  if (name.includes(word)) return 0;
  if (word.length < 4) return -1;
  const max = word.length >= 8 ? 2 : 1;
  return name.split(/[\s-]+/).some((part) => within(word, part, max)) ? 1 : -1;
}

/**
 * Keep leads whose full name or number matches, one per phone number, best
 * matches first, skipping numbers already shown as conversations.
 */
export function rankLeadHits(rows: LeadRow[], q: string, shownPhones: Iterable<string | null>, limit = 15): LeadHit[] {
  const text = clean(q).toLowerCase().replace(/\s+/g, " ");
  const words = text.split(" ").filter((w) => w && !/^\d+$/.test(w));
  const digits = phoneDigits(q);
  const shown = new Set([...shownPhones].map((p) => tail(p ?? "")).filter((t) => t.length >= 6));
  const seen = new Set<string>();
  const scored: { hit: LeadHit; score: number; order: number }[] = [];
  rows.forEach((l, order) => {
    const name = [l.first_name, l.last_name].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const phone = (l.phone ?? "").trim();
    const t = tail(phone);
    if (!phone || t.length < 6 || shown.has(t) || seen.has(t)) return;
    const lower = name.toLowerCase();
    const byPhone = digits.length >= 4 && phone.replace(/\D/g, "").includes(digits);
    const fits = words.map((w) => wordMatch(w, lower));
    const byName = words.length > 0 && fits.every((f) => f >= 0);
    if (!byPhone && !byName) return;
    seen.add(t);
    const close = fits.some((f) => f > 0);
    const score = byPhone || !close ? (lower === text ? 0 : lower.startsWith(text) ? 1 : 2) : 3;
    scored.push({ hit: { id: l.id, name: name || phone, phone }, score, order });
  });
  return scored
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, limit)
    .map((s) => s.hit);
}

/** The same match the server applies to conversations, for instant local results. */
export function conversationMatches(
  c: { name: string; phone: string | null; organisation: string | null; preview: string | null },
  q: string,
): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [c.name, c.phone, c.organisation, c.preview].some((v) => v?.toLowerCase().includes(s));
}
