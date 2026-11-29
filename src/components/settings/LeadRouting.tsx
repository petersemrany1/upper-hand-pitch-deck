import { useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { supabase as legalDb } from "@/legal/integrations/supabase/client";
import { saveFocusCities, savePausedCities } from "@/legal/lib/call-queue";
import { BUSINESS_LABEL, type Business } from "@/lib/business";

const hairCities = [
  "Sydney",
  "Melbourne",
  "Byron",
  "Perth",
  "Brisbane",
  "Adelaide",
  "Gold Coast",
];
type Rule = "first" | "pause";
async function readCities(scope: Business, rule: Rule) {
  const key =
    scope === "legal"
      ? rule === "pause"
        ? "paused_cities"
        : "focus_cities"
      : rule === "pause"
        ? "paused_lead_locations"
        : "priority_lead_location";
  const { data, error } =
    scope === "legal"
      ? await legalDb
          .from("app_settings")
          .select("value")
          .eq("key", key)
          .maybeSingle()
      : await supabase
          .from("app_settings")
          .select("value")
          .eq("key", key)
          .maybeSingle();
  if (error) throw error;
  const value = data?.value;
  if (typeof value === "string") return value ? [value] : [];
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}
async function writeCities(scope: Business, rule: Rule, next: string[]) {
  if (scope === "legal")
    return rule === "pause" ? savePausedCities(next) : saveFocusCities(next);
  const cities = next.map((c) => c.toLowerCase());
  const { error } = await supabase
    .from("app_settings")
    .upsert(
      rule === "pause"
        ? { key: "paused_lead_locations", value: cities }
        : { key: "priority_lead_location", value: cities[0] ?? "" },
      { onConflict: "key" },
    );
  if (error) throw error;
}
function CityRule({
  scope,
  rule,
  known,
}: {
  scope: Business;
  rule: Rule;
  known: string[];
}) {
  const single = scope === "hair" && rule === "first";
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const lock = useRef(false);
  const q = useQuery({
    queryKey: ["settings-routing", scope, rule],
    queryFn: () => readCities(scope, rule),
  });
  const selected = q.data ?? [];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const cities = [
    ...new Map(
      [...selected, ...known].map((c) => [c.toLowerCase(), c]),
    ).values(),
  ].sort((a, b) => a.localeCompare(b));
  async function update(city: string, on: boolean) {
    if (lock.current || !q.isSuccess) return;
    lock.current = true;
    setBusy(true);
    setError(false);
    setMessage("Saving…");
    try {
      const latest = await readCities(scope, rule);
      const rest = latest.filter((c) => !same(c, city));
      await writeCities(
        scope,
        rule,
        on ? (single ? [city] : [...rest, city]) : rest,
      );
      await q.refetch({ throwOnError: true });
      setDraft("");
      setMessage("Saved");
    } catch (e) {
      setError(true);
      setMessage(
        e instanceof Error
          ? e.message
          : "Could not confirm this change. Reload and try again.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const title =
    rule === "pause"
      ? "Paused cities"
      : single
        ? "Priority city"
        : "Calling cities";
  return (
    <section className="settings-card">
      <div className="settings-bar">
        <h3>{title}</h3>
        <span role={error ? "alert" : "status"}>{message}</span>
      </div>
      <p>
        {rule === "pause"
          ? "Exclude selected cities from the call queue."
          : single
            ? "Call this city first. Other cities stay in the queue."
            : "Only call the selected cities. Leave all unticked to call every city."}
      </p>
      {q.isError ? (
        <p role="alert">
          Could not load this rule.{" "}
          <button onClick={() => q.refetch()}>Retry</button>
        </p>
      ) : q.isPending ? (
        <p role="status">Loading cities…</p>
      ) : (
        <>
          <div className="settings-city-grid">
            {cities.map((city) => (
              <label key={city.toLowerCase()}>
                <input
                  type="checkbox"
                  checked={selected.some((c) => same(c, city))}
                  disabled={busy}
                  onChange={(e) => void update(city, e.target.checked)}
                />
                {city}
              </label>
            ))}
          </div>
          {scope === "legal" && (
            <form
              className="settings-city-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim()) void update(draft.trim(), true);
              }}
            >
              <input
                aria-label={"Add city to " + title}
                placeholder="Another city"
                value={draft}
                maxLength={100}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button
                className="settings-secondary"
                disabled={
                  busy ||
                  !draft.trim() ||
                  selected.some((c) => same(c, draft.trim()))
                }
              >
                Add city
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
export function LeadRouting({
  hair,
  legal,
}: {
  hair: boolean;
  legal: boolean;
}) {
  const [scope, setScope] = useState<Business>(hair ? "hair" : "legal");
  const known = useQuery({
    queryKey: ["settings-legal-lead-cities"],
    enabled: legal && scope === "legal",
    queryFn: async () => {
      const { data, error } = await legalDb
        .from("client_leads")
        .select("city")
        .not("city", "is", null);
      if (error) throw error;
      return Array.from(
        new Set(
          data.map((r) => r.city?.trim()).filter((c): c is string => !!c),
        ),
      );
    },
  });
  const cities = scope === "hair" ? hairCities : (known.data ?? []);
  return (
    <>
      {hair && legal ? (
        <label className="settings-control">
          Business
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as Business)}
          >
            <option value="hair">Hair Transplants</option>
            <option value="legal">Legal</option>
          </select>
        </label>
      ) : (
        <h3>{BUSINESS_LABEL[scope]}</h3>
      )}
      {scope === "legal" && known.isError && (
        <p role="alert">
          City suggestions couldn’t load. You can still enter a city.{" "}
          <button onClick={() => known.refetch()}>Retry</button>
        </p>
      )}
      {(["first", "pause"] as const).map((rule) => (
        <CityRule key={scope + rule} scope={scope} rule={rule} known={cities} />
      ))}
    </>
  );
}
