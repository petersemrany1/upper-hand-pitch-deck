import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Check, Loader2, MapPin, Search, X } from "lucide-react";
import type { MetaAdsApi } from "@/lib/meta-ads/api";
import type { Geo, Named } from "@/lib/meta-ads/model";

export function Field({
  label,
  hint,
  children,
  className = "",
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`ma-field ${className}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Notice({
  children,
  tone = "info",
}: {
  children: ReactNode;
  tone?: "info" | "warning" | "error" | "success";
}) {
  return (
    <div
      className={`ma-notice ma-notice-${tone}`}
      role={tone === "error" ? "alert" : "status"}
    >
      <AlertCircle size={17} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
export function CheckField({
  checked,
  onChange,
  title,
  description,
  warning = false,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  description?: string;
  warning?: boolean;
  disabled?: boolean;
}) {
  return (
    <label
      className={`ma-check ${warning && checked ? "ma-check-warning" : ""}`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <strong>{title}</strong>
        {description && <small>{description}</small>}
      </span>
    </label>
  );
}
export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <span className="ma-loading">
      <Loader2 className="ma-spin" size={17} />
      {label}
    </span>
  );
}
export const COUNTRIES = [
  ["AU", "Australia"],
  ["NZ", "New Zealand"],
  ["GB", "United Kingdom"],
  ["US", "United States"],
  ["CA", "Canada"],
  ["IE", "Ireland"],
  ["SG", "Singapore"],
  ["AE", "United Arab Emirates"],
  ["DE", "Germany"],
  ["FR", "France"],
  ["ES", "Spain"],
  ["IT", "Italy"],
  ["NL", "Netherlands"],
  ["JP", "Japan"],
] as const;
export function LocationPicker({
  api,
  value,
  onChange,
  excluded = false, localOnly=false,
}: {
  api: MetaAdsApi;
  value: Geo[];
  onChange: (v: Geo[]) => void;
  excluded?: boolean; localOnly?:boolean;
}) {
  const [query, setQuery] = useState(""),
    [country, setCountry] = useState("AU"),
    [type, setType] = useState("city"),
    [results, setResults] = useState<Geo[]>([]),
    [loading, setLoading] = useState(false),
    [error, setError] = useState("");
  const seq = useRef(0),
    id = useId();
  useEffect(() => {
    const request = ++seq.current;
    setResults([]);
    setError("");
    if (query.trim().length < 2) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      void api
        .request<Geo[]>("search", { kind: "locations", query, country, type })
        .then((rows) => {
          if (seq.current === request) setResults(rows);
        })
        .catch((e) => {
          if (seq.current === request) setError(e.message);
        })
        .finally(() => {
          if (seq.current === request) setLoading(false);
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [api, query, country, type]);
  return (
    <div className="ma-location-picker">
      <div className="ma-location-search">
        <Field label="Country">
          <select disabled={localOnly} value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRIES.map(([code, name]) => (
              <option value={code} key={code}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Location type">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="city">City + radius</option>
            {!localOnly&&<option value="region">State / region</option>}
            <option value="zip">Postcode</option>
            {!localOnly&&<option value="country">Whole country</option>}
          </select>
        </Field>
        <Field
          label={excluded ? "Find a location to exclude" : "Find a location"}
        >
          <div className="ma-input-icon">
            <Search size={17} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={type === "zip" ? "e.g. 6000" : "e.g. Perth"}
              autoComplete="off"
              aria-controls={id}
            />
          </div>
        </Field>
      </div>
      {loading && <Spinner label="Searching Meta locations…" />}
      {error && <Notice tone="error">{error}</Notice>}
      {query.length >= 2 && !loading && !error && (
        <div
          id={id}
          className="ma-search-results"
          aria-label="Location search results"
        >
          {results.length ? (
            results.map((l) => (
              <button
                type="button"
                key={`${l.type}:${l.key}`}
                disabled={value.some(
                  (v) => v.key === l.key && v.type === l.type,
                )}
                onClick={() => {
                  onChange([
                    ...value,
                    l.type === "city" ? { ...l, radius: 30 } : l,
                  ]);
                  setQuery("");
                }}
              >
                <MapPin size={17} />
                <span>
                  <strong>{l.name}</strong>
                  <small>
                    {l.region ? `${l.region} · ` : ""}
                    {l.country_code} · {l.type === "city" ? "City" : l.type}
                  </small>
                </span>
                <span>
                  {value.some((v) => v.key === l.key && v.type === l.type) ? (
                    <Check size={16} />
                  ) : (
                    "Add"
                  )}
                </span>
              </button>
            ))
          ) : (
            <p>
              No matching Meta locations. Check the country or try another
              spelling.
            </p>
          )}
        </div>
      )}
      <div className="ma-locations">
        {value.map((l, index) => (
          <div className="ma-location" key={`${l.type}:${l.key}`}>
            <span className="ma-location-pin">
              <MapPin size={19} />
            </span>
            <div>
              <strong>{l.name}</strong>
              <small>
                {l.type==="place"&&<>Place · {l.radius} km · </>}
                {l.type==="neighborhood"&&<>Suburb · </>}
                {l.type === "pin" && (
                  <>
                    Map pin · {l.radius} km · {l.latitude}, {l.longitude} ·{" "}
                  </>
                )}
                {l.region ? `${l.region}, ` : ""}
                {l.country_code} · {excluded ? "Excluded" : "Included"}
              </small>
            </div>
            {l.type === "city" && (
              <label className="ma-radius">
                <input
                  aria-label={`Radius for ${l.name} in kilometres`}
                  type="number"
                  min="17"
                  max="80"
                  value={l.radius ?? ""}
                  onChange={(e) =>
                    onChange(
                      value.map((v, i) =>
                        i === index
                          ? {
                              ...v,
                              radius:
                                e.target.value === ""
                                  ? undefined
                                  : Number(e.target.value),
                            }
                          : v,
                      ),
                    )
                  }
                />
                <span>km</span>
              </label>
            )}
            <button
              className="ma-icon-btn"
              aria-label={`Remove ${l.name}`}
              onClick={() => onChange(value.filter((_, i) => i !== index))}
            >
              <X size={17} />
            </button>
          </div>
        ))}
      </div>
      {!value.length && !query && (
        <div className="ma-location-empty">
          <MapPin size={22} />
          <span>
            {excluded
              ? "No excluded locations."
              : "Search and select a location to define your audience."}
          </span>
        </div>
      )}
    </div>
  );
}
export function InterestPicker({
  api,
  value,
  onChange,
}: {
  api: MetaAdsApi;
  value: Named[];
  onChange: (v: Named[]) => void;
}) {
  const [query, setQuery] = useState(""),
    [rows, setRows] = useState<Named[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setRows([]);
    setError("");
    if (query.length < 2) return;
    const t = setTimeout(() => {
      void api
        .request<Named[]>("search", { kind: "interests", query })
        .then((r) => {
          if (active) setRows(r);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    }, 350);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [api, query]);
  return (
    <div>
      <Field
        label="Interests"
        hint="Optional. Leave empty for a broad audience."
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Meta interests"
        />
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      {rows.length > 0 && (
        <div className="ma-search-results">
          {rows
            .filter((r) => !value.some((v) => v.id === r.id))
            .map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  onChange([...value, { id: r.id, name: r.name }]);
                  setQuery("");
                }}
              >
                {r.name}
                <span>Add</span>
              </button>
            ))}
        </div>
      )}
      <div className="ma-chips">
        {value.map((v) => (
          <button
            key={v.id}
            onClick={() => onChange(value.filter((a) => a.id !== v.id))}
            aria-label={`Remove interest ${v.name}`}
          >
            {v.name}
            <X size={13} />
          </button>
        ))}
      </div>
    </div>
  );
}
