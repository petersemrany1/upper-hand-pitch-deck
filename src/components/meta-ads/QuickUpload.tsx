import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Mic,
  Pause,
  SlidersHorizontal,
  UploadCloud,
  X,
  Square,
  ShieldCheck,
  MapPin,
} from "lucide-react";
import {
  type Asset,
  type WizardConfig as Config,
  type Setup,
  type Named,
  type AdSet,
  emptyConfig,
  validateConfig,
} from "@/lib/meta-ads/model";
import {
  type Copy,
  cities,
  matchesCity,
  eligible,
  sharedBudget,
  quickTemplate,
  parseInstruction,
  saveProfile,
  readProfile,
  citySetup,
  sharedCopy,
  copyOf,
  freshCopy,
  chooseLayout,
  type Command,
} from "@/lib/meta-ads/quick";
import { listen, type SpeechHost } from "@/lib/meta-ads/dictation";
import { autoSetup, fullWebsite } from "@/lib/meta-ads/workflow";
import {
  groups,
  totalBudget,
  layout,
  reviewLocation,
} from "../../../supabase/functions/_shared/meta-ads/plan";
import { Arrangement, ManualGroups, AreaMap } from "./Bulk";
import { Field, Notice, LocationPicker, Spinner } from "./fields";
import type { MetaAdsApi } from "@/lib/meta-ads/api";
import "./quick.css";

