import {
  showCost,
  type Row,
  type Placement,
  type Delivery,
  type Business,
} from "./engine";

export type VideoCounts = {
  id: string;
  impressions: number;
  hooks: number | null;
  holds: number | null;
};
export type Order =
  | "spend"
  | "leads"
  | "booked"
  | "rate"
  | "cpb"
  | "shows"
  | "cps"
  | "impressions"
  | "hooks"
  | "holds"
  | "hook"
  | "hold"
  | "paid"
  | "signed"
  | "cpp";
export type Sort = { by: Order; asc: boolean };
export const ratio = (n: number | null, d: number | null) =>
  n === null || d === null || !d ? null : n / d;
export const cash = (v: number | null) =>
  v === null
    ? "—"
    : "$" +
      (v / 100).toLocaleString("en-AU", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
export const percent = (v: number | null) =>
  v === null ? "—" : (v * 100).toFixed(1) + "%";
export const names: Record<Order, string> = {
  spend: "Spend",
  leads: "Enquiries",
  booked: "Booked",
  rate: "Book rate",
  cpb: "Cost / booking",
  shows: "Attended",
  cps: "Cost / show",
  signed: "Signed",
  paid: "Signed & paid",
  cpp: "Cost / firm",
  impressions: "Impressions",
  hooks: "3s plays",
  holds: "ThruPlays",
  hook: "Hook rate",
  hold: "Hold rate",
};
export function priority(partner = false): Sort {
  return { by: partner ? "paid" : "shows", asc: false };
}
const cheaperFirst = (by: Order) => ["cps", "cpb", "cpp"].includes(by);
// Clicking a different header starts with its best value. A second click
// reverses it. A third clears the override and restores the business outcome.
export function sortBy(by: Order, current: Sort, partner = false): Sort {
  const asc = cheaperFirst(by);
  if (current.by !== by) return { by, asc };
  return current.asc === asc ? { by, asc: !asc } : priority(partner);
}

export const market = (a: Placement) => a.city.trim() || "Other";
export function creative(a: Placement) {
  // A repeated label, ad set, or thumbnail is not evidence of identical footage.
  return a.video
    ? "video:" + a.video
    : a.creative
      ? "creative:" + a.creative
      : "ad:" + a.key;
}
export const codeFor = (a: Placement) =>
  a.video
    ? "Video " + a.video.slice(-6)
    : a.creative
      ? "Creative " + a.creative.slice(-6)
      : a.id
        ? "Ad " + a.id.slice(-6)
        : "ID unavailable";
export function importedVideo(
  delivery: Delivery[],
  from: string,
  today: string,
): VideoCounts[] {
  const records = new Map<string, VideoCounts>();
  for (const d of delivery) {
    if (d.day < from || d.day > today || (!d.spend && !d.impressions)) continue;
    let a = records.get(d.key);
    if (!a) {
      a = { id: d.key, impressions: 0, hooks: 0, holds: 0 };
      records.set(d.key, a);
    }
    a.impressions += d.impressions;
    for (const key of ["hooks", "holds"] as const) {
      const next = d[key];
      a[key] =
        a[key] === null ||
        next == null ||
        !Number.isSafeInteger(next) ||
        next < 0
          ? null
          : a[key] + next;
    }
  }
  return [...records.values()];
}
function summary(rows: Row[], counts: Map<string, VideoCounts>) {
  const sum = (
    key:
      | "leads"
      | "booked"
      | "shows"
      | "spend"
      | "paid"
      | "signed"
      | "pending"
      | "resolved"
      | "attended"
      | "future",
  ) => rows.reduce((s, r) => s + r.now[key], 0);
  const leads = sum("leads"),
    booked = sum("booked"),
    shows = sum("shows"),
    spend = sum("spend"),
    paid = sum("paid"),
    resolved = sum("resolved"),
    attended = sum("attended"),
    future = sum("future");
  const metrics = rows.map((r) => counts.get(r.id || r.key));
  const total = (key: "impressions" | "hooks" | "holds") =>
    metrics.every(
      (m) =>
        m && m[key] != null && m[key]! >= 0 && Number.isSafeInteger(m[key]),
    )
      ? metrics.reduce((s, m) => s + m![key]!, 0)
      : null;
  const impressions = total("impressions"),
    hooks = total("hooks"),
    holds = total("holds");
  const invalid = metrics.some(
    (m) =>
      m &&
      ((m.hooks != null && m.hooks > m.impressions) ||
        (m.holds != null && m.hooks != null && m.holds > m.hooks)),
  );
  const spendUnavailable = rows.some((r) => r.spendUnavailable);
  const cost = (n: number) =>
    !spendUnavailable &&
    !rows.some((r) => r.unverifiedCost) &&
    spend > 0 &&
    !rows.some((r) => !r.now.spend && r.now.leads)
      ? ratio(spend, n)
      : null;
  return {
    spendUnavailable,
    spend,
    leads,
    booked,
    shows,
    paid,
    signed: sum("signed"),
    pending: sum("pending"),
    rate: ratio(booked, leads),
    cpb: cost(booked),
    resolved,
    attended,
    future,
    cps:
      cost(booked) === null
        ? null
        : showCost(spend, booked, resolved, attended),
    cpp: cost(paid),
    impressions,
    hooks,
    holds,
    hook: invalid ? null : ratio(hooks, impressions),
    hold: invalid ? null : ratio(holds, hooks),
    invalid,
  };
}
export type CreativeRow = {
  id: string;
  source: Row;
  rows: Row[];
  stats: ReturnType<typeof summary>;
  markets: string[];
  rank: number | null;
};
export type CityGroup = { city: string; entries: CreativeRow[] };
export function matchesSearch(r: Row, term: string) {
  return (
    !term ||
    [r.city, r.name, r.campaign, r.set, r.id, r.video, r.creative].some((t) =>
      t?.toLowerCase().includes(term),
    )
  );
}

// Build the city index separately from the ranked placements. An empty
// section can link to earlier results without changing any period totals.
export function citySections(groups: CityGroup[], rows: Row[], term: string) {
  const sections = new Map(groups.map((group) => [group.city, group]));
  for (const row of rows) {
    const city = market(row);
    if (
      !sections.has(city) &&
      (row.life.leads || row.life.spend) &&
      matchesSearch(row, term)
    )
      sections.set(city, { city, entries: [] });
  }
  return [...sections.values()].sort(cityOrder);
}

function cityOrder(a: CityGroup, b: CityGroup) {
  return (
    Number(a.city === "Other") - Number(b.city === "Other") ||
    a.city.localeCompare(b.city)
  );
}

export function leaderboard(
  rows: Row[],
  videos: VideoCounts[],
  combined: boolean,
  sort: Sort,
  partner = false,
): CityGroup[] {
  const counts = new Map(videos.map((x) => [x.id, x]));
  const index = new Map<string, Map<string, Row[]>>();
  const cities = new Map<string, Set<string>>();
  for (const a of rows) {
    const id = creative(a),
      city = partner ? "BOLD partners" : combined ? "All cities" : market(a);
    if (!cities.has(id)) cities.set(id, new Set());
    cities.get(id)!.add(market(a));
    if (!index.has(city)) index.set(city, new Map());
    const group = index.get(city)!;
    if (!group.has(id)) group.set(id, []);
    group.get(id)!.push(a);
  }
  const out: CityGroup[] = [];
  for (const [city, group] of index) {
    const entries: CreativeRow[] = [];
    for (const [id, items] of group) {
      items.sort(
        (a, b) =>
          b.now.spend - a.now.spend ||
          a.name.localeCompare(b.name) ||
          a.key.localeCompare(b.key),
      );
      entries.push({
        id,
        source: items[0],
        rows: items,
        markets: [...cities.get(id)!].sort(),
        stats: summary(items, counts),
        rank: null,
      });
    }
    entries.sort((a, b) => {
      const x =
          sort.by === "spend" && a.stats.spendUnavailable
            ? null
            : a.stats[sort.by],
        y =
          sort.by === "spend" && b.stats.spendUnavailable
            ? null
            : b.stats[sort.by];
      if (x !== y) {
        if (x === null) return 1;
        if (y === null) return -1;
        return (sort.asc ? 1 : -1) * (x - y);
      }
      return (
        b.stats.booked - a.stats.booked ||
        (b.stats.rate ?? -1) - (a.stats.rate ?? -1) ||
        b.stats.leads - a.stats.leads ||
        b.stats.spend - a.stats.spend ||
        a.id.localeCompare(b.id)
      );
    });
    entries.forEach((e, i) => {
      if (
        e.stats[sort.by] !== null &&
        e.stats[sort.by] !== 0 &&
        (e.stats.leads || e.stats.spend || e.stats.impressions)
      )
        e.rank =
          i > 0 && entries[i - 1].stats[sort.by] === e.stats[sort.by]
            ? entries[i - 1].rank
            : i + 1;
    });
    out.push({ city, entries });
  }
  return out.sort(cityOrder);
}

// Combine the underlying placements once after the board's filters. An ad
// with spend but no shows still contributes to the blended booking cost.
// Costs and conversions with no recorded spend are excluded together.
export function blendedShowCost(entries: CreativeRow[]) {
  const unverified = entries.some((e) => e.rows.some((r) => r.unverifiedCost));
  let spend = 0,
    booked = 0,
    resolved = 0,
    attended = 0,
    future = 0,
    withoutShows = 0,
    coveredLeads = 0,
    missing = 0;
  for (const entry of entries) {
    for (const row of entry.rows) {
      const n = row.now;
      if (!n.spend && !n.leads && !n.booked) continue;
      if (row.spendUnavailable || !n.spend) {
        missing++;
        continue;
      }
      spend += n.spend;
      coveredLeads += n.leads;
      booked += n.booked;
      resolved += n.resolved;
      attended += n.attended;
      future += n.future;
      if (!n.attended) withoutShows += n.spend;
    }
  }
  return {
    spend,
    booked,
    resolved,
    attended,
    future,
    withoutShows,
    coveredLeads,
    missing,
    cpb: unverified ? null : ratio(spend, booked),
    cps: unverified ? null : showCost(spend, booked, resolved, attended),
  };
}

// Volume is the sum of the displayed creatives, even when an upload has
// no spend record. Cost calculations use only placements with known spend.
export function performanceTotals(entries: CreativeRow[]) {
  const cost = blendedShowCost(entries);
  const sum = (field: "leads" | "booked" | "shows" | "attended") =>
    entries.reduce((total, entry) => total + entry.stats[field], 0);
  const leads = sum("leads"),
    booked = sum("booked");
  return {
    spend: cost.missing && !cost.spend ? null : cost.spend,
    leads,
    booked,
    rate: ratio(booked, leads),
    cpb: cost.cpb,
    shows: sum("shows"),
    attended: sum("attended"),
    cps: cost.cps,
    cost,
  };
}
export type PerformanceTotals = ReturnType<typeof performanceTotals>;
export const showTargets: Partial<
  Record<Business, { goal: number; limit?: number }>
> = {
  hair: { goal: 16000, limit: 28000 },
  legal: { goal: 37000 },
};
export function showStatus(cost: number | null, business: Business) {
  const target = showTargets[business];
  if (!target || cost === null) return null;
  const cents = Math.round(cost);
  if (target.limit !== undefined && cents >= target.limit)
    return {
      tone: "high",
      label: cents === target.limit ? "At limit" : "Over limit",
    };
  if (cents > target.goal) return { tone: "watch", label: "Above goal" };
  return { tone: "good", label: "On target" };
}

export function formula(
  x: Pick<CreativeRow["stats"], "resolved" | "booked" | "attended" | "spend">,
) {
  return x.resolved === x.booked
    ? cash(x.spend) + " ÷ " + x.attended + " attended"
    : cash(x.spend) +
        " ÷ " +
        x.booked +
        " booked × " +
        x.resolved +
        " with results ÷ " +
        x.attended +
        " attended";
}
