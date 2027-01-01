import {
  windows,
  investigate,
  type Business,
  type Goal,
  type Row,
  type Event,
  type Stats,
  money,
} from "./engine";

export type Section =
  | "overview"
  | "cities"
  | "hooks"
  | "ads"
  | "missed"
  | "history"
  | "review";
export type Panel = "evidence" | "calls" | "ask" | "plan";
export type Slice =
  | "all"
  | "uncalled"
  | "missed"
  | "pending"
  | "booked"
  | "attended"
  | "paid";
export type Range = (typeof windows)[number];
export type View = {
  account?: Business;
  view?: Section;
  ad?: string;
  panel?: Panel;
  range?: Range;
  cityPeriod?: string;
  from?: string;
  to?: string;
  layout?: "city" | "combined";
  market?: string;
  goal?: Goal;
  group?: Slice;
  basis?: "work" | "leads";
  origin?: "cities" | "overview" | "ads" | "hooks" | "missed" | "history";
};
function member<T extends string | number>(
  values: readonly T[],
  value: unknown,
) {
  return values.find((x) => x === value);
}
export function readView(s: Record<string, unknown>): View {
  const account = member(["hair", "legal", "partners"] as const, s.account);
  const view = member(
    [
      "overview",
      "cities",
      "ads",
      "hooks",
      "missed",
      "history",
      "review",
    ] as const,
    s.view,
  );
  return {
    account,
    basis: member(["work", "leads"] as const, s.basis),
    view:
      account === "partners" && (view === "missed" || view === "cities")
        ? "overview"
        : view,
    ad:
      typeof s.ad === "string" && s.ad.startsWith("ad-") && s.ad.length <= 530
        ? s.ad
        : undefined,
    panel: member(["evidence", "calls", "ask", "plan"] as const, s.panel),
    range: member(windows, s.range),
    cityPeriod:
      view === "cities" &&
      typeof s.cityPeriod === "string" &&
      /^[a-z0-9-]{1,16}$/.test(s.cityPeriod)
        ? s.cityPeriod
        : undefined,
    from: typeof s.from === "string" ? s.from : undefined,
    to: typeof s.to === "string" ? s.to : undefined,
    layout: member(["city", "combined"] as const, s.layout),
    market:
      typeof s.market === "string" &&
      s.market.length <= 100 &&
      account !== "partners"
        ? s.market
        : undefined,
    goal: member(["auto", "volume", "margin", "retention"] as const, s.goal),
    group: member(
      [
        "all",
        "uncalled",
        "missed",
        "pending",
        "booked",
        "attended",
        "paid",
      ] as const,
      s.group,
    ),
    origin: member(
      ["overview", "cities", "ads", "hooks", "missed", "history"] as const,
      s.origin,
    ),
  };
}
// A direct link keeps its explicit selection. Entering Family Law from a
// different business starts with all recorded cities, including old campaigns.
export function boardSettings(view: View) {
  const legal = view.account === "legal";
  return {
    days: view.range ?? (legal ? 0 : 30),
    all: view.layout ? view.layout === "combined" : !legal,
  };
}
export const periodName = (n: number) =>
  n === 0 ? "All available history" : n === 1 ? "Today" : "Last " + n + " days";
export const activity = (r: Row) => r.now.leads > 0 || r.now.spend > 0;
export const groupNames: Record<Slice, string> = {
  all: "All enquiries",
  uncalled: "No linked call",
  missed: "Missed",
  pending: "Pending",
  booked: "Booked",
  attended: "Attended",
  paid: "Signed & paid",
};
export const belongs = (e: Event, g: Slice) =>
  ({
    all: true,
    uncalled: !e.calls.length,
    missed: e.missed || e.missedDates.length > 0,
    pending: e.pending,
    booked: e.booked,
    attended: e.showed,
    paid: e.paid,
  })[g];
export const count = (n: number, single: string, many = single + "s") =>
  n + " " + (n === 1 ? single : many);
export const asDay = (iso: string) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-AU", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  });
export const status = (r: Row) =>
  r.live === true
    ? "Active"
    : r.live === false
      ? "Not delivering"
      : "Status unknown";