type Pending = {
  key: string;
  name: string;
  state: string;
  percent: number;
  assetId?: string;
  error?: string;
};
type Props = {
  c: Config;
  setup: Setup;
  business: "legal" | "hair";
  storage: string;
  api: MetaAdsApi;
  update: (patch: Partial<Config> | ((c: Config) => Config)) => void;
  forms: Named[];
  adsets: AdSet[];
  loading: boolean;
  assets: Asset[];
  uploads: Pending[];
  add: (files: File[]) => void;
  remove: (id: string) => void;
  cover: (file: File, id: string) => void;
  retry: (key: string) => void;
  advanced: () => void;
  review: () => void;
  errors: string[];
  busy: string;
  saving: boolean;
  uploadBusy: boolean;
  defaultText: string;
};
function Instructions({
  count,
  apply,
}: {
  count: number;
  apply: (cmd: Command) => string;
}) {
  const [input, set] = useState(""),
    [show, open] = useState(false),
    [recording, record] = useState(false),
    [error, fail] = useState(""),
    [note, info] = useState("");
  const recorder = useRef<ReturnType<typeof listen> | null>(null);
  useEffect(() => () => recorder.current?.cancel(), []);
  function mic() {
    open(true);
    fail("");
    info("");
    if (recording) {
      recorder.current?.stop();
      return;
    }
    set("");
    try {
      record(true);
      recorder.current = listen(window as SpeechHost, set, (msg) => {
        record(false);
        recorder.current = null;
        if (msg) fail(msg);
      });
    } catch (e) {
      record(false);
      fail((e as Error).message);
    }
  }
  function useText() {
    fail("");
    info("");
    try {
      info(apply(parseInstruction(input, count)));
      set("");
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <div className="mq-voice">
      <div className="mq-row">
        <button
          type="button"
          className="ma-btn mq-mic"
          aria-pressed={recording}
          title="Your browser handles speech recognition and may send audio to its voice service."
          onClick={mic}
        >
          {recording ? <Square size={15} /> : <Mic size={17} />}{" "}
          {recording ? "Stop listening" : "Use voice"}
        </button>
        <button
          type="button"
          className="ma-text-btn"
          onClick={() => {
            if (show) {
              recorder.current?.cancel();
              record(false);
              info("");
              fail("");
            }
            open(!show);
          }}
        >
          {show ? "Close" : "Type instructions"}
        </button>
      </div>
      {show && (
        <div className="mq-command">
          <div>
            <input
              aria-label="Instructions"
              disabled={recording}
              value={input}
              onChange={(e) => {
                set(e.target.value);
                info("");
                fail("");
              }}
              placeholder="Brisbane, separate ad sets, $30 a day each"
            />
            <button
              className="ma-btn"
              disabled={!input.trim() || recording}
              onClick={useText}
            >
              Apply to draft
            </button>
          </div>
          <small>
            {recording
              ? "Listening…"
              : "Say the city, grouping and daily budget per ad set. Voice uses your browser’s speech service. Check the words before applying."}
          </small>
          {error && <Notice tone="warning">{error}</Notice>}
          {note && <p role="status">{note}</p>}
        </div>
      )}
    </div>
  );
}

export function QuickUpload({
  c,
  setup,
  business,
  storage,
  api,
  forms,
  update,
  assets,
  uploads,
  add,
  remove,
  cover,
  retry,
  advanced,
  review,
  errors,
  busy,
  saving,
  uploadBusy,
  loading,
  adsets,
  defaultText,
}: Props) {
  const picker = useRef<HTMLInputElement>(null),
    [drag, dragging] = useState(false),
    [note, say] = useState(""),
    [error, fail] = useState(""),
    [changed, refresh] = useState(0);
  const [showEdit, edit] = useState(false);
  const keepBudget = useRef(!!c.quickCity);
  const key = (s: string) => storage + ":" + s;
  const stored = (city: string) => {
    try {
      return localStorage.getItem(key(city));
    } catch {
      return null;
    }
  };
  const campaigns = eligible(setup),
    city = c.quickCity || "",
    currency = setup.account?.currency || "AUD",
    campaign = campaigns.find((x) => x.id === c.campaignId);
  const copy = copyOf(c, freshCopy(business, defaultText)),
    rows = groups(c),
    shared = sharedBudget(campaign);
  const visibleCities = cities.filter(
    (x) =>
      !!stored(x) ||
      campaigns.some((y) => matchesCity(y.name, x)) ||
      ["Brisbane", "Sydney", "Melbourne", "Perth"].includes(x),
  );
  const [profile, showProfile] = useState("");
  useEffect(() => {
    if (!city) {
      edit(false);
      fail("");
      say("");
      showProfile("");
    }
  }, [city]);
  const saved = !!city && !!stored(city);
  const selectedForm = forms.find((f) => f.id === c.formId);
  const empty =
    !c.locations.length ||
    !selectedForm ||
    !copy.text.trim() ||
    !copy.headline.trim() ||
    !campaign;
  function changeCity(name: string, clear = false) {
    const raw = !clear && stored(name);
    const savedConfig = raw ? readProfile(raw, name, c.accountId) : undefined;
    const next = citySetup(c, name, setup, savedConfig);
    if (!savedConfig) {
      // Start a different location with fresh wording rather than carrying a city-specific offer across.
      const baseCopy =
        city && city !== name ? freshCopy(business, defaultText) : copy;
      return sharedCopy(next, baseCopy);
    }
    return next;
  }
  function select(name: string, clear = false) {
    if (!name) return;
    fail("");
    say("");
    showProfile("");
    try {
      const next = changeCity(name, clear);
      if (!clear && stored(name)) keepBudget.current = true;
      update(next);
      edit(!stored(name) || clear);
      if (stored(name) && !clear) say("Loaded your saved " + name + " setup.");
    } catch (e) {
      fail((e as Error).message);
      showProfile(name);
    }
  }
  function apply(cmd: Command) {
    const target = cmd.city || city;
    if (cmd.reuse && (!target || !stored(target)))
      throw Error(
        "No saved setup for this city yet. Pick your campaign and save the settings first.",
      );
    if (!target) throw Error("Say a city or choose a city first.");
    let next =
      (cmd.city && cmd.city !== city) || cmd.reuse
        ? changeCity(target)
        : { ...c };
    if (cmd.mode) {
      if (c.creatives.length < 2 && cmd.mode === "custom")
        throw Error("Upload at least two videos before assigning groups.");
      next.layout = chooseLayout(cmd.mode, next);
    }
    const camp = campaigns.find((x) => x.id === next.campaignId);
    if (cmd.amount !== undefined) {
      if (sharedBudget(camp))
        throw Error(
          "This campaign has its own shared budget. A per-ad-set amount won’t apply.",
        );
      next.budget = cmd.amount;
    }
    if (cmd.amount !== undefined || stored(target)) keepBudget.current = true;
    update(autoSetup(next));
    fail("");
    say("");
    showProfile("");
    edit(!stored(target));
    return [
      target,
      cmd.mode === "separate"
        ? "One ad set per video"
        : cmd.mode === "together"
          ? "One ad set"
          : cmd.mode === "custom"
            ? "Manual groups"
            : "",
      cmd.amount !== undefined
        ? currency + " " + cmd.amount + " daily per ad set"
        : "",
      cmd.reuse ? "Saved setup" : "",
      "Delivery off",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function storeProfile() {
    fail("");
    say("");
    try {
      const config = saveProfile({ ...c, quickCopy: copy });
      if (!selectedForm || !campaign)
        throw Error("Choose an available campaign and form.");
      const messages = validateConfig(c, assets, 2);
      if (messages.length) throw Error(messages[0]);
      localStorage.setItem(key(city), JSON.stringify(config));
      keepBudget.current = true;
      refresh(changed + 1);
      say(
        city +
          " saved for " +
          (business === "legal" ? "Legal" : "Hair") +
          " on this browser.",
      );
      edit(false);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  function fromSource(id: string) {
    fail("");
    say("");
    const a = adsets.find((x) => x.id === id && x.campaign_id === c.campaignId);
    if (!a) return;
    try {
      const { patch, message } = quickTemplate(a, currency, c, campaign, keepBudget.current);
      update(patch);
      say(
        "Copied the audience and placements from " + a.name + ". " +
          message + " Check the map. Expansion is off in this draft.",
      );
    } catch (e) {
      fail((e as Error).message);
    }
  }
  function patchText(p: Partial<Copy>) {
    update((v) => sharedCopy(v, { ...copyOf(v, copy), ...p }));
  }
  function setCampaign(id: string) {
    const target = campaigns.find((x) => x.id === id);
    const base = emptyConfig(c.accountId);
    update({
      ...base,
      pageId: c.pageId,
      quickCity: city,
      quickCopy: copy,
      creatives: c.creatives,
      autoName: true,
      namingDate: c.namingDate,
      layout: c.layout,
      mode: "new_adset",
      campaignId: id,
      campaignName: target?.name || "",
      budgetType: Number(target?.lifetime_budget) > 0 ? "lifetime" : "daily",
      budget: c.budget,
    });
    say("");
    fail("");
  }
  const block =
    busy ||
    saving ||
    uploadBusy ||
    loading ||
    uploads.some((u) => u.state === "error");
  return (
    <div className="mq-shell">
      <div className="mq-main">
        <section className="ma-panel mq-section">
          <div className="mq-between">
            <h2>Videos</h2>
            <button
              className="ma-text-btn"
              onClick={advanced}
              disabled={!!busy || uploadBusy}
            >
              <SlidersHorizontal size={15} /> Advanced
            </button>
          </div>
          <input
            type="file"
            multiple
            hidden
            ref={picker}
            accept="video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm"
            onChange={(e) => {
              add(Array.from(e.target.files || []));
              e.target.value = "";
            }}
          />
          <button
            className={"mq-drop" + (drag ? " drag" : "")}
            disabled={!!busy}
            onClick={() => picker.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              dragging(true);
            }}
            onDragLeave={() => dragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              dragging(false);
              if (!busy) add(Array.from(e.dataTransfer.files));
            }}
          >
            <UploadCloud size={22} />
            <span>
              {c.creatives.length
                ? "Add more videos"
                : "Drop videos here or browse"}
            </span>
            {!c.creatives.length && (
              <small>MP4, MOV or WebM · Up to 50 videos</small>
            )}
          </button>
          {uploads
            .filter((u) => !u.assetId)
            .map((u) => (
              <div key={u.key} className="mq-row">
                <span>{u.name}</span>
                <span>{u.error || "Preparing…"}</span>
                {u.error && (
                  <>
                    <button className="ma-btn" onClick={() => retry(u.key)}>
                      Retry
                    </button>
                    <button
                      className="ma-text-btn"
                      onClick={() => remove(u.key)}
                    >
                      Dismiss
                    </button>
                  </>
                )}
              </div>
            ))}
          {c.creatives.map((a) => {
            const v = assets.find((x) => x.id === a.assetId),
              u = uploads.find((x) => x.assetId === a.assetId);
            return (
              <div className="mq-asset" key={a.assetId}>
                {v?.thumbnailUrl ? (
                  <img src={v.thumbnailUrl} alt="Suggested cover" />
                ) : (
                  <UploadCloud size={20} />
                )}
                <div>
                  <input
                    aria-label={"Ad name for " + (v?.file_name || a.name)}
                    value={a.name}
                    maxLength={200}
                    onChange={(e) =>
                      update({
                        ...c,
                        creatives: c.creatives.map((x) =>
                          x === a ? { ...x, name: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <small>
                    {u?.error ||
                      (v?.status === "ready"
                        ? "Ready"
                        : u
                          ? "Uploading " + u.percent + "%"
                          : "Resume in Advanced")}
                  </small>
                </div>
                {u?.error ? (
                  <button className="ma-btn" onClick={() => retry(u.key)}>
                    Retry
                  </button>
                ) : (
                  <label className="mq-cover">
                    Change cover
                    <input
                      type="file"
                      className="ma-visually-hidden"
                      disabled={!!busy || v?.status !== "ready"}
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) cover(f, a.assetId);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
                <button
                  className="ma-icon-btn"
                  aria-label={"Remove " + a.name}
                  onClick={() => remove(a.assetId)}
                >
                  <X size={16} />
                </button>
              </div>
            );
          })}
          <Instructions count={c.creatives.length} apply={apply} />
        </section>
        <section className="ma-panel mq-section">
          <div className="mq-between">
            <h2>Where should the ads run?</h2>
            {city && (
              <button className="ma-text-btn" onClick={() => edit(!showEdit)}>
                {showEdit ? "Close settings" : "Edit settings"}
              </button>
            )}
          </div>
          <div className="mq-cities">
            {visibleCities.map((x) => (
              <button
                key={x}
                aria-pressed={city === x}
                onClick={() => {
                  if (city !== x) select(x);
                }}
              >
                {city === x ? <Check size={15} /> : <MapPin size={14} />}
                {x}
                {stored(x) && <small>Saved</small>}
              </button>
            ))}
            <select
              aria-label="Other city"
              value={visibleCities.includes(city) ? "" : city}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">More cities</option>
              {cities
                .filter((x) => !visibleCities.includes(x))
                .map((x) => (
                  <option key={x}>{x}</option>
                ))}
            </select>
          </div>
          {profile && (
            <button className="ma-btn" onClick={() => select(profile, true)}>
              Set up {profile} again
            </button>
          )}
          {city && (showEdit || empty) && (
            <div className="mq-fields">
              {setup.pages.length !== 1 && (
                <Field label="Facebook Page">
                  <select
                    value={c.pageId}
                    onChange={(e) =>
                      update({ pageId: e.target.value, formId: "" })
                    }
                  >
                    <option value="">Choose a Page</option>
                    {setup.pages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Campaign">
                <select
                  value={c.campaignId}
                  onChange={(e) => setCampaign(e.target.value)}
                >
                  <option value="">Choose a lead campaign</option>
                  {campaigns.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                      {x.status !== "ACTIVE" ? " · Paused" : ""}
                    </option>
                  ))}
                </select>
              </Field>
              {!campaigns.length && (
                <small>Create a campaign in Advanced.</small>
              )}
              <Field label="Facebook lead form">
                <select
                  value={selectedForm?.id || ""}
                  onChange={(e) => update({ formId: e.target.value })}
                >
                  <option value="">
                    {loading ? "Loading forms…" : "Choose a lead form"}
                  </option>
                  {forms.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Field>
              {!!campaign && (
                <Field
                  label="Copy audience and placements"
                  hint={shared ? "The campaign controls the budget." :
                    "Also copies the daily budget unless you’ve set your own."}
                >
                  <select
                    disabled={loading}
                    value=""
                    onChange={(e) => fromSource(e.target.value)}
                  >
                    <option value="">
                      {loading
                        ? "Loading…"
                        : "Use settings from an existing ad set"}
                    </option>
                    {adsets
                      .filter((x) => x.campaign_id === c.campaignId)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                </Field>
              )}
              {!shared && (
                <Field label={"Daily budget per ad set (" + currency + ")"}>
                  <input
                    type="number"
                    min="0.01"
                    step=".01"
                    value={c.budget || ""}
                    onChange={(e) => {
                      keepBudget.current = true;
                      say("");
                      update({ budget: Number(e.target.value) });
                    }}
                  />
                </Field>
              )}
              <div className="mq-wide">
                <LocationPicker
                  value={c.locations}
                  onChange={(locations) => {
                    fail("");
                    say("");
                    update({ locations });
                  }}
                  api={api}
                />
              </div>
              {!!c.locations.length && (
                <div className="mq-wide">
                  <AreaMap
                    include={c.locations}
                    exclude={c.excludedLocations}
                  />
                </div>
              )}
              <Field label="Primary text" className="mq-wide">
                <textarea
                  rows={3}
                  maxLength={10000}
                  value={copy.text}
                  onChange={(e) => patchText({ text: e.target.value })}
                />
              </Field>
              <Field label="Headline">
                <input
                  maxLength={255}
                  value={copy.headline}
                  onChange={(e) => patchText({ headline: e.target.value })}
                />
              </Field>
              <Field label="Description (optional)">
                <input
                  maxLength={255}
                  value={copy.description}
                  onChange={(e) => patchText({ description: e.target.value })}
                />
              </Field>
              <Field label="Website">
                <input
                  value={copy.url}
                  onBlur={() => patchText({ url: fullWebsite(copy.url) })}
                  onChange={(e) => patchText({ url: e.target.value })}
                />
              </Field>
              <Field label="Button">
                <select
                  value={copy.cta}
                  onChange={(e) => patchText({ cta: e.target.value })}
                >
                  <option value="LEARN_MORE">Learn more</option>
                  <option value="SIGN_UP">Sign up</option>
                  <option value="CONTACT_US">Contact us</option>
                  <option value="GET_QUOTE">Get quote</option>
                </select>
              </Field>
              <div className="mq-wide mq-row">
                <button
                  className="ma-btn"
                  disabled={!!busy || loading}
                  onClick={storeProfile}
                >
                  {saved ? "Update" : "Save"} {city} setup
                </button>
                <small>Reuses these settings and copy on this browser.</small>
              </div>
            </div>
          )}
          {note && <p role="status">{note}</p>}
          {error && <Notice tone="warning">{error}</Notice>}
          {city &&
            campaign &&
            (!matchesCity(campaign.name, city) ||
              (!!selectedForm && !matchesCity(selectedForm.name, city)) ||
              c.locations.some((l) => !matchesCity(l.name, city))) && (
              <small>
                Check the campaign, form and map. Some names don’t mention{" "}
                {city}.
              </small>
            )}
        </section>
        {c.creatives.length > 1 && (
          <section className="ma-panel mq-section">
            <Arrangement c={c} update={update} />
            {c.layout?.mode === "custom" && (
              <ManualGroups c={c} update={update} />
            )}
          </section>
        )}
      </div>
      <aside className="ma-panel mq-summary">
        <div className="mq-between">
          <h2>Your batch</h2>
          <span className="mq-off">
            <Pause size={12} /> Off
          </span>
        </div>
        <strong>{campaign?.name || city || setup.account?.name}</strong>
        {campaign && campaign.status !== "ACTIVE" && (
          <small>Campaign paused</small>
        )}
        <dl>
          <dt>Videos</dt>
          <dd>{c.creatives.length}</dd>
          <dt>Ad sets</dt>
          <dd>{c.creatives.length ? rows.length : "—"}</dd>
          <dt>Area</dt>
          <dd>{c.locations.map(reviewLocation).join(", ") || "Choose area"}</dd>
          {!!c.excludedLocations.length && (
            <>
              <dt>Excluded</dt>
              <dd>{c.excludedLocations.map(reviewLocation).join(", ")}</dd>
            </>
          )}
          <dt>Form</dt>
          <dd>{selectedForm?.name || "Choose form"}</dd>
          {c.locations.length > 0 && (
            <>
              <dt>Age</dt>
              <dd>
                {c.ageMin}–{c.ageMax}
                {c.ageMax === 65 ? "+" : ""}
              </dd>
            </>
          )}
          <dt>Placements</dt>
          <dd>
            {c.placements === "automatic"
              ? "Automatic"
              : c.platforms
                  .map((x) => (x === "facebook" ? "Facebook" : "Instagram"))
                  .join(" + ")}
          </dd>
          <dt>Expansion</dt>
          <dd>Off</dd>
        </dl>
        {rows.length > 1 && (
          <details>
            <summary>View {rows.length} ad sets</summary>
            {rows.map((r) => (
              <p key={r.key}>
                <strong>{r.config.adsetName}</strong>
                <br />
                {r.config.creatives.map((a) => a.name).join(", ")}
              </p>
            ))}
          </details>
        )}
        {copy.headline && (
          <details>
            <summary>Ad copy · {copy.headline}</summary>
            <p>{copy.text}</p>
            <small>{copy.url}</small>
          </details>
        )}
        <div className="mq-cost">
          <small>
            {shared
              ? "Campaign budget"
              : c.creatives.length
                ? "Total budget"
                : "Budget per ad set"}
          </small>
          <strong>
            {!shared && !c.creatives.length
              ? currency + " " + c.budget + " daily"
              : totalBudget(c, currency, campaign)}
          </strong>
        </div>
        {errors.map((e, i) => (
          <Notice tone="error" key={i}>
            {e}
          </Notice>
        ))}
        <button
          className="ma-btn ma-primary"
          disabled={!!block || !c.creatives.length}
          onClick={review}
        >
          {busy ? (
            <Spinner label={busy} />
          ) : (
            <>
              Check &amp; review <ArrowRight size={16} />
            </>
          )}
        </button>
        <small className="mq-row">
          <ShieldCheck size={16} />
          Review checks Meta. Nothing is created until you confirm.
        </small>
        {saving && <small>Saving draft…</small>}
      </aside>
    </div>
  );
}
