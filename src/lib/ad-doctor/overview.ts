import { dayOf } from "./evidence";
import type { Event, Feed, VisitRecord, Row } from "./engine";
import { leaderboard, performanceTotals, priority, ratio } from "./leaderboard";

export function visitRecord(
  v: {
    lead_id: string | null;
    appointment_date: string | null;
    status?: string | null;
    outcome: string | null;
    disqualified_at: string | null;
  },
  booked: string | null,
  now = Date.now(),
): VisitRecord {
  const result = v.outcome ?? "";
  const excluded =
    !!v.disqualified_at ||
    ["cancelled", "canceled", "disqualified"].includes(result) ||
    v.status === "cancelled";
  const attended =
    ["show", "proceeded", "signed"].includes(result) || v.status === "showed";
  const missed =
    ["noshow", "no_show"].includes(result) || v.status === "no_show";
  return {
    lead: v.lead_id,
    booked: booked && Date.parse(booked) <= now ? dayOf(booked) : null,
    day: v.appointment_date,
    state: excluded
      ? "excluded"
      : attended
        ? "attended"
        : missed
          ? "missed"
          : "open",
  };
}

export function withinDates(feed: Feed, through: string): Feed {
  if (through === feed.today) return feed;
  return {
    ...feed,
    today: through,
    gaps: feed.gaps.filter((d) => d <= through),
  };
}

export function missingDays(feed: Feed, from: string) {
  if (!feed.start || feed.business === "partners") return null;
  const start = from > feed.start ? from : feed.start;
  if (feed.business === "legal")
    return feed.gaps.filter((day) => day >= start && day < feed.today).length;
  const days = new Set(
    feed.delivery
      .filter((d) => d.day >= start && d.day < feed.today)
      .map((d) => d.day),
  );
  for (const d of feed.zeroSpendDays ?? []) {
    if (d >= start && d < feed.today) days.add(d);
  }
  return Math.max(
    0,
    (Date.parse(feed.today) - Date.parse(start)) / 86400000 - days.size,
  );
}

export function overview(feed: Feed, from: string, city: string, rows: Row[]) {
  const inRange = (day?: string | null) =>
    !!day && day >= from && day <= feed.today;
  const places = new Map(
    feed.ads.map((a) => [a.key, a.city.trim() || "Other"]),
  );
  const location = (e: Event) =>
    places.get(e.key) ?? (e.city.trim() || "Other");
  const events = [...feed.events, ...(feed.direct ?? [])];
  const cities = new Map(events.map((e) => [e.lead, location(e)]));
  const selected = (e: Event) =>
    inRange(e.day) && (!city || location(e) === city);
  const sources = [
    feed.events.filter((e) => e.key && selected(e)),
    feed.events.filter((e) => !e.key && selected(e)),
    (feed.direct ?? []).filter(selected),
  ];
  const leads = sources.flat();
  const counts = (list: Event[]) => {
    const booked = list.filter((e) => e.booked).length;
    const attended = list.filter(
      (e) =>
        e.booked &&
        e.showed &&
        !e.pending &&
        !e.missed &&
        inRange(e.outcomeDay),
    ).length;
    return {
      leads: list.length,
      booked,
      attended,
      rate: ratio(booked, list.length),
    };
  };
  const visits = (feed.appointments ?? []).filter(
    (v) => !city || (cities.get(v.lead ?? "") ?? "Other") === city,
  );
  const made = visits.filter((v) => inRange(v.booked));
  const due = visits.filter((v) => v.state !== "excluded" && inRange(v.day));
  const shows = due.filter((v) => v.state === "attended").length;
  const missed = due.filter((v) => v.state === "missed").length;
  const awaiting = due.filter(
    (v) => v.state === "open" && v.day! < feed.today,
  ).length;
  const today = due.filter(
    (v) => v.state === "open" && v.day === feed.today,
  ).length;
  const later = made.filter(
    (v) => v.state !== "excluded" && v.day && v.day > feed.today,
  );
  const group = leaderboard(rows, [], true, priority())[0];
  const ads = performanceTotals(group?.entries ?? []);
  const markets = [...new Set([...places.values(), ...cities.values()])].sort();
  const cityRows = markets
    .filter((c) => !city || city === c)
    .map((name) => {
      const active = leads.filter((e) => location(e) === name);
      const matches = rows.filter((a) => (a.city.trim() || "Other") === name);
      const metrics = performanceTotals(
        leaderboard(matches, [], true, priority())[0]?.entries ?? [],
      );
      return { name, ...counts(active), ads: metrics };
    });
  return {
    made: made.length,
    excluded: made.filter((v) => v.state === "excluded").length,
    shows,
    missed,
    awaiting,
    today,
    upcoming: later.length,
    markedLater: later.filter((v) => v.state !== "open").length,
    rate: ratio(shows, shows + missed),
    all: counts(leads),
    sources: sources.map(counts),
    ads,
    cityRows,
    markets,
    spendOk: !feed.unreliableSpend && !!feed.start,
    missingLead: due.filter(
      (v) => v.state === "missed" && !cities.has(v.lead ?? ""),
    ).length,
  };
}
