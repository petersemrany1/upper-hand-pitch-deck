import { useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Field, LocationPicker, InterestPicker } from "./fields";
import type { MetaAdsApi } from "@/lib/meta-ads/api";
import {
  type AdSet,
  type WizardConfig as Config,
  type Named,
  type Campaign,
  type Geo,
  GOALS,
  geoExpansion,
  minorUnits,
  parseConfig,
} from "@/lib/meta-ads/model";
import {
  groups,
  layout,
  duplicateSettings,
  totalBudget,
  parseLayout,
  type GroupMode,
  type Layout,
  type Settings,
} from "../../../supabase/functions/_shared/meta-ads/plan";
type Props = {
  c: Config;
  update: (patch: Partial<Config>) => void;
  adsets: AdSet[];
  currency: string;
  campaign?: Campaign;
};
export function Templates({
  id,
  c,
  apply,
}: {
  id: string;
  c?: Config;
  apply?: (c: Config) => void;
}) {
  const [name, setName] = useState(""),
    [list, set] = useState<{ name: string; config: Config }[]>(() => {
      try {
        return JSON.parse(localStorage.getItem(id) || "[]");
      } catch {
        return [];
      }
    });
  function save(next: typeof list) {
    try {
      localStorage.setItem(id, JSON.stringify(next));
      set(next);
    } catch {
      toast.error("Cannot save in this browser.");
    }
  }
  if (c)
    return (
      <details className="ma-details">
        <summary>Save these settings as a template</summary>
        <div className="mb-line">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Sydney leads"
            maxLength={80}
          />
          <button
            className="ma-btn"
            disabled={!name.trim() || list.some((x) => x.name === name.trim())}
            onClick={() => {
              const d = structuredClone(c.layout || layout());
              d.members = {};
              if (d.mode === "separate") d.overrides = {};
              for (const o of Object.values(d.overrides)) {
                delete o.startAt;
                delete o.endAt;
              }
              save([
                ...list,
                {
                  name: name.trim(),
                  config: {
                    ...c,
                    creatives: [],
                    layout: d,
                    startAt: "",
                    endAt: "",
                    leadDeliveryConfirmed: false,
                    locationExpansion: false,
                  },
                },
              ]);
              setName("");
              toast.success("Template saved on this device.");
            }}
          >
            Save template
          </button>
        </div>
        <small>
          Reuses targeting, grouping and budgets on this browser. Choose new
          videos, dates and assignments each time.
        </small>
      </details>
    );
  if (!list.length) return null;
  return (
    <div className="ma-panel mb-templates">
      <h3>Saved templates</h3>
      {list.map((x) => (
        <div className="mb-line" key={x.name}>
          <button
            className="ma-text-btn"
            onClick={() => {
              try {
                const config = parseConfig(x.config);
                if (config.layout) parseLayout(config.layout);
                apply?.(config);
              } catch {
                toast.error("This template needs updating.");
              }
            }}
          >
            <Copy size={15} />
            {x.name}
          </button>
          <button
            className="ma-icon-btn"
            aria-label={"Remove " + x.name}
            onClick={() => save(list.filter((t) => t !== x))}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
export function CopySettings({
  c,
  update,
  adsets,
  currency,
  campaigns,
}: { campaigns: Campaign[] } & Props) {
  const [id, select] = useState("");
  const source = campaigns.find((x) => x.id === id);
  return (
    <details className="ma-details">
      <summary>Copy settings from Meta</summary>
      {c.mode === "new_campaign" ? (
        <>
          <Field label="Campaign to copy">
            <select value={id} onChange={(e) => select(e.target.value)}>
              <option value="">Choose a campaign</option>
              {campaigns
                .filter(
                  (x) =>
                    x.objective === GOALS[c.goal].objective &&
                    !x.special_ad_categories?.length,
                )
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
          </Field>
          <button
            disabled={!source}
            className="ma-btn"
            onClick={() => {
              if (source)
                update({
                  campaignName: source.name + " · Copy",
                  budgetScope:
                    source.daily_budget || source.lifetime_budget
                      ? "campaign"
                      : "adset",
                  budgetType: source.lifetime_budget ? "lifetime" : "daily",
                  budget:
                    Number(source.daily_budget || source.lifetime_budget || 0) /
                    minorUnits(1, currency),
                  layout: layout(),
                  endAt: "",
                  startAt: "",
                });
            }}
          >
            Copy campaign name, goal and budget
          </button>
          <p>
            Choose your own ad sets and videos below. Set a new budget for
            campaigns without a shared budget.
          </p>
        </>
      ) : (
        <>
          <Field label="Ad set to copy">
            <select value={id} onChange={(e) => select(e.target.value)}>
              <option value="">Choose an ad set</option>
              {adsets.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <button
            disabled={!adsets.find((x) => x.id === id)}
            className="ma-btn"
            onClick={() => {
              try {
                const a = adsets.find((x) => x.id === id)!;
                update({
                  ...duplicateSettings(a, currency),
                  layout: layout(),
                  mode: "new_adset",
                  adsetId: "",
                });
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            Copy into a new ad set
          </button>
          <p>
            Review dates, bidding and destination separately. Location expansion
            stays off.
          </p>
        </>
      )}
    </details>
  );
}
export function Sheet({
  c,
  update,
  forms,
}: Pick<Props, "c" | "update"> & { forms: Named[] }) {
  return (
    <details className="ma-details">
      <summary>Bulk edit names, copy and destinations</summary>
      <div className="mb-scroll">
        <table>
          <thead>
            <tr>
              {[
                "Ad name",
                "Primary text",
                "Headline",
                "Description",
                "CTA",
                "Destination",
                "Tracking",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
              {c.goal === "instant_leads" && <th>Lead form</th>}
            </tr>
          </thead>
          <tbody>
            {c.creatives.map((a, i) => (
              <tr key={a.assetId}>
                {(
                  [
                    "name",
                    "text",
                    "headline",
                    "description",
                    "cta",
                    "url",
                    "urlTags",
                  ] as const
                ).map((k) => {
                  const props = {
                    "aria-label": k + " " + (i + 1),
                    value: a[k],
                    onChange: (e: { target: { value: string } }) =>
                      update({
                        creatives: c.creatives.map((b) =>
                          a === b ? { ...b, [k]: e.target.value } : b,
                        ),
                      }),
                  };
                  return (
                    <td key={k}>
                      {k === "cta" ? (
                        <select {...props}>
                          {[
                            "LEARN_MORE",
                            "SIGN_UP",
                            "GET_QUOTE",
                            "BOOK_TRAVEL",
                            "CONTACT_US",
                            "SHOP_NOW",
                            "APPLY_NOW",
                            "SUBSCRIBE",
                          ].map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      ) : (
                        <textarea {...props} />
                      )}
                    </td>
                  );
                })}
                {c.goal === "instant_leads" && (
                  <td>
                    <select
                      aria-label={"Form " + (i + 1)}
                      value={a.formId || ""}
                      onChange={(e) =>
                        update({
                          leadDeliveryConfirmed: false,
                          creatives: c.creatives.map((b) =>
                            a === b ? { ...b, formId: e.target.value } : b,
                          ),
                        })
                      }
                    >
                      <option value="">Use ad set form</option>
                      {forms.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
export function Grouping({
  c,
  adsets,
  update,
  assets,
}: Props & { assets: { id: string; width: number; height: number }[] }) {
  const tall = c.creatives
    .filter((x) =>
      assets.some((a) => a.id === x.assetId && a.height / a.width >= 1.6),
    )
    .map((x) => x.assetId);
  const other = c.creatives
    .filter((x) => !tall.includes(x.assetId))
    .map((x) => x.assetId);
  function byPlacement() {
    const v = layout("custom");
    v.members = { "group:0": other, "group:1": tall };
    v.overrides = {
      "group:0": {
        adsetName: c.adsetName + " · Feed",
        placements: "manual",
        platforms: ["facebook", "instagram"],
        facebookPositions: ["feed"],
        instagramPositions: ["stream"],
      },
      "group:1": {
        adsetName: c.adsetName + " · Stories and Reels",
        placements: "manual",
        platforms: ["facebook", "instagram"],
        facebookPositions: ["story", "facebook_reels"],
        instagramPositions: ["story", "reels"],
      },
    };
    update({ layout: v });
  }
  const d = c.layout || layout(),
    rows = groups(c);
  const modes: [GroupMode, string, string][] = [
    ["together", "One ad set", "All videos together"],
    ["separate", "One per video", "Separate ad sets"],
    ["even", "Split evenly", "Choose how many sets"],
    ["location", "One per location", "All videos in each area"],
    ["custom", "Custom groups", "Drag or tick videos"],
  ];
  const existing = c.mode === "existing_adset";
  const set = (patch: Partial<Layout>) =>
    update({ layout: { ...d, ...patch } });
  return (
    <div className="mb-block">
      <h3>
        {existing ? "Add videos to ad sets" : "How should we group the videos?"}
      </h3>
      {existing ? (
        <div>
          {adsets.map((a) => {
            const selected = d.mode === "existing" ? d.targets : [c.adsetId];
            const bad = geoExpansion(a.targeting) !== false;
            return (
              <label className="mb-check" key={a.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(a.id)}
                  disabled={a.id === c.adsetId || bad}
                  onChange={(e) =>
                    set({
                      mode: "existing",
                      targets: e.target.checked
                        ? [...selected, a.id]
                        : selected.filter((id) => id !== a.id),
                    })
                  }
                />
                {a.name}
                {bad
                  ? " · Expansion on or unverified"
                  : a.id === c.adsetId
                    ? " · Primary"
                    : ""}
              </label>
            );
          })}
        </div>
      ) : (
        <div className="mb-modes">
          {modes.map(([key, label, desc]) => (
            <button
              type="button"
              key={key}
              aria-pressed={d.mode === key}
              onClick={() => {
                if (d.mode !== key) update({ layout: layout(key) });
              }}
            >
              <b>{label}</b>
              <small>{desc}</small>
            </button>
          ))}
        </div>
      )}
      {!existing && tall.length > 0 && other.length > 0 && (
        <details>
          <summary>Group by video shape</summary>
          <p>
            Make two separate ad sets. Put {other.length} videos in feeds and{" "}
            {tall.length} tall videos in Stories and Reels. This replaces group
            settings. Check the assignments and combined budget.
          </p>
          <button className="ma-btn" onClick={byPlacement}>
            Split by placement
          </button>
        </details>
      )}
      {["even", "custom"].includes(d.mode) && (
        <Field label="Number of ad sets">
          <input
            type="number"
            min={1}
            max={50}
            value={d.count}
            onChange={(e) =>
              set({
                count: Math.min(50, Math.max(1, Math.trunc(+e.target.value))),
                members: {},
                overrides: {},
              })
            }
          />
        </Field>
      )}
      {d.mode === "location" && !rows.length && (
        <p>Select the locations on the next step.</p>
      )}
      {(d.mode === "custom" || d.mode === "existing") && (
        <div className="mb-lanes">
          {rows.map(({ config: r, key }) => {
            const current = r.creatives.map((a) => a.assetId);
            return (
              <div
                key={key}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain");
                  if (c.creatives.some((a) => a.assetId === id))
                    set({
                      members: Object.fromEntries(
                        rows.map((g) => [
                          g.key,
                          [
                            ...g.config.creatives
                              .map((a) => a.assetId)
                              .filter((x) => x !== id),
                            ...(key === g.key ? [id] : []),
                          ],
                        ]),
                      ),
                    });
                }}
              >
                <b>
                  {adsets.find((x) => x.id === r.adsetId)?.name || r.adsetName}
                </b>
                {c.creatives.map((a) => (
                  <label
                    draggable
                    onDragStart={(e) =>
                      e.dataTransfer.setData("text/plain", a.assetId)
                    }
                    className="mb-check"
                    key={a.assetId}
                  >
                    <input
                      type="checkbox"
                      checked={current.includes(a.assetId)}
                      onChange={(e) =>
                        set({
                          members: {
                            ...d.members,
                            [key]: e.target.checked
                              ? [...current, a.assetId]
                              : current.filter((id) => id !== a.assetId),
                          },
                        })
                      }
                    />
                    {a.name}
                  </label>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {rows.length > 0 && (
        <p>
          {rows.length} ad set{rows.length === 1 ? "" : "s"} ·{" "}
          {rows.reduce((n, r) => n + r.config.creatives.length, 0)} ads
        </p>
      )}
    </div>
  );
}
function time(iso: string) {
  return iso
    ? new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
}
export function Overrides({
  c,
  update,
  adsets,
  currency,
  campaign,
  forms,
  api,
  audiences,
}: Props & { forms: Named[]; api: MetaAdsApi; audiences: Named[] }) {
  const d = c.layout || layout(),
    rows = groups(c),
    existing = c.mode === "existing_adset";
  const shared = !!(
    campaign?.daily_budget ||
    campaign?.lifetime_budget ||
    c.budgetScope === "campaign"
  );
  return (
    <section className="mb-block">
      <h3>
        {rows.length} ad sets ·{" "}
        {rows.reduce((n, r) => n + r.config.creatives.length, 0)} ads
      </h3>
      <strong>{totalBudget(c, currency, campaign, adsets)}</strong>
      <p>Shared settings apply to every set unless you change them below.</p>
      {rows.map(({ config: r, key }) => {
        const change = (v: Partial<Settings>) =>
          update({
            layout: {
              ...d,
              overrides: {
                ...d.overrides,
                [key]: { ...d.overrides[key], ...v },
              },
            },
          });
        return (
          <details key={key} className="ma-details">
            <summary>
              {existing
                ? adsets.find((a) => a.id === r.adsetId)?.name
                : r.adsetName}{" "}
              · {r.creatives.length} {r.creatives.length === 1 ? "ad" : "ads"}{" "}
              {!existing && !shared ? " · " + currency + " " + r.budget : ""}
            </summary>
            <p>{r.creatives.map((a) => a.name).join(" · ")}</p>
            {!existing && (
              <>
                <div className="ma-grid-2">
                  <Field label="Ad set name">
                    <input
                      value={r.adsetName}
                      onChange={(e) => change({ adsetName: e.target.value })}
                    />
                  </Field>
                  {!shared && (
                    <Field label={"Individual " + r.budgetType + " budget"}>
                      <input
                        min="0"
                        step=".01"
                        type="number"
                        value={r.budget}
                        onChange={(e) => change({ budget: +e.target.value })}
                      />
                    </Field>
                  )}
                  {(["startAt", "endAt"] as const).map((k) => (
                    <Field key={k} label={k === "startAt" ? "Start" : "End"}>
                      <input
                        type="datetime-local"
                        value={time(r[k])}
                        onChange={(e) =>
                          change({
                            [k]: e.target.value
                              ? new Date(e.target.value).toISOString()
                              : "",
                          })
                        }
                      />
                    </Field>
                  ))}
                  {(["ageMin", "ageMax"] as const).map((k) => (
                    <Field
                      key={k}
                      label={k === "ageMin" ? "Minimum age" : "Maximum age"}
                    >
                      <input
                        type="number"
                        value={r[k]}
                        onChange={(e) => change({ [k]: +e.target.value })}
                      />
                    </Field>
                  ))}
                  <Field label="Gender">
                    <select
                      value={r.gender}
                      onChange={(e) =>
                        change({ gender: e.target.value as Config["gender"] })
                      }
                    >
                      {["all", "men", "women"].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Placements">
                    <select
                      value={r.placements}
                      onChange={(e) =>
                        change({
                          placements: e.target.value as Config["placements"],
                        })
                      }
                    >
                      <option value="automatic">Automatic</option>
                      <option value="manual">Manual</option>
                    </select>
                  </Field>
                </div>
                {!shared && (
                  <div className="ma-grid-2">
                    <Field label="Bid strategy">
                      <select
                        value={r.bidStrategy}
                        onChange={(e) =>
                          change({
                            bidStrategy: e.target
                              .value as Config["bidStrategy"],
                          })
                        }
                      >
                        <option value="LOWEST_COST_WITHOUT_CAP">
                          Highest volume
                        </option>
                        <option value="COST_CAP">Cost per result goal</option>
                      </select>
                    </Field>
                    {r.bidStrategy === "COST_CAP" && (
                      <Field label="Cost per result goal">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={r.bidAmount}
                          onChange={(e) =>
                            change({ bidAmount: +e.target.value })
                          }
                        />
                      </Field>
                    )}
                  </div>
                )}
                {r.placements === "manual" &&
                  (["facebook", "instagram"] as const).map((p) => {
                    const k =
                      p === "facebook"
                        ? "facebookPositions"
                        : "instagramPositions";
                    return (
                      <div className="mb-line" key={p}>
                        <b>{p}</b>
                        {(p === "facebook"
                          ? [
                              "feed",
                              "story",
                              "facebook_reels",
                              "video_feeds",
                              "marketplace",
                            ]
                          : ["stream", "story", "reels", "explore"]
                        ).map((pos) => (
                          <label key={pos}>
                            <input
                              type="checkbox"
                              checked={
                                r.platforms.includes(p) && r[k].includes(pos)
                              }
                              onChange={(e) => {
                                const v = e.target.checked
                                  ? [...r[k].filter((x) => x !== pos), pos]
                                  : r[k].filter((x) => x !== pos);
                                change({
                                  [k]: v,
                                  platforms: [
                                    ...r.platforms.filter((x) => x !== p),
                                    ...(v.length ? [p] : []),
                                  ],
                                });
                              }}
                            />
                            {pos}
                          </label>
                        ))}
                      </div>
                    );
                  })}
                <h4>Included locations</h4>
                <LocationPicker
                  api={api}
                  value={r.locations}
                  onChange={(locations) => change({ locations })}
                />
                <h4>Excluded locations</h4>
                <LocationPicker
                  api={api}
                  value={r.excludedLocations}
                  excluded
                  onChange={(excludedLocations) =>
                    change({ excludedLocations })
                  }
                />
                <AreaMap include={r.locations} exclude={r.excludedLocations} />
                <InterestPicker
                  api={api}
                  value={r.interests}
                  onChange={(interests) => change({ interests })}
                />
                {(["audiences", "excludedAudiences"] as const).map((k) => (
                  <Field
                    label={
                      k === "audiences"
                        ? "Include audiences"
                        : "Exclude audiences"
                    }
                    key={k}
                  >
                    <select
                      multiple
                      value={r[k].map((x) => x.id)}
                      onChange={(e) =>
                        change({
                          [k]: audiences.filter((x) =>
                            Array.from(e.target.selectedOptions).some(
                              (o) => o.value === x.id,
                            ),
                          ),
                        })
                      }
                    >
                      {audiences.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                ))}
              </>
            )}
            {c.goal === "instant_leads" && (
              <Field label="Lead form for this set">
                <select
                  value={r.formId}
                  onChange={(e) => {
                    update({
                      layout: {
                        ...d,
                        overrides: {
                          ...d.overrides,
                          [key]: {
                            ...d.overrides[key],
                            formId: e.target.value,
                          },
                        },
                      },
                      leadDeliveryConfirmed: false,
                    });
                  }}
                >
                  {forms.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <button
              className="ma-text-btn"
              onClick={() => {
                const next = { ...d.overrides };
                delete next[key];
                update({ layout: { ...d, overrides: next } });
              }}
            >
              Reset to shared settings
            </button>
          </details>
        );
      })}
    </section>
  );
}

export function AreaMap({
  include,
  exclude,
}: {
  include: Geo[];
  exclude: Geo[];
}) {
  const [index, pick] = useState(0),
    [show, open] = useState(false),
    [scale, zoom] = useState(0);
  const areas = [
    ...include.map((v) => ({ ...v, excluded: false })),
    ...exclude.map((v) => ({ ...v, excluded: true })),
  ];
  if (!areas.length) return null;
  const current = areas[index] || areas[0],
    { latitude: lat, longitude: lng, radius } = current;
  const link =
    "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent(
      [current.name, current.region, current.country_code]
        .filter(Boolean)
        .join(", "),
    );
  if (!show)
    return (
      <button className="ma-text-btn" onClick={() => open(true)}>
        Check locations on a map
      </button>
    );
  const mapped =
    typeof lat === "number" &&
    typeof lng === "number" &&
    Math.abs(lat) < 85 &&
    Math.abs(lng) <= 180;
  const z = mapped
    ? Math.max(
        2,
        Math.min(
          16,
          Math.floor(
            Math.log2(
              (40075 * Math.cos((lat * Math.PI) / 180)) / (2 * (radius || 20)),
            ),
          ) + scale,
        ),
      )
    : 2;
  const n = 2 ** z,
    proj = (a: number, b: number) => ({
      x: ((b + 180) / 360) * n * 256,
      y:
        ((1 - Math.asinh(Math.tan((a * Math.PI) / 180)) / Math.PI) / 2) *
        n *
        256,
    });
  const centre = proj(lat || 0, lng || 0);
  const tiles = Array.from({ length: 25 }, (_, i) => ({
    x: Math.floor(centre.x / 256) - 2 + (i % 5),
    y: Math.floor(centre.y / 256) - 2 + Math.floor(i / 5),
  })).filter(
    (t) =>
      t.x >= 0 &&
      t.y >= 0 &&
      t.x < n &&
      t.y < n &&
      Math.abs(t.x * 256 + 128 - centre.x) < 560 &&
      Math.abs(t.y * 256 + 128 - centre.y) < 280,
  );
  return (
    <div className="mb-block">
      <div className="mb-line">
        <select
          aria-label="Map location"
          value={areas[index] ? index : 0}
          onChange={(e) => {
            pick(+e.target.value);
            zoom(0);
          }}
        >
          {areas.map((v, i) => (
            <option key={i} value={i}>
              {v.excluded ? "Exclude" : "Include"} · {v.name}
              {v.radius ? " · " + v.radius + " km" : ""}
            </option>
          ))}
        </select>
        {mapped && (
          <>
            <button
              className="ma-btn"
              onClick={() => zoom(scale - 1)}
              disabled={z <= 2}
              aria-label="Zoom out"
            >
              −
            </button>
            <button
              className="ma-btn"
              onClick={() => zoom(scale + 1)}
              disabled={z >= 16}
              aria-label="Zoom in"
            >
              +
            </button>
          </>
        )}
        <button className="ma-text-btn" onClick={() => open(false)}>
          Close map
        </button>
      </div>
      {mapped ? (
        <>
          <div className="mb-map">
            {tiles.map((t) => (
              <img
                key={[z, t.x, t.y].join("/")}
                alt=""
                width="256"
                height="256"
                style={{
                  left: "calc(50% + " + (t.x * 256 - centre.x) + "px)",
                  top: "calc(50% + " + (t.y * 256 - centre.y) + "px)",
                }}
                src={
                  "https://tile.openstreetmap.org/" +
                  z +
                  "/" +
                  t.x +
                  "/" +
                  t.y +
                  ".png"
                }
              />
            ))}
            {areas.map((v, i) => {
              if (
                (!v.latitude && !v.longitude) ||
                typeof v.latitude !== "number" ||
                typeof v.longitude !== "number"
              )
                return null;
              const xy = proj(v.latitude, v.longitude),
                diameter = v.radius
                  ? (2 * v.radius * n * 256) /
                    (40075 * Math.cos((v.latitude * Math.PI) / 180))
                  : 10;
              return (
                <span
                  key={i}
                  title={v.name}
                  data-exclude={v.excluded}
                  style={{
                    width: diameter,
                    height: diameter,
                    left: "calc(50% + " + (xy.x - centre.x) + "px)",
                    top: "calc(50% + " + (xy.y - centre.y) + "px)",
                  }}
                />
              );
            })}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
            >
              © OpenStreetMap contributors
            </a>
          </div>
          <small>
            Blue includes, red excludes. Approximate radii where coordinates are
            available. Confirm every area in the list.
          </small>
        </>
      ) : (
        <small>
          Meta did not provide a map centre for this area.{" "}
          <a target="_blank" rel="noreferrer" href={link}>
            Open {current.name} in Maps
          </a>
        </small>
      )}
    </div>
  );
}