export function labelFor(r: Row) {
  if (!activity(r)) return "No activity";
  switch (r.move.action) {
    case "Scale test":
      return "Test more spend";
    case "Pause review":
      return "Consider pausing";
    case "Review calls":
      return r.move.basis === "Partner quality"
        ? "Check sales"
        : "Check no-shows";
    case "Fix follow-up":
      return "Check follow-up";
    case "Retest":
      return "Compare history";
    case "Creative test":
      return "Test a new hook";
    case "Check":
      return "Verify results";
    default:
      return r.now.pending
        ? "Wait for results"
        : r.live === true
          ? "Hold steady"
          : "Monitor";
  }
}
export type Step = {
  title: string;
  why: string;
  button: string;
  panel: Panel | "studio";
  group?: Slice;
};
export function nextStep(r: Row, partner: boolean, today: string): Step {
  const a = r.now;
  const dates = r.events
    .filter((e) => e.pending && e.due)
    .map((e) => e.due!)
    .sort();
  const base: Step = {
    title: r.move.title,
    why: r.move.why,
    button: "Compare results",
    panel: "evidence",
  };
  if (!activity(r))
    return {
      ...base,
      title: "No activity in this period",
      why: "Check an earlier date range to see when this ad last ran.",
      button: "See ad history",
    };
  switch (r.move.action) {
    case "Fix follow-up":
      return {
        title: "Check follow-up before changing the ad",
        why:
          a.uncalled +
          " of " +
          a.leads +
          " enquiries have no call on record. Check whether the team reached them.",
        button: "Review enquiries",
        panel: "calls",
        group: "uncalled",
      };
    case "Review calls":
      if (r.move.basis === "Partner quality") return base;
      if (r.move.basis === "Single no-show") {
        const lead = r.events.find((e) => e.missed);
        const priorRecording = lead && investigate(lead).best;
        return {
          ...base,
          title: priorRecording
            ? "Check the call before the no-show"
            : "Review the missed appointment",
          button: priorRecording ? "Review calls" : "Review enquiry",
          panel: "calls",
          group: "missed",
        };
      }
      return {
        title: "Review the calls behind " + count(a.misses, "no-show"),
        why: "Listen for what the team promised and whether they confirmed the appointment time.",
        button: "Review calls",
        panel: "calls",
        group: "missed",
      };
    case "Monitor": {
      if (
        a.pending &&
        (!(partner ? a.paid : a.shows) ||
          a.pending >= (partner ? a.paid : a.shows))
      ) {
        const overdue = dates.filter((d) => d < today).length;
        const title = partner
          ? "Check which firms have paid"
          : overdue
            ? "Check " + count(overdue, "overdue appointment result")
            : "Wait for " + count(a.pending, "appointment result");
        const next = dates.find((d) => d >= today);
        return {
          title,
          why: partner
            ? "Payment is still unconfirmed for " +
              count(a.pending, "application") +
              ". Check receipts before judging the ad."
            : overdue
              ? "The appointment date has passed. Confirm attendance before you change spend."
              : (next ? "Next appointment " + asDay(next) + ". " : "") +
                (a.shows ? count(a.shows, "attendance") + " confirmed. " : "") +
                "Keep the budget unchanged until you know who showed up.",
          button: partner ? "Review applications" : "Review bookings",
          panel: "calls",
          group: "pending",
        };
      }
      if (!a.leads)
        return {
          ...base,
          title: "Check where the leads went",
          why:
            money(a.spend) +
            " spent with no matched enquiries. Check the form and CRM before replacing the creative.",
        };
      if (r.live === false)
        return {
          ...base,
          title: "Review the last run before relaunching",
          why: r.move.why,
        };
      return { ...base, title: "Keep the budget steady", why: r.move.why };
    }
    case "Creative test":
      return { ...base, button: "Build a variation", panel: "studio" };
    case "Pause review":
      return { ...base, button: "Review the case" };
    case "Scale test":
      return { ...base, button: "Review the test", panel: "plan" };
    case "Retest":
      return { ...base, button: "Compare runs" };
    default:
      return { ...base, button: "Check the numbers" };
  }
}
export function cashView(s: Stats, partner: boolean, guarded: boolean) {
  const net = s.amount !== null && !guarded ? s.amount - s.spend : null;
  return partner
    ? {
        label: "Paid repeat orders",
        value: s.repeatValue,
        hint: "Tracked separately from initial payments.",
      }
    : guarded
      ? {
          label: "After ad spend",
          value: null,
          hint: "Check data gaps before relying on this figure.",
        }
      : net === null
        ? {
            label: "After ad spend",
            value: null,
            hint: "One or more appointment prices are missing.",
          }
        : {
            label: "After ad spend",
            value: net,
            hint: "Before staff costs and overheads.",
          };
}
export function safeThumbnail(value: unknown) {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      /(^|\.)(fbcdn\.net|facebook\.com|cdninstagram\.com)$/.test(
        url.hostname,
      ) &&
      !Array.from(url.searchParams.keys()).some(
        (key) => key.toLowerCase() === "access_token",
      )
    )
      return url.href;
  } catch {
    /* Keep the ad even when no thumbnail is available. */
  }
  return undefined;
}
