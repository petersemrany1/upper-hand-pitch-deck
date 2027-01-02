import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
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
  type Geo,
  validateConfig,
} from "@/lib/meta-ads/model";
import {
  type Copy,
  cities,
  matchesCity,
  eligible,
  sharedBudget,
  quickTemplate,
  saveProfile,
  readProfile,
  sharedCopy,
  copyOf,
} from "@/lib/meta-ads/quick";
import { listen, type SpeechHost } from "@/lib/meta-ads/dictation";
import {
  answers,
  defaults,
  instant,
  wallTime,
  parseBrief,
  resolveBrief,
  proposedForm,
  useSet,
  type Brief,
} from "@/lib/meta-ads/brief";
import { fullWebsite } from "@/lib/meta-ads/workflow";
import {
  groups,
  totalBudget,
  reviewLocation,
} from "../../../supabase/functions/_shared/meta-ads/plan";
import { ManualGroups, AreaMap } from "./Bulk";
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
};
function Instructions({
  example,
  apply,
  disabled,
  onListening,
}: {
  onListening: (active: boolean) => void;
  example: string;
  disabled: boolean;
  apply: (input: string) => Promise<void>;
}) {
  const [input, set] = useState(""),
    [show, open] = useState(false),
    [recording, record] = useState(false),
    [error, fail] = useState("");
  const recorder = useRef<ReturnType<typeof listen> | null>(null);
  useEffect(() => () => recorder.current?.cancel(), []);
  useEffect(() => {
    onListening(recording);
  }, [recording, onListening]);
  function mic() {
    open(true);
    fail("");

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
  async function useText() {
    fail("");

    try {
      await apply(input);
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

              fail("");
            }
            open(!show);
          }}
        >
          {show ? "Close" : "Type instructions"}
        </button>
      </div>
      <small>
        Say the city, campaign, ad sets, daily budget, form, copy and covers,
        then when to start.
      </small>
      <small>“{example}”</small>
      {show && (
        <div className="mq-command">
          <div>
            <textarea
              aria-label="Instructions"
              rows={3}
              disabled={recording}
              value={input}
              onChange={(e) => {
                set(e.target.value);

                fail("");
              }}
              placeholder={example}
            />
            <button
              className="ma-btn"
              disabled={!input.trim() || recording || disabled}
              onClick={useText}
            >
              Apply to draft
            </button>
          </div>
          <small>
            {recording
              ? "Listening… Say all seven answers, then stop to check the transcript."
              : "Check the transcript before applying it. Voice uses your browser’s speech service."}
          </small>
          {error && <Notice tone="warning">{error}</Notice>}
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
}: Props) {
  const picker = useRef<HTMLInputElement>(null),
    [drag, dragging] = useState(false),
    [note, say] = useState(""),
    [error, fail] = useState(""),
    [changed, refresh] = useState(0);
  const [showEdit, edit] = useState(false);
  const [resolving, wait] = useState(false);
  const version = useRef(0);
  const [voiceActive, setVoiceActive] = useState(false);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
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
    campaign = campaigns.find((x) => x.id === c.campaignId),
    shared = sharedBudget(campaign),
    existing = c.mode === "existing_adset",
    currentSet = adsets.find(
      (x) => x.id === c.adsetId && x.campaign_id === c.campaignId,
    ),
    copy = copyOf(c, defaults(business).quickCopy),
    rows = groups(c),
    brief = c.brief || answers(),
    zone = setup.account?.timezone_name || "Australia/Sydney";
  const visibleCities = cities.filter(
    (x) =>
      ["Brisbane", "Sydney", "Melbourne", "Perth"].includes(x) ||
      stored(x) ||
      campaigns.some((y) => matchesCity(y.name, x)),
  );
  const selectedForm = forms.find((f) => f.id === c.formId);
  const saved = !!city && !!stored(city);
  const block =
    busy ||
    saving ||
    uploadBusy ||
    loading ||
    resolving ||
    voiceActive ||
    uploads.some((u) => u.state === "error");
  const [broken, repair] = useState("");
  const [timeError, checkTime] = useState("");
  const patchBrief = (patch: Partial<typeof brief>) =>
    update({ brief: { ...brief, ...patch } });
  async function apply(b: Brief) {
    const id = ++version.current;
    fail("");
    say("");
    repair("");
    wait(true);
    try {
      const target = b.city || city;
      const raw = target !== city && !b.reset && stored(target);
      let profile: Config | undefined;
      if (raw) {
        repair(target);
        profile = readProfile(raw, target, c.accountId);
      }
      const next = await resolveBrief(
        c,
        b,
        business,
        setup,
        forms,
        {
          adsets: async (parent) =>
            parent === c.campaignId && adsets.length
              ? adsets
              : api.request<AdSet[]>("choices", { kind: "adsets", parent }),
          search: (query) =>
            api.request<Geo[]>("search", {
              kind: "locations",
              country: "AU",
              type: "city",
              query,
            }),
        },
        profile,
      );
      if (version.current !== id) return;
      repair("");
      checkTime("");
      update((prev) => {
        // A background upload can finish while reading Meta. Preserve those assets.
        if (prev.creatives.length !== c.creatives.length) {
          const merged = sharedCopy(
            { ...next, creatives: prev.creatives },
            next.quickCopy!,
          );
          return { ...merged, brief: { ...next.brief!, approved: false } };
        }
        return next;
      });
      edit(!next.locations.length && next.mode !== "existing_adset");
      say(
        !next.locations.length && next.mode !== "existing_adset"
          ? "Check the map. Choose a local area in Quick settings."
          : profile
            ? "Loaded your saved settings. Check this batch’s budget and form."
            : "Draft updated. Delivery stays off.",
      );
    } catch (e) {
      if (version.current === id) fail((e as Error).message);
    } finally {
      if (version.current === id) wait(false);
    }
  }
  function storeProfile() {
    fail("");
    say("");
    try {
      const profile = saveProfile({ ...c, quickCopy: copy });
      if (!selectedForm || !campaign)
        throw Error("Choose an available campaign and form.");
      const messages = validateConfig(c, assets, 2);
      if (messages.length) throw Error(messages[0]);
      localStorage.setItem(key(city), JSON.stringify(profile));
      refresh(changed + 1);
      say(
        city +
          " defaults saved on this browser. Budget, confirmations and timing stay separate.",
      );
      edit(false);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  function patchText(p: Partial<Copy>) {
    update((v) =>
      sharedCopy(
        { ...v, brief: { ...v.brief!, approved: false } },
        { ...copyOf(v, copy), ...p },
      ),
    );
  }
  function chooseForm(id: string) {
    update({ formId: id, brief: { ...brief, confirmedForm: id } });
  }
  function switchSet(id: string) {
    try {
      fail("");
      say("");
      const a = adsets.find((x) => x.id === id);
      if (a) update(useSet(c, a));
      else
        update({
          adsetId: "",
          adsetName: "",
          locations: [],
          excludedLocations: [],
        });
    } catch (e) {
      update({
        adsetId: "",
        adsetName: "",
        locations: [],
        excludedLocations: [],
      });
      fail((e as Error).message);
    }
  }
  function timing(t: typeof brief.timing) {
    checkTime("");
    update({ brief: { ...brief, timing: t }, startAt: "" });
  }
  const proposed = city && proposedForm(business, city, forms);
  const example =
    (business === "legal" ? "Brisbane" : "Melbourne") +
    ", existing campaign, one ad set per video, $40 a day each. Confirm the usual form, use the usual copy and covers, leave off.";
  const editCopy = (
    <div className="mq-fields">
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
    </div>
  );
  return (
    <fieldset className="mq-shell" disabled={resolving}>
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
          {c.creatives.map((a, i) => {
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
                    Video {i + 1} ·{" "}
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
          <Instructions
            example={example}
            onListening={setVoiceActive}
            disabled={uploadBusy || loading || resolving}
            apply={(text) =>
              apply(parseBrief(text, c.creatives.length, zone, forms))
            }
          />
          {resolving && <Spinner label="Checking your settings" />}
          {note && (
            <p role="status" className="mq-feedback">
              {note}
            </p>
          )}
          {error && <Notice tone="warning">{error}</Notice>}
          {broken && (
            <button
              className="ma-btn"
              onClick={() => apply({ city: broken, reset: true })}
            >
              Use standard settings for {broken}
            </button>
          )}
        </section>
        <section className="ma-panel mq-section">
          <div className="mq-between">
            <h2>Upload details</h2>
            <button
              className="ma-text-btn"
              aria-label="Jump to Quick settings"
              disabled={!city}
              onClick={() => {
                edit(true);
                document
                  .getElementById("quick-ads-settings")
                  ?.scrollIntoView({ block: "center" });
              }}
            >
              <SlidersHorizontal size={15} />
              Quick settings
            </button>
          </div>
          <div className="mq-question">
            <strong>1 · Where should the ads run?</strong>
            <div className="mq-cities">
              {visibleCities.map((x) => (
                <button
                  key={x}
                  aria-pressed={city === x}
                  onClick={() => {
                    if (city !== x) void apply({ city: x });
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
                onChange={(e) => {
                  if (e.target.value) void apply({ city: e.target.value });
                }}
              >
                <option value="">More cities</option>
                {cities
                  .filter((x) => !visibleCities.includes(x))
                  .map((x) => (
                    <option key={x}>{x}</option>
                  ))}
              </select>
            </div>
            {!!c.locations.length && (
              <>
                <small className="mq-local">
                  <ShieldCheck size={15} />
                  Local only · {c.locations.map(reviewLocation).join(" + ")} ·
                  Expansion off
                </small>
                <details>
                  <summary>Check map</summary>
                  <AreaMap
                    include={c.locations}
                    exclude={c.excludedLocations}
                  />
                </details>
              </>
            )}
          </div>
          {city && (
            <>
              <div className="mq-question">
                <strong>2 · Which campaign?</strong>
                {setup.pages.length !== 1 && (
                  <Field label="Facebook Page">
                    <select
                      value={c.pageId}
                      onChange={(e) =>
                        update({
                          pageId: e.target.value,
                          formId: "",
                          brief: { ...brief, confirmedForm: "" },
                        })
                      }
                    >
                      <option value="">Choose a Page</option>
                      {setup.pages.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                <div className="mq-cities">
                  {(["existing", "new"] as const).map((v) => (
                    <button
                      key={v}
                      aria-pressed={
                        (c.mode === "new_campaign") === (v === "new")
                      }
                      onClick={() => apply({ campaign: v })}
                    >
                      {v === "new" ? "New campaign" : "Existing campaign"}
                    </button>
                  ))}
                </div>
                {c.mode === "new_campaign" ? (
                  <Field label="Campaign name">
                    <input
                      value={c.campaignName}
                      onChange={(e) => update({ campaignName: e.target.value })}
                    />
                  </Field>
                ) : (
                  <Field label="Campaign">
                    <select
                      value={c.campaignId}
                      onChange={(e) => apply({ campaignId: e.target.value })}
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
                )}
              </div>
              <div className="mq-question">
                <strong>3 · Where do the videos go?</strong>
                <div
                  className="mq-modes"
                  role="group"
                  aria-label="Group videos"
                >
                  {(
                    [
                      ["together", "One new ad set", "All videos together"],
                      ["separate", "One per video", "Separate new ad sets"],
                      ["existing", "Existing ad set", "Keep its settings"],
                    ] as const
                  ).map(([mode, title, hint]) => (
                    <button
                      key={mode}
                      aria-pressed={
                        existing ? mode === "existing" : c.layout?.mode === mode
                      }
                      disabled={
                        mode === "existing" && c.mode === "new_campaign"
                      }
                      onClick={() => apply({ mode })}
                    >
                      <b>{title}</b>
                      <small>{hint}</small>
                    </button>
                  ))}
                </div>
                {c.creatives.length > 1 && (
                  <div className="mq-row">
                    <button
                      className="ma-text-btn"
                      onClick={() => apply({ mode: "custom" })}
                    >
                      Choose groups manually
                    </button>
                  </div>
                )}
                {c.layout?.mode === "custom" && (
                  <ManualGroups c={c} update={update} />
                )}
                {existing ? (
                  <>
                    <Field label="Existing ad set">
                      <select
                        value={c.adsetId}
                        disabled={loading}
                        onChange={(e) => switchSet(e.target.value)}
                      >
                        <option value="">Choose an ad set</option>
                        {adsets
                          .filter((x) => x.campaign_id === c.campaignId)
                          .map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                      </select>
                    </Field>
                    {currentSet && (
                      <small>
                        Uses its existing audience, placements and timing. Other
                        ads stay unchanged.
                      </small>
                    )}
                  </>
                ) : (
                  <details>
                    <summary>
                      {rows.length > 1
                        ? "Check ad set names"
                        : "Ad set name · " + c.adsetName}
                    </summary>
                    <Field label="Ad set name">
                      <input
                        value={c.adsetName}
                        onChange={(e) =>
                          update({ autoName: false, adsetName: e.target.value })
                        }
                      />
                    </Field>
                    <button
                      className="ma-text-btn"
                      onClick={() => update({ autoName: true })}
                    >
                      Use automatic names
                    </button>
                    {rows.length > 1 &&
                      rows.map((r) => <p key={r.key}>{r.config.adsetName}</p>)}
                  </details>
                )}
              </div>
              <div className="mq-question">
                <strong>4 · Daily budget</strong>
                {shared || existing ? (
                  <small>
                    {totalBudget(c, currency, campaign, adsets)} · Kept
                    unchanged
                  </small>
                ) : (
                  <Field
                    label={"Per ad set (" + currency + ")"}
                    hint={
                      c.budget > 0 && rows.length > 1
                        ? totalBudget(c, currency)
                        : "Enter a fresh amount for this batch."
                    }
                  >
                    <input
                      type="number"
                      placeholder="Enter daily amount"
                      step="0.01"
                      min="0.01"
                      value={c.budget || ""}
                      onChange={(e) =>
                        update({ budget: Number(e.target.value) })
                      }
                    />
                  </Field>
                )}
              </div>
              <div className="mq-question">
                <strong>5 · Confirm the instant form</strong>
                <Field label="Facebook lead form">
                  <select
                    disabled={loading}
                    value={selectedForm?.id || ""}
                    onChange={(e) => chooseForm(e.target.value)}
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
                {selectedForm && (
                  <label className="mq-check">
                    <input
                      type="checkbox"
                      checked={brief.confirmedForm === selectedForm.id}
                      onChange={(e) =>
                        patchBrief({
                          confirmedForm: e.target.checked
                            ? selectedForm.id
                            : "",
                        })
                      }
                    />
                    Use {selectedForm.name} for every video
                  </label>
                )}
                {!selectedForm && proposed && (
                  <button
                    className="ma-btn"
                    onClick={() => chooseForm(proposed.id)}
                  >
                    Use {proposed.name}
                  </button>
                )}
              </div>
              <div className="mq-question">
                <strong>6 · Copy and covers</strong>
                <div className="mq-copy">
                  <p>{copy.text}</p>
                  <b>{copy.headline}</b>
                  {copy.description && <p>{copy.description}</p>}
                  <small>
                    {copy.url} · {copy.cta.replaceAll("_", " ")}
                  </small>
                </div>
                <details>
                  <summary>Edit copy for all videos</summary>
                  {editCopy}
                </details>
                <label className="mq-check">
                  <input
                    type="checkbox"
                    disabled={!c.creatives.length || uploadBusy}
                    checked={brief.approved}
                    onChange={(e) => patchBrief({ approved: e.target.checked })}
                  />
                  Use this copy and the covers shown above
                </label>
              </div>
              <div className="mq-question">
                <strong>7 · When should it start?</strong>
                {existing ? (
                  <small>Existing schedule unchanged. New ads stay off.</small>
                ) : (
                  <>
                    <div className="mq-cities">
                      {(
                        [
                          ["off", "Leave off"],
                          ["now", "Now"],
                          ["schedule", "Schedule"],
                        ] as const
                      ).map(([k, v]) => (
                        <button
                          key={k}
                          aria-pressed={brief.timing === k}
                          onClick={() => timing(k)}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                    {brief.timing === "schedule" && (
                      <Field label={"Start time · " + zone}>
                        <input
                          type="datetime-local"
                          value={wallTime(c.startAt, zone)}
                          onChange={(e) => {
                            try {
                              update({
                                startAt: instant(e.target.value, zone),
                              });
                              checkTime("");
                            } catch (err) {
                              update({ startAt: "" });
                              checkTime((err as Error).message);
                            }
                          }}
                        />
                      </Field>
                    )}
                    {timeError && <Notice tone="warning">{timeError}</Notice>}
                    <small>
                      All ads are prepared paused. Start times apply only after
                      manual activation. No end date.
                    </small>
                  </>
                )}
              </div>
              <div className="mq-question">
                <div className="mq-between">
                  <button
                    id="quick-ads-settings"
                    aria-expanded={showEdit}
                    className="ma-text-btn"
                    onClick={() => edit(!showEdit)}
                  >
                    <SlidersHorizontal size={15} />
                    Quick settings
                  </button>
                  <small>
                    {business === "hair" ? "Hair Transplant" : "Legal"} · {city}
                  </small>
                </div>
                {showEdit && (
                  <>
                    <small>
                      Leads · Instant forms only · Maximise leads · Highest
                      volume · Facebook Page identity · No messaging destination
                      · Multi-advertiser ads and creative enhancements off
                    </small>
                    {!existing && (
                      <>
                        <small>
                          All placements · No interests or exclusions · Audience
                          and location expansion off
                        </small>
                        <div className="mq-fields">
                          <Field label="Minimum age">
                            <input
                              type="number"
                              min="18"
                              max="65"
                              value={c.ageMin || ""}
                              onChange={(e) =>
                                update({ ageMin: +e.target.value })
                              }
                            />
                          </Field>
                          <Field label="Maximum age (65 includes older)">
                            <input
                              type="number"
                              min="18"
                              max="65"
                              value={c.ageMax || ""}
                              onChange={(e) =>
                                update({ ageMax: +e.target.value })
                              }
                            />
                          </Field>
                          <Field label="Gender">
                            <select
                              value={c.gender}
                              onChange={(e) =>
                                update({
                                  gender: e.target.value as Config["gender"],
                                })
                              }
                            >
                              <option value="all">All</option>
                              <option value="men">Men</option>
                              <option value="women">Women</option>
                            </select>
                          </Field>
                          {!!campaign && (
                            <Field label="Copy just the area">
                              <select
                                disabled={loading}
                                value=""
                                onChange={(e) => {
                                  const a = adsets.find(
                                    (x) =>
                                      x.campaign_id === c.campaignId &&
                                      x.id === e.target.value,
                                  );
                                  if (a)
                                    try {
                                      update(quickTemplate(a, c));
                                      fail("");
                                    } catch (err) {
                                      fail((err as Error).message);
                                    }
                                }}
                              >
                                <option value="">Select an ad set</option>
                                {adsets.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.name}
                                  </option>
                                ))}
                              </select>
                            </Field>
                          )}
                          <div className="mq-wide">
                            <LocationPicker
                              localOnly
                              api={api}
                              value={c.locations}
                              onChange={(locations) => update({ locations })}
                            />
                          </div>
                        </div>
                        {campaign && (
                          <div className="mq-row">
                            <button className="ma-btn" onClick={storeProfile}>
                              {saved ? "Update" : "Save"} {city} defaults
                            </button>
                            <small>
                              For this browser only. Each batch needs a fresh
                              budget and confirmations.
                            </small>
                          </div>
                        )}
                        <button
                          className="ma-text-btn"
                          onClick={() => apply({ city, reset: true })}
                        >
                          Use standard settings for this batch
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </section>
      </div>
      <aside className="ma-panel mq-summary">
        <div className="mq-between">
          <h2>Your batch</h2>
          <span className="mq-off">
            <Pause size={12} /> Off
          </span>
        </div>
        <strong>
          {campaign?.name || c.campaignName || city || setup.account?.name}
        </strong>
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
          <dd>
            {selectedForm
              ? selectedForm.name +
                (brief.confirmedForm === selectedForm.id
                  ? " · Confirmed"
                  : " · Confirm below")
              : "Choose form"}
          </dd>
          <dt>Copy &amp; covers</dt>
          <dd>{brief.approved ? "Approved" : "Check below"}</dd>
          {!existing && c.locations.length > 0 && (
            <>
              <dt>Age</dt>
              <dd>
                {c.gender === "men"
                  ? "Men · "
                  : c.gender === "women"
                    ? "Women · "
                    : "All · "}
                {c.ageMin}–{c.ageMax}
                {c.ageMax === 65 ? "+" : ""}
              </dd>
            </>
          )}
          <dt>Placements</dt>
          <dd>
            {existing
              ? "Inherited"
              : c.placements === "automatic"
                ? "All available"
                : c.platforms
                    .map((x) => (x === "facebook" ? "Facebook" : "Instagram"))
                    .join(" + ")}
          </dd>
          <dt>Location expansion</dt>
          <dd>{existing && !currentSet ? "Pending" : "Off"}</dd>
          <dt>Enhancements</dt>
          <dd>Off</dd>
          <dt>Multi-advertiser ads</dt>
          <dd>Off</dd>
          <dt>Start</dt>
          <dd>
            {existing
              ? "Inherited"
              : brief.timing === "schedule"
                ? wallTime(c.startAt, zone).replace("T", " ") + " " + zone
                : brief.timing === "off"
                  ? "Leave off"
                  : "Now, once activated"}
          </dd>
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
            {!shared && !existing && !c.budget
              ? "Enter an amount"
              : totalBudget(c, currency, campaign, adsets)}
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
    </fieldset>
  );
}
