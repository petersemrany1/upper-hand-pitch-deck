import { addDays } from "@/legal/lib/reporting-period";

import type { MatchReason } from "./attribution";
export type Business = "hair" | "legal" | "partners";
export const labels = {
  hair: "Hair Transplant",
  legal: "Family Law",
  partners: "BOLD partners",
};
export const windows = [0, 90, 60, 30, 14, 7, 3, 1] as const;
export const periods = (days: number) =>
  days === 0 ? "All available" : days === 1 ? "Today" : days + " days";
export type Call = {
  id: string;
  date: string;
  seconds: number;
  recorded: boolean;
  reviewed: boolean;
  topics: string[];
  analysis?: {
    seconds: number;
    evidence: string;
    hypothesis: string;
    test: string;
  };
};
export type Event = {
  day: string;
  key: string;
  lead: string;
  booked: boolean;
  showed: boolean;
  missed: boolean;
  pending: boolean;
  signed: boolean;
  sale: boolean;
  paid: boolean;
  renewal: number;
  amount: number | null;
  labour: number | null;
  calls: Call[];
  city: string;
  missedDates: string[];
  due?: string;
  outcomeDay?: string;
  approximate?: boolean;
  clinicEnquiry?: boolean;
  reason?: MatchReason;
};
export type Placement = {
  key: string;
  id: string;
  name: string;
  city: string;
  campaign: string;
  set: string;
  video?: string;
  thumbnail?: string;
  hasClip?: boolean;
  coverHash?: string;
  creative?: string;
  changed?: boolean;
  spendUnavailable?: boolean;
  unverifiedCost?: boolean;
  videoTest?: string;
  live?: boolean;
};
export type Delivery = {
  market?: string;
  imported?: boolean;
  day: string;
  key: string;
  spend: number;
  impressions: number;
  hooks?: number | null;
  holds?: number | null;
};
export type VisitRecord = {
  lead: string | null;
  booked: string | null;
  day: string | null;
  state: "attended" | "missed" | "open" | "excluded";
};
export type Feed = {
  // No contact details, names or recordings in the overview.
  appointments?: VisitRecord[];
  direct?: Event[];
  syncedAt?: string | null;
  zeroSpendDays?: string[];
  unreliableSpend?: boolean;
  business: Business;
  today: string;
  start: string | null;
  end: string | null;
  warnings: string[];
  gaps: string[];
  ads: Placement[];
  delivery: Delivery[];
  events: Event[];
  otherSources?: { day: string; city: string; count: number }[];
  reports?: {
    kind: string;
    date: string;
    title: string;
    name: string;
    why: string;
    from: string | null;
    through: string;
  }[];
  liveActions?: boolean;
  reviewError?: boolean;
  lastDelivery?: string | null;
  features?: { video: boolean; voice: boolean; calls: boolean };
};
export type Goal = "auto" | "margin" | "volume" | "retention";
export const goals: Record<Goal, string> = {
  auto: "Case by case",
  margin: "Profit",
  volume: "More shows",
  retention: "Partner quality",
};
export const money = (cents: number | null) =>
  cents === null
    ? "Unknown"
    : (cents / 100).toLocaleString("en-AU", {
        style: "currency",
        currency: "AUD",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
export const pct = (a: number, b: number) =>
  b > 0 ? Math.round((1000 * a) / b) / 10 + "%" : "—";
export const sum = (values: number[]) => values.reduce((s, v) => s + v, 0);
export const cents = (n: number) => Math.round(n * 100);
export function pairedName(s: string) {
  return s
    .toLowerCase()
    .replace(/(?:[\s_–—-]+copy(?:\s*\(?\d+\)?)?)+$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}
// Spend belongs to the ad, not individual appointments. Allocate it evenly
// across bookings, then use only dated, settled visits for the show rate.
export function showCost(
  spend: number,
  booked: number,
  resolved: number,
  attended: number,
) {
  if (
    !spend ||
    !booked ||
    !attended ||
    resolved < attended ||
    resolved > booked
  )
    return null;
  return (spend * resolved) / (booked * attended);
}
export function tally(
  delivery: Delivery[],
  events: Event[],
  from = "",
  through = "9999-12-31",
) {
  const spend = sum(delivery.map((d) => d.spend)),
    leadCount = events.length,
    booked = events.filter((e) => e.booked).length;
  const shows = events.filter((e) => e.showed).length,
    misses = events.filter((e) => e.missed).length;
  const pending = events.filter((e) => e.pending).length;
  const settled = events.filter(
    (e) =>
      e.booked &&
      !e.pending &&
      e.showed !== e.missed &&
      e.outcomeDay &&
      e.outcomeDay >= from &&
      e.outcomeDay <= through,
  );
  const resolved = settled.length,
    attended = settled.filter((e) => e.showed).length;
  const future = events.filter(
    (e) => e.booked && (e.due ?? e.outcomeDay ?? "") > through,
  ).length;
  const unknown = events.filter((e) => e.amount === null).length;
  const amount = unknown ? null : sum(events.map((e) => e.amount!));
  const labour = events.some((e) => e.labour === null)
    ? null
    : sum(events.map((e) => e.labour!));
  const calls = events.flatMap((e) => e.calls),
    topics: Record<string, number> = {};
  for (const e of events)
    for (const t of new Set(e.calls.flatMap((c) => c.topics)))
      topics[t] = (topics[t] ?? 0) + 1;
  const watched = delivery.filter((d) => d.hooks != null && d.holds != null);
  const hooks = sum(watched.map((d) => d.hooks!)),
    holds = sum(watched.map((d) => d.holds!)),
    impressions = sum(watched.map((d) => d.impressions));
  return {
    spend,
    leads: leadCount,
    booked,
    shows,
    misses,
    pending,
    unknown,
    amount,
    labour,
    impressions,
    hooks,
    holds,
    estimated: events.some((e) => e.approximate),
    signed: events.filter((e) => e.signed).length,
    sales: events.filter((e) => e.sale).length,
    paid: events.filter((e) => e.paid).length,
    repeatValue: sum(events.map((e) => e.renewal)),
    contribution:
      amount === null || labour === null ? null : amount - spend - labour,
    resolved,
    attended,
    future,
    cost: showCost(spend, booked, resolved, attended),
    calls: calls.length,
    reviewed: calls.filter((c) => c.reviewed).length,
    uncalled: events.filter((e) => !e.calls.length).length,
    topics: Object.entries(topics).sort((a, b) => b[1] - a[1]),
  };
}
export type Stats = ReturnType<typeof tally>;
export type Action =
  | "Check"
  | "Scale test"
  | "Pause review"
  | "Retest"
  | "Fix follow-up"
  | "Monitor"
  | "Creative test"
  | "Review calls";
export type Move = {
  action: Action;
  title: string;
  why: string;
  next: string;
  priority: number;
  basis: string;
};
export type Row = Placement & {
  frame?: string;
  now: Stats;
  life: Stats;
  prior: Stats;
  events: Event[];
  matches: string[];
  similar: string[];
  move: Move;
};
const decision = (
  action: Action,
  title: string,
  why: string,
  next: string,
  priority: number,
  basis: string,
): Move => ({ action, title, why, next, priority, basis });
const hold = (why: string, next: string) =>
  decision("Monitor", "Hold off on budget changes", why, next, 1, "Evidence");

// Wilson interval for a binary outcome. Zero purchases on a handful of leads
// is weak evidence. Compare to other ads, never to an average containing itself.
export function interval(k: number, n: number) {
  if (!n) return [0, 1];
  const z = 1.96,
    p = k / n,
    d = 1 + (z * z) / n,
    m = p + (z * z) / (2 * n),
    w = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return [Math.max(0, (m - w) / d), Math.min(1, (m + w) / d)];
}
export function diagnose(
  b: Business,
  a: Stats,
  l: Stats,
  peers: Stats,
  prior: Stats,
  problem: string,
  goal: Goal,
  live?: boolean,
): Move {
  const partner = b === "partners",
    win = partner ? a.paid : a.shows,
    otherWins = partner ? peers.paid : peers.shows;
  const unit = partner ? "signed, paying partner" : "confirmed attendance";
  const amount = partner ? "recorded payments" : "attendance value";
  if (!a.spend && !a.leads)
    return hold(
      "No activity in this period.",
      "Review the full history before restarting.",
    );
  if (!a.spend)
    return decision(
      "Check",
      "Find the missing spend",
      "Enquiries have no matching spend in this period.",
      "Check the ad ID, import dates and attribution delay.",
      6,
      "Data quality",
    );
  if (a.uncalled >= 3 && a.uncalled * 3 >= a.leads)
    return decision(
      "Fix follow-up",
      "Check the enquiries with no linked call",
      a.uncalled + " of " + a.leads + " enquiries have no linked call.",
      "Check the queue and missing call links. Compare after contact before blaming the ad.",
      8,
      "Lead response",
    );
  if (!partner && a.misses > 0 && a.misses >= a.shows && a.misses >= 2)
    return decision(
      "Review calls",
      "Check what happened before the no-shows",
      a.misses +
        " missed and " +
        a.shows +
        " attended. A booking alone earns no fee.",
      "Listen for the commitment and expectations on each call. Compare with attendees from this same ad.",
      8,
      "Attendance",
    );
  if (problem)
    return decision(
      "Check",
      "Verify the numbers first",
      problem,
      "Reconcile delivery and CRM matches before changing spend.",
      5,
      "Data quality",
    );
  if (a.pending && (win === 0 || a.pending >= win))
    return hold(
      a.pending +
        (a.pending === 1 ? " result is" : " results are") +
        " still pending.",
      "Recheck after appointments or payments resolve.",
    );
  if (a.unknown)
    return decision(
      "Check",
      "Verify the " + amount,
      a.unknown + " linked outcome(s) lack a reliable price or payment.",
      "Match each appointment to its pack or confirm the payment record.",
      6,
      "Revenue",
    );
  if (!a.leads)
    return hold(
      "Spend is linked but no CRM enquiries matched.",
      "Verify lead delivery and form tracking before testing a new opening.",
    );
  // A single missed booking is enough to inspect the call, never to infer
  // that the ad has stopped working. Avoid displacing data and pending checks.
  if (!partner && a.misses === 1 && !a.shows && !a.pending) {
    const earlier =
      l.shows > 0 && l.leads > a.leads
        ? " Before this period, " +
          l.shows +
          " of " +
          (l.leads - a.leads) +
          (l.leads - a.leads === 1
            ? " attended."
            : " people who enquired attended.")
        : " One missed visit is too little evidence to judge the ad.";
    return decision(
      "Review calls",
      "Check the missed appointment",
      (a.booked === 1
        ? "The only booking in this period was a no-show."
        : "One person missed their appointment.") + earlier,
      "Check whether the time, location and expectations were clear. Compare past results before deciding whether to run this ad again.",
      6,
      "Single no-show",
    );
  }
  const higher = l.leads > a.leads && (partner ? l.paid : l.shows) > win;
  const low = win === 0 && higher;
  if (low)
    return decision(
      "Retest",
      live === false
        ? "Check the earlier results before restarting"
        : "Compare the earlier results before changing spend",
      (partner ? "No new firms signed and paid" : "No one attended") +
        " from " +
        a.leads +
        (a.leads === 1 ? " enquiry" : " enquiries") +
        " in this period. Previously, " +
        (partner ? l.paid : l.shows) +
        " of " +
        (l.leads - a.leads) +
        (partner ? " firms signed and paid." : " people attended."),
      "Compare the audience, spend, form and response times. Retest the earlier combination if conditions are comparable.",
      6,
      "History",
    );
  if (!peers.leads || !otherWins || !peers.spend)
    return hold(
      "No comparable ad with a confirmed outcome in this market.",
      "Compare another period or accumulate a second run.",
    );
  const [lo, hi] = interval(win, a.leads),
    [plo, phi] = interval(otherWins, peers.leads);
  const per = a.spend / a.leads,
    otherPer = peers.spend / peers.leads;
  // Require independent observed results in addition to the rate screen.
  // These guardrails are proposed review settings, not user financial targets.
  const proven =
      win >= 3 && otherWins >= 3 && !a.pending && lo / per > phi / otherPer,
    weak = a.leads >= 10 && otherWins >= 3 && hi / per < plo / otherPer;
  const perVisit = (x: Stats) =>
    x.cost === null
      ? "No settled cost per show"
      : (x.resolved < x.booked ? "Estimated " : "") +
        money(Math.round(x.cost)) +
        " per show from " +
        x.attended +
        " attendances in " +
        x.resolved +
        " recorded outcomes";
  const check = !partner
    ? perVisit(a) + ". Peers: " + perVisit(peers) + "."
    : money(a.spend) +
      " ÷ " +
      win +
      " = " +
      money(win ? Math.round(a.spend / win) : null) +
      " per " +
      unit +
      ". Peers: " +
      money(Math.round(peers.spend / otherWins)) +
      ".";
  const hasCosts = a.contribution !== null && a.labour !== null && !partner;
  if (goal === "retention" && !partner)
    return decision(
      "Review calls",
      "Verify partner feedback first",
      a.sales +
        " sales confirmed from " +
        a.shows +
        " shows. Other sale outcomes may be missing.",
      "Request missing outcomes before comparing close rates. Attendance fees stay unchanged.",
      5,
      "Partner quality",
    );
  if (weak && live === true && hasCosts && a.contribution! <= 0 && !a.pending)
    return decision(
      "Pause review",
      "Review a pause before more spend",
      win
        ? check
        : money(a.spend) +
            " with no " +
            unit +
            " across " +
            a.leads +
            " enquiries. Even the upper estimate trails comparable ads.",
      "Check audience and form changes, linked calls and booking delays. Pause only if those checks agree.",
      7,
      "Cost per outcome",
    );
  if (proven && win && live === false)
    return decision(
      "Retest",
      "Retest this previous performer",
      check,
      "Recreate the last audience and offer for a capped comparison against the current control.",
      6,
      "Historical performance",
    );
  if (proven && win && (partner || !hasCosts || goal === "retention"))
    return decision(
      "Check",
      partner
        ? "Check fulfilment costs before scaling"
        : "Complete the delivery costs first",
      check,
      partner
        ? "Compare the cost of delivering these packs with actual receipts."
        : "Check staff costs and booking bonuses before increasing spend.",
      6,
      "Cost coverage",
    );
  if (proven && win && hasCosts && a.contribution! > 0 && live === true) {
    const down = prior.cost !== null && a.cost !== null && a.cost > prior.cost;
    if (down)
      return hold(
        "Recent cost per attendance is higher than the previous period.",
        "Confirm the trend and capacity before increasing spend.",
      );
    return decision(
      "Scale test",
      "Test more spend on this ad",
      check + " Estimated contribution " + money(a.contribution) + ".",
      "Confirm partner capacity. Run one capped increase against unchanged creative and compare incremental profit once consults finish.",
      9,
      goal === "volume" ? "Attendance volume" : "Positive contribution",
    );
  }
  if (
    a.hooks &&
    peers.hooks &&
    a.impressions &&
    peers.impressions &&
    interval(a.hooks, a.impressions)[1] <
      interval(peers.hooks, peers.impressions)[0] &&
    a.hooks <= a.impressions &&
    peers.hooks <= peers.impressions
  )
    return decision(
      "Creative test",
      "Test a different opening",
      "Three-second plays ÷ impressions: " +
        pct(a.hooks, a.impressions) +
        " versus " +
        pct(peers.hooks, peers.impressions) +
        " for peers. This is a clue, not a cause.",
      "Keep the body, offer and audience fixed. Judge the test on " +
        unit +
        " and costs.",
      5,
      "Attention",
    );
  return hold(
    win
      ? check + " The evidence for a spend change is inconclusive."
      : "No " + unit + " yet. The comparison is inconclusive.",
    "Check the full history and test one variable at a time.",
  );
}
export function compare(feed: Feed, days: number, city: string, goal: Goal) {
  const from = days ? addDays(feed.today, 1 - days) : "",
    prior = days ? addDays(from, -days) : "";
  const ads = feed.ads.filter(
    (a) => !city || (a.city.trim() || "Other") === city,
  );
  const inPeriod = (day: string) => day >= from && day <= feed.today;
  const grouped = <T extends { key: string }>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const item of list) {
      if (!m.has(item.key)) m.set(item.key, []);
      m.get(item.key)!.push(item);
    }
    return m;
  };
  const de = grouped(feed.delivery),
    ev = grouped(feed.events);
  const slices = ads.map((a) => {
    const d = de.get(a.key) ?? [],
      e = ev.get(a.key) ?? [];
    const current = d.filter((x) => inPeriod(x.day)),
      events = e.filter((x) => inPeriod(x.day));
    return {
      ...a,
      unverifiedCost: !!feed.unreliableSpend,
      events,
      current,
      now: tally(current, events, from, feed.today),
      life: tally(
        d.filter((x) => x.day <= feed.today),
        e.filter((x) => x.day <= feed.today),
        "",
        feed.today,
      ),
      prior: tally(
        d.filter((x) => x.day >= prior && x.day < from),
        e.filter((x) => x.day >= prior && x.day < from),
        prior,
        from ? addDays(from, -1) : feed.today,
      ),
    };
  });
  const gaps = feed.gaps.filter((x) => !from || x >= from),
    warnings = [...feed.warnings];
  if (gaps.length)
    warnings.push(
      gaps.length + " unverified date(s), starting " + gaps[0] + ".",
    );
  if (from && feed.start && feed.start > from)
    warnings.push("Recorded delivery starts after the selected start date.");
  const unmatched = feed.events.filter(
    (e) =>
      !e.key &&
      inPeriod(e.day) &&
      (!city || (e.city.trim() || "Other") === city),
  );
  const matched = slices.flatMap((s) => s.events);
  const other = sum(
    (feed.otherSources ?? [])
      .filter(
        (g) =>
          inPeriod(g.day) && (!city || city === (g.city.trim() || "Other")),
      )
      .map((g) => g.count),
  );
  const breakdown = (list: Event[]) => {
    const groups = new Map<MatchReason, number>();
    for (const e of list)
      if (e.reason) groups.set(e.reason, (groups.get(e.reason) ?? 0) + 1);
    return [...groups].sort((a, b) => b[1] - a[1]);
  };
  const missed = unmatched.length;
  if (missed)
    warnings.push(
      missed +
        (missed === 1 ? " enquiry has" : " enquiries have") +
        " no confirmed ad. See why.",
    );
  for (const s of slices) {
    if (s.spendUnavailable && s.now.leads)
      warnings.push(
        "Meta export confirms “" +
          s.name +
          "”. Spend is unavailable and excluded from costs.",
      );
  }
  const historic = (source: (typeof slices)[number]) => {
    // A paused contender in the same market must beat the current ad on
    // outcome yield even at the lower end of its uncertainty interval.
    const hit = (x: Stats) => (feed.business === "partners" ? x.paid : x.shows);
    const n = source.now;
    if (
      !days ||
      feed.gaps.length ||
      warnings.length ||
      !n.leads ||
      !n.spend ||
      n.pending ||
      n.uncalled > 0
    )
      return;
    const upper = (interval(hit(n), n.leads)[1] * n.leads) / n.spend;
    return slices
      .filter(
        (o) =>
          o.key !== source.key &&
          o.live === false &&
          o.city === source.city &&
          o.campaign === source.campaign &&
          o.life.spend > 0 &&
          o.life.leads > 0 &&
          hit(o.life) > 0 &&
          o.life.pending === 0 &&
          o.life.unknown === 0 &&
          (feed.business === "partners" || (o.life.contribution ?? 0) > 0) &&
          (interval(hit(o.life), o.life.leads)[0] * o.life.leads) /
            o.life.spend >
            upper,
      )
      .sort(
        (a, b) => hit(b.life) / b.life.spend - hit(a.life) / a.life.spend,
      )[0];
  };
  const rows: Row[] = slices
    .map(({ current, ...a }) => {
      const others = slices.filter(
        (p) =>
          p.key !== a.key &&
          p.city === a.city &&
          p.campaign === a.campaign &&
          (!a.video || p.video !== a.video),
      );
      const peers = tally(
        others.flatMap((o) => o.current),
        others.flatMap((o) => o.events),
        from,
        feed.today,
      );
      const matches = feed.ads
        .filter((o) => o.key !== a.key && a.video && o.video === a.video)
        .map((o) => o.key);
      const similar = feed.ads
        .filter(
          (o) =>
            o.key !== a.key &&
            !matches.includes(o.key) &&
            pairedName(o.name) === pairedName(a.name),
        )
        .map((o) => o.key);
      const issue =
        warnings[0] ||
        (feed.gaps.length ? "Earlier spend history has gaps." : "") ||
        (!a.id
          ? "Missing Meta ID."
          : a.live === undefined
            ? "Delivery status is unknown for this ad."
            : "");
      const move = diagnose(
        feed.business,
        a.now,
        a.life,
        peers,
        a.prior,
        issue,
        goal,
        a.live,
      );
      const earlier =
        a.live &&
        move.action !== "Review calls" &&
        move.action !== "Fix follow-up" &&
        move.action !== "Scale test"
          ? historic({ ...a, current })
          : undefined;
      if (earlier) {
        const results =
          feed.business === "partners" ? earlier.life.paid : earlier.life.shows;
        return {
          ...a,
          matches,
          similar,
          move: decision(
            "Retest",
            "Test the earlier “" + earlier.name + "” ad",
            money(earlier.life.spend) +
              " ÷ " +
              results +
              " confirmed outcomes = " +
              money(Math.round(earlier.life.spend / results)) +
              " each across available history. This ad had " +
              (feed.business === "partners" ? a.now.paid : a.now.shows) +
              " from " +
              money(a.now.spend) +
              ".",
            "Review the offer, audience and form. Run a capped comparison before filming anything new.",
            9,
            "Previous winner",
          ),
        };
      }
      if (
        (matches.length || similar.length) &&
        ["Scale test", "Pause review"].includes(move.action)
      )
        return {
          ...a,
          matches,
          similar,
          move: decision(
            "Check",
            "Compare the other uploads first",
            matches.length +
              " shared video ID(s) and " +
              similar.length +
              " possible name match(es).",
            "Check combined history and keep different audiences separate before changing spend.",
            7,
            "Creative history",
          ),
        };
      return { ...a, matches, similar, move };
    })
    .sort(
      (a, b) =>
        Number(!!(b.now.spend || b.now.leads)) -
          Number(!!(a.now.spend || a.now.leads)) ||
        b.move.priority - a.move.priority ||
        (goal === "volume"
          ? b.now.shows - a.now.shows
          : goal === "retention"
            ? b.now.sales - a.now.sales
            : 0) ||
        Math.abs(b.now.contribution ?? b.now.spend) -
          Math.abs(a.now.contribution ?? a.now.spend),
    );
  return {
    rows,
    warnings,
    from,
    attribution: {
      other,
      recovered: breakdown(matched),
      unresolved: breakdown(unmatched),
    },
    unmatched: tally([], unmatched, from, feed.today),
    totals: tally(
      slices.flatMap((s) => s.current),
      matched,
      from,
      feed.today,
    ),
  };
}

// Only calls before the missed appointment are evidence of the original pitch.
// A conversation after a no-show may explain it but cannot predict it.
export function investigate(e: Event) {
  const date = [...e.missedDates].sort().at(-1);
  const before = e.calls.filter((c) => date && c.date < date);
  const later = e.calls.filter((c) => date && c.date >= date);
  const best = before
    .filter((c) => c.recorded)
    .sort((a, b) => b.seconds - a.seconds)[0];
  const topics = [...new Set(before.flatMap((c) => c.topics))];
  const next = topics.includes("Expectations")
    ? "Compare what the prospect expected with the ad and the form."
    : topics.includes("Timing") || topics.includes("Travel")
      ? "Check whether the time and location were agreed before booking."
      : topics.includes("Deposit")
        ? "Check how the deposit and attendance policy were explained."
        : "Check the commitment, confirmation and any subsequent contact.";
  return {
    best: best?.id ?? null,
    prior: before.length,
    after: later.length,
    topics,
    next: !date
      ? "Missed date unavailable. Check appointment history."
      : !before.length
        ? "No earlier dated call. Check same-day contact and the booking source."
        : next,
  };
}
export function afterAction(feed: Feed, key: string, applied: string) {
  const days =
    Math.floor((Date.parse(feed.today) - Date.parse(applied)) / 86400000) - 1;
  if (!Number.isFinite(days) || days < 1) return null;
  const d = Math.min(30, days),
    start = addDays(applied, -d),
    end = addDays(applied, d);
  if (
    !feed.start ||
    feed.start > start ||
    !feed.end ||
    feed.end < end ||
    feed.gaps.some((v) => v >= start && v <= end)
  )
    return null;
  const window = (from: string, to: string) => {
    const inWindow = (item: Event | Delivery) =>
      item.key === key && item.day >= from && item.day <= to;
    return tally(
      feed.delivery.filter(inWindow),
      feed.events.filter(inWindow),
      from,
      to,
    );
  };
  return {
    days: d,
    before: window(start, addDays(applied, -1)),
    after: window(addDays(applied, 1), end),
  };
}
