import { QuickUpload } from "./QuickUpload";
import { defaults, answers } from "@/lib/meta-ads/brief";
import { quickErrors, setMembers } from "@/lib/meta-ads/quick";
import {
  autoSetup,
  changeStructure,
  changeDefaultForm,
  fullWebsite,
  sortedForms,
  websiteFor,
} from "@/lib/meta-ads/workflow";
import { suggestedName } from "../../../supabase/functions/_shared/meta-ads/plan";
import {
  Arrangement,
  AreaMap,
  Templates,
  Grouping,
  Sheet,
  CopySettings,
  Overrides,
} from "./Bulk";
import {
  groups,
  checkedGroups,
  layout,
  itemKey,
  totalBudget,
  verifyArea,
} from "../../../supabase/functions/_shared/meta-ads/plan";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  ExternalLink,
  FileVideo,
  FolderOpen,
  Layers3,
  Loader2,
  LockKeyhole,
  MapPin,
  Megaphone,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { metaAdsApi, type MetaAdsApi } from "@/lib/meta-ads/api";
import {
  GOALS,
  MAX_VIDEOS,
  MAX_VIDEO_BYTES,
  emptyConfig,
  emptyCreative,
  geoExpansion,
  validateConfig,
  money,
  minorUnits,
  type AdSet,
  type Asset,
  type Creative,
  type Draft,
  type Named,
  type Review,
  type Setup,
  type WizardConfig,
} from "@/lib/meta-ads/model";
import {
  inspectVideo,
  uploadAsset,
  replaceThumbnail,
} from "@/lib/meta-ads/upload";
import {
  CheckField,
  Field,
  InterestPicker,
  LocationPicker,
  Notice,
  Spinner,
} from "./fields";
import "./meta-ads.css";

const adsLabel = (count: number) => (count === 1 ? "1 ad" : count + " ads");
const STEPS = [
  "Campaign",
  "Videos & copy",
  "Audience",
  "Budget & timing",
  "Review",
];
const STATUS: Record<string, string> = {
  draft: "Draft",
  queued: "Queued",
  running: "Preparing",
  complete: "Created",
  needs_attention: "Needs attention",
  cancelled: "Paused",
  ACTIVE: "Active",
  PAUSED: "Paused",
  PENDING_REVIEW: "In review",
  DISAPPROVED: "Not approved",
  IN_PROCESS: "Processing",
  CAMPAIGN_PAUSED: "Campaign paused",
  ADSET_PAUSED: "Ad set paused",
  WITH_ISSUES: "Needs attention",
};
type UploadState = {
  key: string;
  name: string;
  percent: number;
  state: "waiting" | "reading" | "uploading" | "ready" | "error";
  assetId?: string;
  error?: string;
};
const bytes = (n: number) =>
  n >= 1024 ** 3
    ? `${(n / 1024 ** 3).toFixed(1)} GB`
    : `${(n / 1024 ** 2).toFixed(1)} MB`;
const localDate = (value: string) =>
  value
    ? new Date(
        new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60000,
      )
        .toISOString()
        .slice(0, 16)
    : "";
const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";

export function MetaAdsWizard({
  business,
  ownerKey,
  api = metaAdsApi,
  demo = false,
  onEditing,
}: {
  business: "hair" | "legal";
  onEditing?: (editing: boolean) => void;
  ownerKey: string;
  api?: MetaAdsApi;
  demo?: boolean;
}) {
  const [quick, setQuick] = useState(true);
  const [setup, setSetup] = useState<Setup | null>(null),
    [setupError, setSetupError] = useState(""),
    [loading, setLoading] = useState(true),
    [view, setView] = useState<"home" | "wizard" | "progress">("home");
  const [drafts, setDrafts] = useState<Draft[]>([]),
    [draft, setDraft] = useState<Draft | null>(null),
    [config, setConfig] = useState<WizardConfig>(emptyConfig()),
    [assets, setAssets] = useState<Asset[]>([]),
    [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false),
    [saveError, setSaveError] = useState(""),
    [savedAt, setSavedAt] = useState(""),
    [busy, setBusy] = useState(""),
    [errors, setErrors] = useState<string[]>([]),
    [review, setReview] = useState<Review | null>(null),
    [publishMode, setPublishMode] = useState<"PAUSED" | "ACTIVE">("PAUSED");
  const [adsets, setAdsets] = useState<AdSet[]>([]),
    [rawForms, setForms] = useState<Named[]>([]),
    [pixels, setPixels] = useState<Named[]>([]),
    [audiences, setAudiences] = useState<Named[]>([]),
    [choiceError, setChoiceError] = useState(""),
    [choicesLoading, setChoicesLoading] = useState(false);
  const [uploads, setUploads] = useState<UploadState[]>([]),
    [selectedAsset, setSelectedAsset] = useState(""),
    [dragging, setDragging] = useState(false),
    [bulkText, setBulkText] = useState(false),
    [browserDraft, setBrowserDraft] = useState<{
      config: WizardConfig;
      id?: string;
    } | null>(null);
  const cRef = useRef(config),
    dRef = useRef(draft),
    saveChain = useRef<Promise<unknown>>(Promise.resolve()),
    savedSignature = useRef(""),
    files = useRef(new Map<string, File>()),
    controllers = useRef(new Map<string, AbortController>()),
    fileInput = useRef<HTMLInputElement>(null),
    coverInput = useRef<HTMLInputElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    restoreInput = useRef<HTMLInputElement>(null),
    restoreAsset = useRef<Asset | null>(null);
  const storageKey = `meta-ads-draft:v1:${ownerKey}`;
  useEffect(() => {
    onEditing?.(view === "wizard");
  }, [view, onEditing]);
  const forms = sortedForms(rawForms, config);
  const website = websiteFor(business);
  const [sheet, setSheet] = useState(false),
    [schedule, setSchedule] = useState(false),
    [end, setEnd] = useState(false);
  const [saveText, rememberText] = useState(false),
    [shared, setShared] = useState(true);
  const textKey = "ma.primary:" + ownerKey;
  function defaultText() {
    try {
      return localStorage.getItem(textKey) || "";
    } catch {
      return "";
    }
  }
  function setDefault(text: string) {
    try {
      if (text) localStorage.setItem(textKey, text);
      else localStorage.removeItem(textKey);
    } catch {
      toast.error("This browser cannot save your default text.");
    }
  }
  function resetTools(c: WizardConfig) {
    setSchedule(!!c.startAt);
    setEnd(!!c.endAt);
    setSheet(false);
    setBulkText(false);
    setPublishMode("PAUSED");
    const sameText = new Set(c.creatives.map((a) => a.text)).size < 2;
    setShared(sameText);
    rememberText(
      sameText &&
        !!defaultText() &&
        (!c.creatives.length || c.creatives[0].text === defaultText()),
    );
  }
  const templateKey = "ma.templates.v2:" + ownerKey;
  const structure = groups(config),
    adCount = structure.reduce((n, r) => n + r.config.creatives.length, 0);
  const chosenAdset = adsets.find((a) => a.id === config.adsetId),
    chosenCampaign = setup?.campaigns.find((c) => c.id === config.campaignId),
    chosenPage = setup?.pages.find((p) => p.id === config.pageId);
  const existing = config.mode === "existing_adset",
    currency = setup?.account?.currency || "AUD",
    localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const uploadBusy = uploads.some((u) =>
    ["waiting", "reading", "uploading"].includes(u.state),
  );
  useEffect(() => {
    if (!uploadBusy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploadBusy]);
  const setCurrentDraft = (d: Draft | null) => {
    dRef.current = d;
    setDraft(d);
  };
  const update = useCallback(
    (patch: Partial<WizardConfig> | ((c: WizardConfig) => WizardConfig)) => {
      setConfig((prev) => {
        const next = autoSetup(
          typeof patch === "function" ? patch(prev) : { ...prev, ...patch },
        );
        if(next.brief&&prev.creatives.map(a=>a.assetId).join()!==next.creatives.map(a=>a.assetId).join())next.brief={...next.brief,approved:false};
        cRef.current = next;
        return next;
      });
      setReview(null);
      setErrors([]);
    },
    [],
  );
  const load = useCallback(async () => {
    setLoading(true);
    setSetupError("");
    try {
      const s = await api.request<Setup>("setup");
      if (s.studioVersion !== 2)
        throw Error("The multi-account upload service is not installed yet.");
      setSetup(s);
      if (s.databaseReady) setDrafts(await api.request<Draft[]>("list"));
    } catch (e) {
      setSetupError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    void load();
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) setBrowserDraft(JSON.parse(raw));
    } catch {
      /* Browser storage can be unavailable. */
    }
  }, [load, storageKey]);
  useEffect(
    () => () => {
      controllers.current.forEach((c) => c.abort());
    },
    [],
  );
  useEffect(() => {
    if (view === "wizard") heading.current?.focus();
  }, [step, view]);

  const save = useCallback(async () => {
    const task = saveChain.current
      .catch(() => undefined)
      .then(async () => {
        const current = cRef.current,
          signature = JSON.stringify(current),
          prior = dRef.current;
        if (prior && savedSignature.current === signature) return prior;
        if (prior && prior.status !== "draft")
          throw new Error("This batch has already been submitted.");
        setSaving(true);
        setSaveError("");
        try {
          const next = await api.request<Draft>("save", {
            id: prior?.id,
            revision: prior?.revision,
            config: current,
          });
          dRef.current = next;
          setDraft(next);
          savedSignature.current = signature;
          setSavedAt(new Date().toISOString());
          try {
            localStorage.setItem(
              storageKey,
              JSON.stringify({ config: cRef.current, id: next.id }),
            );
          } catch {}
          return next;
        } catch (e) {
          setSaveError(errorMessage(e));
          throw e;
        } finally {
          setSaving(false);
        }
      });
    saveChain.current = task;
    return task as Promise<Draft>;
  }, [api, storageKey]);
  useEffect(() => {
    if (view !== "wizard") return;
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ config, id: dRef.current?.id }),
      );
    } catch {}
    if (!setup?.databaseReady) return;
    const timer = setTimeout(() => {
      void save().catch(() => undefined);
    }, 1200);
    return () => clearTimeout(timer);
  }, [config, view, save, setup?.databaseReady, storageKey]);

  useEffect(() => {
    if (!setup?.configured) return;
    let active = true;
    setChoiceError("");
    setChoicesLoading(true);
    const tasks: Promise<void>[] = [];
    if (config.campaignId && config.mode !== "new_campaign")
      tasks.push(
        api
          .request<
            AdSet[]
          >("choices", { kind: "adsets", parent: config.campaignId })
          .then((r) => {
            if (active) setAdsets(r);
          }),
      );
    else setAdsets([]);
    setForms([]);
    setAdsets([]);
    if (config.pageId && config.goal === "instant_leads")
      tasks.push(
        api
          .request<Named[]>("choices", { kind: "forms", parent: config.pageId })
          .then((r) => {
            if (active) setForms(r);
          }),
      );
    else setForms([]);
    Promise.all(tasks)
      .catch((e) => {
        if (active) setChoiceError(errorMessage(e));
      })
      .finally(() => {
        if (active) setChoicesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    api,
    setup?.configured,
    config.pageId,
    config.campaignId,
    config.mode,
    config.goal,
  ]);
  useEffect(() => {
    if (!setup?.configured) return;
    let active = true;
    void Promise.all([
      api.request<Named[]>("choices", { kind: "pixels" }),
      api.request<Named[]>("choices", { kind: "audiences" }),
    ])
      .then(([p, a]) => {
        if (active) {
          setPixels(p);
          setAudiences(a);
        }
      })
      .catch((e) => {
        if (active) setChoiceError(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [api, setup?.configured]);

  const openDraft = async (id: string) => {
    setBusy("Opening batch");
    try {
      const d = await api.request<Draft>("get", { id });
      setCurrentDraft(d);
      setSavedAt(d.updated_at);
      setSaveError("");
      d.config.locationExpansion = false;
      setQuick(
        !!d.config.quickCopy &&
          !!d.config.brief &&
          d.config.goal === "instant_leads" &&
          !d.config.endAt &&
          !d.config.instagramId &&
          !d.config.advantageAudience &&
          !Object.keys(d.config.layout?.overrides || {}).length &&
          ["together", "separate", "custom"].includes(
            d.config.layout?.mode || "together",
          ),
      );
      resetTools(d.config);
      setConfig(d.config);
      cRef.current = d.config;
      savedSignature.current = JSON.stringify(d.config);
      setAssets(d.assets || []);
      setUploads([]);
      setSelectedAsset(d.config.creatives[0]?.assetId || "");
      setStep(0);
      setReview(null);
      setErrors([]);
      setView(d.status === "draft" ? "wizard" : "progress");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy("");
    }
  };
  const start = (idle = false) => {
    setQuick(idle);
    const c = emptyConfig(setup?.account?.id || setup?.profileId || "");
    c.budget=0;
    c.layout = layout();
    c.autoName = true;
    c.namingDate = new Date().toISOString();
    if (
      setup?.campaigns.some(
        (x) => x.objective === GOALS.instant_leads.objective,
      )
    )
      c.mode = "new_adset";
    if (setup?.pages.length === 1) c.pageId = setup.pages[0].id;
    if (idle) {
      c.mode = "new_adset";
      Object.assign(c, defaults(business), {brief:answers()});
    }
    c.adsetName = suggestedName(c);
    resetTools(c);
    setCurrentDraft(null);
    setConfig(c);
    cRef.current = c;
    savedSignature.current = "";
    setAssets([]);
    setUploads([]);
    setSelectedAsset("");
    setStep(0);
    setReview(null);
    setErrors([]);
    setSaveError("");
    setSavedAt("");
    setPublishMode("PAUSED");
    if (!idle) setView("wizard");
  };
  useEffect(() => {
    if (view === "home" && setup) start(true);
  }, [setup, view]);
  function useAdvanced() {
    setQuick(false);
    if (view === "home" && !config.creatives.length) {
      start();
      return;
    }
    setSchedule(!!config.startAt);
    update({ quickCity: undefined, quickCopy: undefined,brief:undefined });
    setView("wizard");
    setStep(0);
    setErrors([]);
  }
  const backHome = async () => {
    if (uploadBusy || busy) return;
    if (view === "wizard")
      try {
        await save();
      } catch {
        return;
      }
    setView("home");
    await load();
  };
  const refreshProgress = useCallback(
    async (id: string) => {
      const d = await api.request<Draft>("get", { id });
      dRef.current = d;
      setDraft(d);
      setAssets(d.assets || []);
    },
    [api],
  );
  useEffect(() => {
    if (
      view !== "progress" ||
      !draft?.id ||
      !["queued", "running"].includes(draft.status)
    )
      return;
    const timer = setInterval(() => {
      void refreshProgress(draft.id).catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [api, view, draft?.id, draft?.status, refreshProgress]);

  const updateUpload = (key: string, patch: Partial<UploadState>) =>
    setUploads((all) =>
      all.map((u) => (u.key === key ? { ...u, ...patch } : u)),
    );
  const uploadOne = async (
    key: string,
    file: File,
    id: string,
    resume?: Asset,
  ) => {
    try {
      updateUpload(key, { state: "reading", error: undefined });
      const info = await inspectVideo(file);
      let asset = resume;
      if (
        resume &&
        (file.size !== resume.size ||
          file.name !== resume.file_name ||
          info.width !== resume.width ||
          info.height !== resume.height ||
          Math.abs(info.duration - resume.duration) > 0.1)
      )
        throw new Error(
          "Choose the original file with the same name, size and duration.",
        );
      if (!asset) {
        asset = await api.request<Asset>("register", {
          id,
          file: {
            name: file.name,
            size: file.size,
            mime:
              file.type ||
              (/\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4"),
            width: info.width,
            height: info.height,
            duration: info.duration,
          },
        });
        setAssets((all) => [...all, asset!]);
        update((c) => {
          const next = {
            ...c,
            creatives: [
              ...c.creatives,
              {
                ...emptyCreative(asset!.id, file.name),
                url: c.goal === "instant_leads" ? website : "",
                text: shared ? (c.creatives[0]?.text ?? defaultText()) : "",
                ...(c.quickCopy || {}),
              },
            ],
          };
          if (next.quickCopy && next.layout?.mode === "custom")
            next.layout = setMembers(next, next.layout.count);
          return next;
        });
        setSelectedAsset((prev) => prev || asset!.id);
      }
      updateUpload(key, { state: "uploading", assetId: asset.id });
      const controller = new AbortController();
      controllers.current.set(key, controller);
      let ready: Asset;
      if (demo) {
        ready = await api.request<Asset>("complete_upload", {
          id,
          assetId: asset.id,
        });
      } else
        ready = await uploadAsset(
          api,
          id,
          asset,
          file,
          info.thumbnail,
          controller.signal,
          (percent) => updateUpload(key, { percent }),
        );
      setAssets((all) => all.map((a) => (a.id === ready.id ? ready : a)));
      updateUpload(key, { state: "ready", percent: 100 });
      controllers.current.delete(key);
      files.current.delete(key);
    } catch (e) {
      updateUpload(key, { state: "error", error: errorMessage(e) });
      controllers.current.delete(key);
    }
  };
  const addFiles = async (list: FileList | File[]) => {
    const picked = Array.from(list);
    if (
      cRef.current.creatives.length +
        uploads.filter((u) => !u.assetId).length +
        picked.length >
      MAX_VIDEOS
    ) {
      toast.error(`Use up to ${MAX_VIDEOS} videos in one batch.`);
      return;
    }
    if (
      picked.some(
        (f) =>
          !/\.(mp4|mov|webm)$/i.test(f.name) ||
          f.size > MAX_VIDEO_BYTES ||
          !f.size,
      )
    ) {
      toast.error("Choose MP4, MOV or WebM videos, each up to 1 GB.");
      return;
    }
    const jobs = picked.map((file) => ({ key: crypto.randomUUID(), file }));
    jobs.forEach((j) => files.current.set(j.key, j.file));
    setUploads((all) => [
      ...all,
      ...jobs.map((j) => ({
        key: j.key,
        name: j.file.name,
        percent: 0,
        state: "waiting" as const,
      })),
    ]);
    let id: string;
    try {
      id = (await save()).id;
    } catch (e) {
      jobs.forEach((j) =>
        updateUpload(j.key, { state: "error", error: errorMessage(e) }),
      );
      return;
    }
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(2, jobs.length) }, async () => {
        while (next < jobs.length) {
          const j = jobs[next++];
          await uploadOne(j.key, j.file, id);
        }
      }),
    );
    void save().catch(() => undefined);
  };
  const retryUpload = async (u: UploadState) => {
    const file = files.current.get(u.key);
    const asset = assets.find((a) => a.id === u.assetId);
    if (!file) {
      restoreAsset.current = asset || null;
      restoreInput.current?.click();
      return;
    }
    try {
      const d = await save();
      await uploadOne(u.key, file, d.id, asset);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const resumeAsset = async (file: File) => {
    const asset = restoreAsset.current;
    if (!asset || !draft) return;
    const key = crypto.randomUUID();
    files.current.set(key, file);
    setUploads((all) => [
      ...all,
      { key, name: file.name, assetId: asset.id, percent: 0, state: "waiting" },
    ]);
    await uploadOne(key, file, draft.id, asset);
  };
  const removeAsset = (id: string) => {
    const upload = uploads.find((u) => u.assetId === id);
    if (upload) {
      controllers.current.get(upload.key)?.abort();
      setUploads((all) => all.filter((u) => u.key !== upload.key));
      files.current.delete(upload.key);
    }
    update((c) => {
      const next = {
        ...c,
        creatives: c.creatives.filter((a) => a.assetId !== id),
      };
      if (quick && next.creatives.length < 2) next.layout = layout();
      else if (quick && next.layout?.mode === "custom")
        next.layout = setMembers(
          next,
          Math.min(next.layout.count, next.creatives.length),
        );
      return next;
    });
    setSelectedAsset((prev) => (prev === id ? "" : prev));
  };
  const changeAd = (id: string, patch: Partial<Creative>) =>
    update((c) => ({
      ...c,
      creatives: c.creatives.map((a) =>
        a.assetId === id ? { ...a, ...patch } : a,
      ),
    }));
  const nextStep = async (stage = step) => {
    if (uploadBusy) return;
    const found = validateConfig(
      config,
      assets,
      quick ? undefined : stage,
    ).filter(
      (x) =>
        !(
          stage === 0 &&
          !setup?.pages.length &&
          x.startsWith("Choose the Facebook Page")
        ),
    );
    if (quick && setup) found.unshift(...quickErrors(config, forms, setup));
    if (
      stage === 1 &&
      config.goal === "instant_leads" &&
      !forms.some((f) => f.id === config.formId)
    )
      found.push(
        choicesLoading
          ? "Wait for forms to load."
          : "Choose a Facebook lead form for this batch.",
      );
    if (
      stage === 3 &&
      !existing &&
      !quick && schedule &&
      (!config.startAt || Date.parse(config.startAt) <= Date.now())
    )
      found.push("Choose a future start time or select Now.");
    if (stage === 3 && !existing && end && !config.endAt)
      found.push("Choose an end time or select No end date.");
    if (stage === 3 && !config.pageId)
      found.push(
        "Select a verified Facebook Page on the Campaign step. Your draft is saved.",
      );
    if (stage === 1 && (!config.campaignName || !config.adsetName)) {
      setStep(0);
      setErrors([
        "Choose a campaign and name the ad sets. The videos stay in your draft.",
      ]);
      return;
    }
    if ((stage === 2 || stage === 3) && !found.length) {
      try {
        const rows = checkedGroups(config);
        for (const { config: r } of rows) {
          if (existing) {
            const target = adsets.find((x) => x.id === r.adsetId);
            if (!target) throw Error("Refresh the ad set list.");
            verifyArea(target.targeting, target.targeting);
          }
          for (const message of validateConfig(r, assets, stage))
            found.push(r.adsetName + " · " + message);
        }
      } catch (e) {
        found.push(errorMessage(e));
      }
    }
    if (found.length) {
      setErrors([...new Set(found)]);
      return;
    }
    if (stage === 3) {
      setBusy("Checking with Meta");
      try {
        const d = await save();
        const r = await api.request<Review>("review", { id: d.id });
        if (
          r.summary.adCount !== adCount ||
          r.sets?.length !== structure.length
        )
          throw Error(
            "The reviewed structure differs from the draft. No ads were submitted.",
          );
        setReview(r);
        setPublishMode("PAUSED");
        setStep(4);
      } catch (e) {
        setErrors(errorMessage(e).split("\n"));
      } finally {
        setBusy("");
      }
    } else setStep((s) => Math.min(4, s + 1));
  };
  const publish = async () => {
    if (
      !draft ||
      !review ||
      (publishMode === "ACTIVE" && (quick || !review.canActivate)) ||
      (publishMode === "ACTIVE" && !setup?.liveEnabled)
    )
      return;
    setBusy(
      publishMode === "ACTIVE" ? "Submitting batch" : "Creating paused ads",
    );
    setErrors([]);
    try {
      const result = await api.request<Draft>("publish", {
        id: draft.id,
        revision: draft.revision,
        hash: review.hash,
        mode: publishMode,
      });
      setCurrentDraft(result);
      setView("progress");
      localStorage.removeItem(storageKey);
      setBrowserDraft(null);
    } catch (e) {
      setErrors([errorMessage(e)]);
      setReview(null);
    } finally {
      setBusy("");
    }
  };
  const action = async (name: string) => {
    if (!draft) return;
    setBusy(name === "pause" ? "Requesting pause" : "Checking batch");
    try {
      if (name === "statuses") {
        const items = await api.request<any>("statuses", { id: draft.id });
        setCurrentDraft({ ...draft, progress: { ...draft.progress, items } });
      } else {
        setCurrentDraft(await api.request<Draft>(name, { id: draft.id }));
        if (name === "reopen") {
          await openDraft(draft.id);
          return;
        }
        toast.success(
          name === "pause"
            ? "Pause requested. The worker will pause this batch’s ads."
            : "Batch queued for a safe retry.",
        );
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy("");
    }
  };
  const selected =
      config.creatives.find((c) => c.assetId === selectedAsset) ||
      config.creatives[0],
    selectedVideo = assets.find((a) => a.id === selected?.assetId);

  const changeCover = async (file: File, assetId?: string) => {
    const selectedVideo = assets.find(
      (a) => a.id === (assetId || selected?.assetId),
    );
    if (!selectedVideo || !draft) return;
    setBusy("Updating cover");
    try {
      const ready = await replaceThumbnail(
        api,
        draft.id,
        selectedVideo,
        file,
        demo,
      );
      setAssets((all) => all.map((a) => (a.id === ready.id ? ready : a)));
      setReview(null);
      if(config.brief)update({brief:{...config.brief,approved:false}});
      toast.success("Video cover updated.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const quickScreen =
    view === "home" || (view === "wizard" && quick && step !== 4);
  return (
    <div className="ma-app">
      <header className="ma-header">
        <div className="ma-heading">
          <div className="ma-brand-icon">
            <Megaphone size={23} />
          </div>
          <div>
            <h1>
              {quickScreen
                ? "Quick Upload"
                : view === "wizard"
                  ? "Build your ads"
                  : "Batch activity"}
            </h1>
          </div>
        </div>
        <div className="ma-header-actions">
          <span
            className={`ma-connection ${setup?.configured ? "is-connected" : ""}`}
          >
            <span />
            {setup?.configured
              ? setup.account?.name || "Meta connected"
              : "Setup required"}
          </span>
          {view !== "home" && (
            <button
              className="ma-btn"
              onClick={() => void backHome()}
              disabled={saving || !!busy || uploadBusy}
            >
              <ArrowLeft size={16} />
              All batches
            </button>
          )}
        </div>
      </header>
      {demo && (
        <Notice>
          Interactive preview · example account · no ads will be published.
        </Notice>
      )}
      {setupError && (
        <Notice tone="warning">
          <strong>Publishing connection needs attention.</strong> {setupError}{" "}
          <button className="ma-text-btn" onClick={() => void load()}>
            Try again
          </button>
        </Notice>
      )}
      {setup?.message && (
        <Notice tone="warning">
          {setup.message}{" "}
          <button className="ma-text-btn" onClick={() => void load()}>
            Refresh connection
          </button>
        </Notice>
      )}

      {quickScreen &&
        !loading &&
        setup?.databaseReady &&
        setup.account?.id === config.accountId && (
          <fieldset className="mq-wrap" disabled={!!busy}>
            <QuickUpload
              c={config}
              setup={setup}
              business={business}
              storage={"ma.city.v2:" + business + ":" + ownerKey + ":" + config.accountId}
              api={api}
              update={(patch) => {
                if (view === "home") setView("wizard");
                update(patch);
              }}
              forms={forms}
              adsets={adsets}
              loading={choicesLoading}
              assets={assets}
              uploads={uploads}
              add={(picked) => {
                if (picked.length) {
                  setView("wizard");
                  void addFiles(picked);
                }
              }}
              remove={(id) => {
                if (uploads.some((u) => u.key === id && !u.assetId)) {
                  files.current.delete(id);
                  setUploads((us) => us.filter((u) => u.key !== id));
                } else removeAsset(id);
              }}
              cover={(f, id) => void changeCover(f, id)}
              retry={(key) => {
                const u = uploads.find((u) => u.key === key);
                if (u) void retryUpload(u);
              }}
              advanced={useAdvanced}
              review={() => void nextStep(3)}
              errors={[
                ...new Set([saveError, choiceError, ...errors].filter(Boolean)),
              ]}
              busy={busy}
              saving={saving}
              uploadBusy={uploadBusy}
            />
          </fieldset>
        )}
      {view === "home" && !loading && !setup?.account && (
        <button
          className="ma-btn"
          disabled={!setup?.databaseReady}
          onClick={() => start()}
        >
          Advanced
        </button>
      )}
      {view === "home" && (
        <>
          <Templates
            id={templateKey}
            apply={(c) => {
              if (c.accountId !== setup?.account?.id) {
                toast.error("Connect this account to use the template.");
                return;
              }
              start();
              const copy = autoSetup({
                ...c,
                budget:0,brief:undefined,quickCopy:undefined,quickCity:undefined,
                namingDate: new Date().toISOString(),
              });
              resetTools(copy);
              setConfig(copy);
              cRef.current = copy;
            }}
          />
          {browserDraft && !drafts.some((d) => d.id === browserDraft.id) && (
            <div className="ma-browser-draft">
              <div>
                <strong>You have an unfinished draft on this browser.</strong>
                <small>Pick up where you left off.</small>
              </div>
              <button
                className="ma-btn"
                onClick={() => {
                  if (browserDraft.id) {
                    void openDraft(browserDraft.id);
                  } else {
                    setCurrentDraft(null);
                    setConfig({
                      ...browserDraft.config,
                      locationExpansion: false,
                    });
                    cRef.current = {
                      ...browserDraft.config,
                      locationExpansion: false,
                    };
                    setQuick(!!browserDraft.config.brief);
                    setView("wizard");
                    setStep(0);
                  }
                }}
              >
                Resume draft
                <ArrowRight size={15} />
              </button>
            </div>
          )}
          <section className="ma-panel ma-batches">
            <div className="ma-section-head">
              <div>
                <h3>
                  Your batches <span className="ma-count">{drafts.length}</span>
                </h3>
                <p>Drafts, uploads and publishing history in one place.</p>
              </div>
              <button
                className="ma-icon-btn"
                aria-label="Refresh batches"
                onClick={() => void load()}
                disabled={loading}
              >
                <RefreshCw size={18} className={loading ? "ma-spin" : ""} />
              </button>
            </div>
            {loading ? (
              <div className="ma-empty">
                <Spinner label="Loading your workspace…" />
              </div>
            ) : drafts.length ? (
              <div className="ma-batch-table">
                <div className="ma-batch-table-head">
                  <span>Batch</span>
                  <span>Status</span>
                  <span>Updated</span>
                  <span />
                </div>
                {drafts.map((d) => (
                  <button
                    className="ma-batch-row"
                    key={d.id}
                    onClick={() => void openDraft(d.id)}
                    disabled={!!busy}
                  >
                    <span>
                      <span className="ma-batch-icon">
                        <Layers3 size={19} />
                      </span>
                      <strong>{d.name}</strong>
                    </span>
                    <span>
                      <span className={`ma-badge ma-status-${d.status}`}>
                        {STATUS[d.status]}
                      </span>
                    </span>
                    <span>
                      {new Date(d.updated_at).toLocaleDateString("en-AU", {
                        day: "numeric",
                        month: "short",
                      })}
                    </span>
                    <ChevronRight size={18} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="ma-empty">
                <FolderOpen size={32} />
                <h4>No batches yet</h4>
                <p>
                  Drop videos above to start. You can upload up to 50 videos
                  together.
                </p>
              </div>
            )}
          </section>
          <div className="ma-trust-row">
            <span>
              <LockKeyhole size={15} />
              Private video storage
            </span>
            <span>
              <Save size={15} />
              Drafts saved as you work
            </span>
            <span>
              <ShieldCheck size={15} />
              Location expansion locked off
            </span>
          </div>
        </>
      )}

      {view === "wizard" && !quickScreen && (
        <>
          <div className="ma-draft-bar">
            <div>
              <span className="ma-badge">DRAFT</span>
              <span>{config.campaignName || "Untitled batch"}</span>
            </div>
            <span className={saveError ? "ma-save-error" : "ma-save-state"}>
              {saving ? (
                <>
                  <Loader2 size={14} className="ma-spin" />
                  Saving…
                </>
              ) : saveError ? (
                <>
                  <AlertGlyph />
                  Not saved to portal
                </>
              ) : savedAt ? (
                <>
                  <Check size={14} />
                  Saved
                </>
              ) : (
                <>
                  <Save size={14} />
                  Draft in this browser
                </>
              )}
            </span>
          </div>
          {!quick && (
            <nav className="ma-steps" aria-label="Ad creation steps">
              {STEPS.map((label, index) => (
                <button
                  key={label}
                  disabled={index > step || !!busy}
                  onClick={() => {
                    setStep(index);
                    setErrors([]);
                  }}
                  aria-current={step === index ? "step" : undefined}
                  className={
                    index < step
                      ? "is-done"
                      : step === index
                        ? "is-current"
                        : ""
                  }
                >
                  <span>{index < step ? <Check size={15} /> : index + 1}</span>
                  <strong>{label}</strong>
                </button>
              ))}
            </nav>
          )}
          <div className="ma-workspace" data-step={step}>
            <main className="ma-panel ma-editor">
              <div className="ma-step-title">
                <span className="ma-eyebrow">STEP {step + 1} OF 5</span>
                <h2 ref={heading} tabIndex={-1}>
                  {
                    [
                      "Campaign and ad sets",
                      "Videos and ad copy",
                      "Audience and exclusions",
                      "Budget and timing",
                      "Everything ready for your review.",
                    ][step]
                  }
                </h2>
                <p>
                  {
                    [
                      "Select a campaign and choose a new or existing ad set.",
                      "Choose the form once, then drop in up to 50 videos.",
                      "Set the places and people you want to reach.",
                      "Set the budget and when the ads can run.",
                      "We’ve checked your draft against the current settings in Meta.",
                    ][step]
                  }
                </p>
              </div>
              {saveError && (
                <Notice tone="error">
                  {saveError}
                  <button
                    className="ma-text-btn"
                    onClick={() => void save().catch(() => undefined)}
                  >
                    Retry saving
                  </button>
                </Notice>
              )}
              {choiceError && <Notice tone="error">{choiceError}</Notice>}
              {errors.length > 0 && (
                <div className="ma-validation" role="alert">
                  <strong>A few things need your attention</strong>
                  <ul>
                    {errors.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}
              {step === 0 && (
                <div className="ma-step-body">
                  <div className="mb-stack">
                    <div className="ma-segment" aria-label="Campaign">
                      <button
                        aria-pressed={config.mode !== "new_campaign"}
                        className={
                          config.mode !== "new_campaign" ? "selected" : ""
                        }
                        onClick={() => {
                          if (config.mode === "new_campaign")
                            update(changeStructure(config, "new_adset"));
                        }}
                      >
                        Use existing campaign
                      </button>
                      <button
                        aria-pressed={config.mode === "new_campaign"}
                        className={
                          config.mode === "new_campaign" ? "selected" : ""
                        }
                        onClick={() => {
                          if (config.mode !== "new_campaign")
                            update(changeStructure(config, "new_campaign"));
                        }}
                      >
                        New campaign
                      </button>
                    </div>
                    {config.mode === "new_campaign" ? (
                      <Field label="Campaign name">
                        <input
                          maxLength={200}
                          value={config.campaignName}
                          placeholder="e.g. Perth · November leads"
                          onChange={(e) =>
                            update({ campaignName: e.target.value })
                          }
                        />
                      </Field>
                    ) : (
                      <Field label="Existing campaign">
                        <select
                          value={config.campaignId}
                          onChange={(e) => {
                            const c = setup?.campaigns.find(
                              (x) => x.id === e.target.value,
                            );
                            update({
                              campaignId: e.target.value,
                              campaignName: c?.name || "",
                              autoName: !existing,
                              adsetId: "",
                              adsetName: "",
                              layout: layout(),
                              locationExpansion: false,
                              budgetType: c?.lifetime_budget
                                ? "lifetime"
                                : "daily",
                            });
                          }}
                        >
                          <option value="">Choose a campaign</option>
                          {setup?.campaigns
                            .filter(
                              (c) =>
                                c.objective === GOALS[config.goal].objective,
                            )
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                                {c.status !== "ACTIVE" ? " · Paused" : ""}
                              </option>
                            ))}
                        </select>
                      </Field>
                    )}
                  </div>
                  <div className="mb-stack">
                    {config.mode !== "new_campaign" && (
                      <div className="ma-segment" aria-label="Ad set">
                        <button
                          aria-pressed={!existing}
                          className={!existing ? "selected" : ""}
                          onClick={() => {
                            if (existing)
                              update(changeStructure(config, "new_adset"));
                          }}
                        >
                          New ad set
                        </button>
                        <button
                          aria-pressed={existing}
                          className={existing ? "selected" : ""}
                          onClick={() => {
                            if (!existing)
                              update(changeStructure(config, "existing_adset"));
                          }}
                        >
                          Use existing ad set
                        </button>
                      </div>
                    )}
                    {existing ? (
                      <Field
                        label="Existing ad set"
                        hint="Audience, budget and schedule are inherited."
                      >
                        <select
                          value={config.adsetId}
                          disabled={choicesLoading || !config.campaignId}
                          onChange={(e) => {
                            const a = adsets.find(
                              (x) => x.id === e.target.value,
                            );
                            update({
                              layout: layout(),
                              adsetId: e.target.value,
                              adsetName: a?.name || "",
                              locationExpansion: false,
                              ...(a?.promoted_object?.pixel_id
                                ? {
                                    pixelId: a.promoted_object.pixel_id,
                                    conversionEvent: (a.promoted_object
                                      .custom_event_type ||
                                      "LEAD") as WizardConfig["conversionEvent"],
                                  }
                                : {}),
                            });
                          }}
                        >
                          <option value="">
                            {choicesLoading
                              ? "Loading ad sets…"
                              : "Choose an ad set"}
                          </option>
                          {adsets.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ) : (
                      <>
                        <Field
                          label="Ad set name"
                          hint={
                            config.autoName
                              ? "Updates with the area, video name, month and radius. Type to customise."
                              : undefined
                          }
                        >
                          <input
                            maxLength={200}
                            value={config.adsetName}
                            onChange={(e) =>
                              update({
                                autoName: false,
                                adsetName: e.target.value,
                              })
                            }
                          />
                        </Field>
                        {!config.autoName && (
                          <button
                            className="ma-text-btn"
                            onClick={() =>
                              update({
                                autoName: true,
                                namingDate:
                                  config.namingDate || new Date().toISOString(),
                              })
                            }
                          >
                            Use automatic name
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {!existing && (
                    <CopySettings
                      key={config.mode + config.campaignId}
                      c={config}
                      update={update}
                      campaigns={setup?.campaigns || []}
                      adsets={adsets}
                      currency={currency}
                    />
                  )}
                  <details
                    className="ma-details mb-settings"
                    open={
                      !chosenPage ||
                      config.goal !== "instant_leads" ||
                      !!config.instagramId
                    }
                  >
                    <summary>
                      {chosenPage ? chosenPage.name : "Choose Facebook Page"} ·{" "}
                      {config.goal === "instant_leads"
                        ? "Facebook lead form"
                        : GOALS[config.goal].label}
                      <span>Change</span>
                    </summary>
                    <Field label="Advertising goal">
                      <select
                        value={config.goal}
                        onChange={(e) =>
                          update({
                            goal: e.target.value as WizardConfig["goal"],
                            campaignId: "",
                            adsetId: "",
                            layout: layout(),
                            formId: "",
                            leadDeliveryConfirmed: false,
                            conversionEvent:
                              e.target.value === "sales" ? "PURCHASE" : "LEAD",
                          })
                        }
                      >
                        {Object.entries(GOALS).map(([key, value]) => (
                          <option key={key} value={key}>
                            {value.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <div className="ma-grid-2">
                      <Field label="Facebook Page">
                        <select
                          value={config.pageId}
                          onChange={(e) => {
                            const p = setup?.pages.find(
                              (x) => x.id === e.target.value,
                            );
                            update({
                              pageId: e.target.value,
                              instagramId: "",
                              formId: "",
                              leadDeliveryConfirmed: false,
                              creatives: config.creatives.map((a) => ({
                                ...a,
                                formId: "",
                              })),
                              layout: config.layout
                                ? {
                                    ...config.layout,
                                    overrides: Object.fromEntries(
                                      Object.entries(
                                        config.layout.overrides,
                                      ).map(([k, { formId, ...rest }]) => [
                                        k,
                                        rest,
                                      ]),
                                    ),
                                  }
                                : undefined,
                            });
                          }}
                        >
                          <option value="">Choose a Page</option>
                          {setup?.pages.map((p) => (
                            <option value={p.id} key={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field
                        label="Instagram identity"
                        hint="Your Facebook Page is used by default."
                      >
                        <select
                          value={config.instagramId}
                          onChange={(e) =>
                            update({ instagramId: e.target.value })
                          }
                        >
                          <option value="">
                            Use Facebook Page identity where supported
                          </option>
                          {chosenPage?.instagram_business_account && (
                            <option
                              value={chosenPage.instagram_business_account.id}
                            >
                              @
                              {chosenPage.instagram_business_account.username ||
                                "Connected Instagram account"}
                            </option>
                          )}
                        </select>
                      </Field>
                    </div>
                  </details>
                </div>
              )}
              {step === 1 && (
                <div className="ma-step-body">
                  {config.goal === "instant_leads" && (
                    <div className="mb-form-select">
                      <Field
                        label="Facebook lead form"
                        hint={
                          forms.length
                            ? "Applies to all videos. Campaign matches appear first, then newest forms."
                            : undefined
                        }
                      >
                        <select
                          disabled={choicesLoading || !forms.length}
                          value={config.formId}
                          onChange={(e) =>
                            update(changeDefaultForm(config, e.target.value))
                          }
                        >
                          <option value="">
                            {choicesLoading
                              ? "Loading forms…"
                              : forms.length
                                ? "Choose a lead form"
                                : "No active forms available"}
                          </option>
                          {forms.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      {(config.creatives.some((a) => a.formId) ||
                        Object.values(config.layout?.overrides || {}).some(
                          (o) => o.formId,
                        )) && (
                        <small>
                          Some videos have their own form. Changing this
                          selection replaces all form choices.
                        </small>
                      )}
                    </div>
                  )}
                  <input
                    ref={fileInput}
                    type="file"
                    multiple
                    accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                    className="ma-visually-hidden"
                    tabIndex={-1}
                    onChange={(e) => {
                      if (e.target.files) void addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <input
                    ref={restoreInput}
                    type="file"
                    accept="video/*"
                    className="ma-visually-hidden"
                    tabIndex={-1}
                    onChange={(e) => {
                      if (e.target.files?.[0])
                        void resumeAsset(e.target.files[0]);
                      e.target.value = "";
                    }}
                  />
                  <button
                    className={`ma-dropzone ${dragging ? "is-dragging" : ""}`}
                    onClick={() => fileInput.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      void addFiles(e.dataTransfer.files);
                    }}
                  >
                    <span className="ma-upload-icon">
                      <UploadCloud size={27} />
                    </span>
                    <strong>Drop your videos here, or browse files</strong>
                    <span>
                      MP4, MOV or WebM · Up to 1 GB each · {MAX_VIDEOS} videos
                      per batch
                    </span>
                    <small>
                      Uploads resume after a connection interruption. Your
                      original files stay unchanged.
                    </small>
                  </button>
                  {uploads
                    .filter((u) => !u.assetId)
                    .map((u) => (
                      <div className="ma-pending-upload" key={u.key}>
                        <FileVideo size={18} />
                        <div>
                          <strong>{u.name}</strong>
                          <small>
                            {u.error ||
                              {
                                waiting: "Waiting to upload",
                                reading: "Reading video…",
                                uploading: "Uploading…",
                                ready: "Uploaded",
                                error: "Upload failed",
                              }[u.state]}
                          </small>
                        </div>
                        {u.state === "error" && (
                          <button
                            className="ma-btn ma-small"
                            onClick={() => void retryUpload(u)}
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    ))}
                  {config.creatives.length > 0 && (
                    <>
                      <div className="ma-video-toolbar">
                        <h3>
                          {config.creatives.length}{" "}
                          {config.creatives.length === 1 ? "video" : "videos"}{" "}
                          <span className="ma-count">
                            {
                              assets.filter(
                                (a) =>
                                  a.status === "ready" &&
                                  config.creatives.some(
                                    (c) => c.assetId === a.id,
                                  ),
                              ).length
                            }{" "}
                            ready
                          </span>
                        </h3>
                        {config.creatives.length > 1 && (
                          <div className="mb-line">
                            <button
                              className="ma-btn ma-small"
                              aria-pressed={sheet}
                              onClick={() => {
                                setSheet(!sheet);
                                setBulkText(false);
                              }}
                            >
                              {sheet ? "Edit individually" : "Bulk edit"}
                            </button>
                            {!sheet && (
                              <button
                                className="ma-btn ma-small"
                                onClick={() => setBulkText(!bulkText)}
                              >
                                <Copy size={15} />
                                Apply copy to all
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      {!existing && config.creatives.length > 1 && (
                        <Arrangement c={config} update={update} />
                      )}
                      {(config.creatives.length > 1 ||
                        existing ||
                        config.layout?.mode === "custom" ||
                        config.layout?.mode === "even") && (
                        <Grouping
                          c={config}
                          update={update}
                          adsets={adsets}
                          currency={currency}
                        />
                      )}
                      {sheet && config.creatives.length > 1 ? (
                        <Sheet
                          c={config}
                          update={(p) => {
                            setShared(false);
                            rememberText(false);
                            update(p);
                          }}
                          forms={forms}
                        />
                      ) : (
                        <>
                          {bulkText && (
                            <Notice>
                              <strong>
                                Use the selected ad’s copy for every video?
                              </strong>
                              <p>
                                This replaces the text, headline, description,
                                button and website. Ad names and forms stay
                                individual.
                              </p>
                              <div className="ma-inline-actions">
                                <button
                                  className="ma-btn ma-small ma-primary"
                                  onClick={() => {
                                    if (!selected) return;
                                    const {
                                      text,
                                      headline,
                                      description,
                                      cta,
                                      url,
                                    } = selected;
                                    const copy = {
                                      text,
                                      headline,
                                      description,
                                      cta,
                                      url,
                                    };
                                    setShared(true);
                                    update((c) => ({
                                      ...c,
                                      creatives: c.creatives.map((a) => ({
                                        ...a,
                                        ...copy,
                                      })),
                                    }));
                                    setBulkText(false);
                                    toast.success(
                                      "Copy applied to all videos.",
                                    );
                                  }}
                                >
                                  Apply to {config.creatives.length} videos
                                </button>
                                <button
                                  className="ma-btn ma-small"
                                  onClick={() => setBulkText(false)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </Notice>
                          )}
                          <div className="ma-video-list">
                            {config.creatives.map((ad, index) => {
                              const asset = assets.find(
                                  (a) => a.id === ad.assetId,
                                ),
                                u = uploads.find(
                                  (u) => u.assetId === ad.assetId,
                                );
                              return (
                                <div
                                  className={`ma-video-row ${selected?.assetId === ad.assetId ? "selected" : ""}`}
                                  key={ad.assetId}
                                >
                                  <button
                                    className="ma-video-select"
                                    onClick={() => setSelectedAsset(ad.assetId)}
                                    aria-pressed={
                                      selected?.assetId === ad.assetId
                                    }
                                  >
                                    {asset?.thumbnailUrl ? (
                                      <img src={asset.thumbnailUrl} alt="" />
                                    ) : (
                                      <span className="ma-thumb-placeholder">
                                        <FileVideo size={22} />
                                      </span>
                                    )}
                                    <span>
                                      <strong>
                                        {ad.name || `Video ${index + 1}`}
                                      </strong>
                                      <small>
                                        {asset
                                          ? `${asset.width} × ${asset.height} · ${Math.round(asset.duration)} sec · ${bytes(asset.size)}`
                                          : "Video details"}
                                      </small>
                                      {u?.state === "uploading" ? (
                                        <span className="ma-upload-progress">
                                          <span
                                            style={{ width: `${u.percent}%` }}
                                          />
                                        </span>
                                      ) : null}
                                      {u?.error && (
                                        <small className="ma-inline-error">
                                          {u.error}
                                        </small>
                                      )}
                                    </span>
                                  </button>
                                  <span
                                    className={`ma-badge ${asset?.status === "ready" ? "ma-badge-success" : ""}`}
                                  >
                                    {asset?.status === "ready"
                                      ? "Ready"
                                      : u?.state === "uploading"
                                        ? `${u.percent}%`
                                        : "Upload needed"}
                                  </span>
                                  {u?.state === "uploading" ? (
                                    <button
                                      className="ma-icon-btn"
                                      aria-label={`Pause upload ${ad.name}`}
                                      onClick={() =>
                                        controllers.current.get(u.key)?.abort()
                                      }
                                    >
                                      <Pause size={16} />
                                    </button>
                                  ) : asset?.status !== "ready" ? (
                                    <button
                                      className="ma-icon-btn"
                                      aria-label={`Resume upload ${ad.name}`}
                                      onClick={() => {
                                        if (u) void retryUpload(u);
                                        else {
                                          restoreAsset.current = asset || null;
                                          restoreInput.current?.click();
                                        }
                                      }}
                                    >
                                      <RefreshCw size={16} />
                                    </button>
                                  ) : null}
                                  <button
                                    className="ma-icon-btn"
                                    aria-label={`Remove video ${ad.name}`}
                                    onClick={() => removeAsset(ad.assetId)}
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                          {selected && (
                            <div className="ma-ad-editor">
                              <div className="ma-section-head">
                                <h3>Edit ad details</h3>
                                <span className="ma-muted">
                                  {config.creatives.findIndex(
                                    (c) => c.assetId === selected.assetId,
                                  ) + 1}{" "}
                                  of {config.creatives.length}
                                </span>
                              </div>
                              <input
                                ref={coverInput}
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="ma-visually-hidden"
                                tabIndex={-1}
                                onChange={(e) => {
                                  if (e.target.files?.[0])
                                    void changeCover(e.target.files[0]);
                                  e.target.value = "";
                                }}
                              />
                              <div className="ma-cover-control">
                                {selectedVideo?.thumbnailUrl && (
                                  <img
                                    src={selectedVideo.thumbnailUrl}
                                    alt="Selected video cover"
                                  />
                                )}
                                <div>
                                  <strong>Video cover</strong>
                                  <small>
                                    Choose the image people see before the video
                                    plays.
                                  </small>
                                  <button
                                    className="ma-btn ma-small"
                                    disabled={
                                      !!busy ||
                                      selectedVideo?.status !== "ready"
                                    }
                                    onClick={() => coverInput.current?.click()}
                                  >
                                    Change cover
                                  </button>
                                </div>
                              </div>
                              <Field label="Ad name">
                                <input
                                  maxLength={200}
                                  value={selected.name}
                                  onChange={(e) =>
                                    changeAd(selected.assetId, {
                                      name: e.target.value,
                                    })
                                  }
                                />
                              </Field>
                              <Field label="Primary text">
                                <textarea
                                  rows={4}
                                  maxLength={10000}
                                  value={selected.text}
                                  placeholder="Write the message above the video…"
                                  onChange={(e) => {
                                    const text = e.target.value;
                                    if (shared)
                                      update((c) => ({
                                        ...c,
                                        creatives: c.creatives.map((a) => ({
                                          ...a,
                                          text,
                                        })),
                                      }));
                                    else changeAd(selected.assetId, { text });
                                    if (saveText) setDefault(text);
                                  }}
                                />
                              </Field>
                              <div className="mb-checks">
                                {config.creatives.length > 1 && (
                                  <label>
                                    <input
                                      type="checkbox"
                                      checked={shared}
                                      onChange={(e) => {
                                        setShared(e.target.checked);
                                        if (!e.target.checked)
                                          rememberText(false);
                                        if (e.target.checked)
                                          update({
                                            creatives: config.creatives.map(
                                              (a) => ({
                                                ...a,
                                                text: selected.text,
                                              }),
                                            ),
                                          });
                                      }}
                                    />
                                    Same text on all videos
                                  </label>
                                )}
                                <label>
                                  <input
                                    type="checkbox"
                                    checked={saveText}
                                    onChange={(e) => {
                                      rememberText(e.target.checked);
                                      setDefault(
                                        e.target.checked ? selected.text : "",
                                      );
                                    }}
                                  />
                                  Remember for{" "}
                                  {business === "legal" ? "Legal" : "Hair"} on
                                  this browser
                                </label>
                              </div>
                              <div className="ma-grid-2">
                                <Field label="Headline">
                                  <input
                                    maxLength={255}
                                    value={selected.headline}
                                    placeholder="A short, clear headline"
                                    onChange={(e) =>
                                      changeAd(selected.assetId, {
                                        headline: e.target.value,
                                      })
                                    }
                                  />
                                </Field>
                                <Field label="Button">
                                  <select
                                    value={selected.cta}
                                    onChange={(e) =>
                                      changeAd(selected.assetId, {
                                        cta: e.target.value,
                                      })
                                    }
                                  >
                                    {[
                                      ["LEARN_MORE", "Learn more"],
                                      ["SIGN_UP", "Sign up"],
                                      ["GET_QUOTE", "Get quote"],
                                      ["CONTACT_US", "Contact us"],
                                      ["SHOP_NOW", "Shop now"],
                                      ["APPLY_NOW", "Apply now"],
                                      ["SUBSCRIBE", "Subscribe"],
                                    ].map(([v, l]) => (
                                      <option key={v} value={v}>
                                        {l}
                                      </option>
                                    ))}
                                  </select>
                                </Field>
                              </div>
                              <Field label="Description (optional)">
                                <input
                                  maxLength={255}
                                  value={selected.description}
                                  onChange={(e) =>
                                    changeAd(selected.assetId, {
                                      description: e.target.value,
                                    })
                                  }
                                />
                              </Field>
                              <Field label="Website">
                                <input
                                  type="text"
                                  inputMode="url"
                                  value={selected.url}
                                  placeholder={website}
                                  onChange={(e) =>
                                    changeAd(selected.assetId, {
                                      url: e.target.value,
                                    })
                                  }
                                  onBlur={(e) =>
                                    changeAd(selected.assetId, {
                                      url: fullWebsite(e.target.value),
                                    })
                                  }
                                />
                              </Field>
                              {config.goal === "instant_leads" &&
                                config.creatives.length > 1 && (
                                  <details
                                    className="ma-details"
                                    open={!!selected.formId}
                                  >
                                    <summary>
                                      Use a different form for this video
                                    </summary>
                                    <Field label="Video form">
                                      <select
                                        value={selected.formId || ""}
                                        onChange={(e) =>
                                          changeAd(selected.assetId, {
                                            formId: e.target.value,
                                          })
                                        }
                                      >
                                        <option value="">
                                          Use shared form
                                        </option>
                                        {forms.map((f) => (
                                          <option value={f.id} key={f.id}>
                                            {f.name}
                                          </option>
                                        ))}
                                      </select>
                                    </Field>
                                  </details>
                                )}
                              {selected.urlTags && (
                                <Field label="Existing URL parameters">
                                  <input
                                    value={selected.urlTags}
                                    onChange={(e) =>
                                      changeAd(selected.assetId, {
                                        urlTags: e.target.value,
                                      })
                                    }
                                  />
                                </Field>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              )}

              {step === 2 && (
                <div className="ma-step-body">
                  {existing ? (
                    <>
                      <Notice>
                        <strong>
                          Audience inherited from{" "}
                          {chosenAdset?.name || "the selected ad set"}.
                        </strong>{" "}
                        Location, age, exclusions and placements apply to every
                        ad in this ad set.
                      </Notice>
                      {structure.map((r) => (
                        <div key={r.key}>
                          <h4>
                            {
                              adsets.find((a) => a.id === r.config.adsetId)
                                ?.name
                            }
                          </h4>
                          <InheritedAudience
                            adset={adsets.find(
                              (a) => a.id === r.config.adsetId,
                            )}
                          />
                        </div>
                      ))}
                      <button
                        className="ma-btn"
                        onClick={() => {
                          update({
                            mode: "new_adset",
                            layout: layout(),
                            adsetId: "",
                            adsetName: `${config.adsetName} · New audience`,
                            locationExpansion: false,
                          });
                          setStep(2);
                        }}
                      >
                        Create a separate ad set instead
                        <ArrowRight size={15} />
                      </button>
                    </>
                  ) : (
                    <>
                      <h3 className="ma-subheading">Locations</h3>
                      <LocationPicker
                        api={api}
                        value={config.locations}
                        onChange={(locations) =>
                          update({ locations, locationExpansion: false })
                        }
                      />
                      <details className="ma-details">
                        <summary>
                          Exclude locations
                          <ChevronDown size={16} />
                        </summary>
                        <LocationPicker
                          api={api}
                          value={config.excludedLocations}
                          onChange={(excludedLocations) =>
                            update({ excludedLocations })
                          }
                          excluded
                        />
                      </details>
                      <AreaMap
                        key={
                          config.locations.length +
                          "-" +
                          config.excludedLocations.length
                        }
                        include={config.locations}
                        exclude={config.excludedLocations}
                      />
                    </>
                  )}
                  <div className="ma-location-guard">
                    <div className="ma-guard-title">
                      <ShieldCheck size={20} />
                      <strong>Location expansion is locked off</strong>
                    </div>
                    <p>
                      Any unverified or expanded area blocks this batch. Meta
                      may include recent visitors. Only the targeting settings
                      can be verified.
                    </p>
                  </div>
                  {!existing && (
                    <>
                      <div className="ma-divider" />
                      <div className="ma-grid-3">
                        <Field label="Minimum age">
                          <input
                            type="number"
                            min={18}
                            max={65}
                            value={config.ageMin}
                            onChange={(e) =>
                              update({ ageMin: Number(e.target.value) })
                            }
                          />
                        </Field>
                        <Field
                          label="Maximum age"
                          hint="65 includes people aged 65 and over."
                        >
                          <input
                            type="number"
                            min={18}
                            max={65}
                            value={config.ageMax}
                            onChange={(e) =>
                              update({ ageMax: Number(e.target.value) })
                            }
                          />
                        </Field>
                        <Field label="Gender">
                          <select
                            value={config.gender}
                            onChange={(e) =>
                              update({
                                gender: e.target
                                  .value as WizardConfig["gender"],
                              })
                            }
                          >
                            <option value="all">Everyone</option>
                            <option value="men">Men</option>
                            <option value="women">Women</option>
                          </select>
                        </Field>
                      </div>
                      <details className="ma-details">
                        <summary>
                          Interests, saved audiences & expansion
                          <ChevronDown size={16} />
                        </summary>
                        <InterestPicker
                          api={api}
                          value={config.interests}
                          onChange={(interests) => update({ interests })}
                        />
                        <AudienceSelect
                          title="Include custom / lookalike audiences"
                          value={config.audiences}
                          choices={audiences}
                          onChange={(audiences) => update({ audiences })}
                        />
                        <AudienceSelect
                          title="Exclude custom audiences"
                          value={config.excludedAudiences}
                          choices={audiences}
                          onChange={(excludedAudiences) =>
                            update({ excludedAudiences })
                          }
                        />
                        <CheckField
                          checked={config.advantageAudience}
                          onChange={(advantageAudience) =>
                            update({ advantageAudience })
                          }
                          title="Use Advantage+ audience"
                          description="Meta may expand audience suggestions. For strict age and gender limits, keep this off. Location expansion remains a separate choice."
                        />
                      </details>
                      <details className="ma-details">
                        <summary>
                          Placements
                          <ChevronDown size={16} />
                        </summary>
                        <div className="ma-segment">
                          <button
                            className={
                              config.placements === "automatic"
                                ? "selected"
                                : ""
                            }
                            onClick={() => update({ placements: "automatic" })}
                          >
                            Automatic
                          </button>
                          <button
                            className={
                              config.placements === "manual" ? "selected" : ""
                            }
                            onClick={() => update({ placements: "manual" })}
                          >
                            Choose placements
                          </button>
                        </div>
                        {config.placements === "automatic" ? (
                          <p>
                            Meta chooses eligible placements for your goal and
                            video. Review your video’s framing for both feeds
                            and full-screen placements.
                          </p>
                        ) : (
                          <div className="ma-grid-2">
                            {(["facebook", "instagram"] as const).map(
                              (platform) => (
                                <div key={platform}>
                                  <CheckField
                                    checked={config.platforms.includes(
                                      platform,
                                    )}
                                    onChange={(enabled) =>
                                      update({
                                        platforms: enabled
                                          ? [...config.platforms, platform]
                                          : config.platforms.filter(
                                              (p) => p !== platform,
                                            ),
                                      })
                                    }
                                    title={
                                      platform === "facebook"
                                        ? "Facebook"
                                        : "Instagram"
                                    }
                                  />
                                  {config.platforms.includes(platform) &&
                                    (platform === "facebook"
                                      ? [
                                          ["feed", "Feed"],
                                          ["story", "Stories"],
                                          ["facebook_reels", "Reels"],
                                          ["video_feeds", "Video feeds"],
                                          ["marketplace", "Marketplace"],
                                          ["instream_video", "In-stream video"],
                                          ["search", "Search"],
                                          [
                                            "facebook_reels_overlay",
                                            "Reels overlay",
                                          ],
                                          ["profile_feed", "Profile feed"],
                                          ["notification", "Notifications"],
                                        ]
                                      : [
                                          ["stream", "Feed"],
                                          ["story", "Stories"],
                                          ["reels", "Reels"],
                                          ["explore", "Explore"],
                                          ["profile_feed", "Profile feed"],
                                          ["ig_search", "Search"],
                                        ]
                                    ).map(([v, l]) => {
                                      const key =
                                        platform === "facebook"
                                          ? "facebookPositions"
                                          : "instagramPositions";
                                      return (
                                        <CheckField
                                          key={v}
                                          title={l}
                                          checked={config[key].includes(v)}
                                          onChange={(checked) =>
                                            update({
                                              [key]: checked
                                                ? [...config[key], v]
                                                : config[key].filter(
                                                    (p) => p !== v,
                                                  ),
                                            })
                                          }
                                        />
                                      );
                                    })}
                                </div>
                              ),
                            )}
                          </div>
                        )}
                      </details>
                    </>
                  )}
                </div>
              )}

              {step === 3 && (
                <div className="ma-step-body">
                  {config.goal === "instant_leads" ? null : [
                      "website_leads",
                      "sales",
                    ].includes(config.goal) ? (
                    <div className="ma-grid-2">
                      <Field label="Meta pixel">
                        <select
                          disabled={existing}
                          value={config.pixelId}
                          onChange={(e) => update({ pixelId: e.target.value })}
                        >
                          <option value="">Choose a pixel</option>
                          {pixels.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Conversion event">
                        <select
                          disabled={existing}
                          value={config.conversionEvent}
                          onChange={(e) =>
                            update({
                              conversionEvent: e.target
                                .value as WizardConfig["conversionEvent"],
                            })
                          }
                        >
                          <option value="LEAD">Lead</option>
                          <option value="PURCHASE">Purchase</option>
                          <option value="COMPLETE_REGISTRATION">
                            Complete registration
                          </option>
                        </select>
                      </Field>
                    </div>
                  ) : (
                    <Notice>
                      {config.goal === "traffic"
                        ? "People go to the website URL on each ad. Meta optimizes for link clicks."
                        : config.goal === "video_views"
                          ? "Meta optimizes for ThruPlay video views."
                          : "Meta optimizes to reach people in your selected audience."}
                    </Notice>
                  )}
                  <h3 className="ma-subheading">Budget</h3>
                  {existing ? (
                    <>
                      <Notice>
                        <strong>
                          Using the existing ad set’s budget and schedule.
                        </strong>{" "}
                        All videos share that budget.
                      </Notice>
                      <dl className="ma-definition">
                        <dt>Ad set</dt>
                        <dd>{chosenAdset?.name}</dd>
                        <dt>Budget</dt>
                        <dd>
                          {chosenCampaign?.daily_budget ||
                          chosenAdset?.daily_budget
                            ? `${money(Number(chosenCampaign?.daily_budget || chosenAdset?.daily_budget) / minorUnits(1, currency), currency)} daily`
                            : `${money(Number(chosenCampaign?.lifetime_budget || chosenAdset?.lifetime_budget || 0) / minorUnits(1, currency), currency)} lifetime`}
                        </dd>
                        <dt>Starts</dt>
                        <dd>
                          {chosenAdset?.start_time
                            ? new Date(chosenAdset.start_time).toLocaleString()
                            : "Already started"}
                        </dd>
                        <dt>Ends</dt>
                        <dd>
                          {chosenAdset?.end_time
                            ? new Date(chosenAdset.end_time).toLocaleString()
                            : "No end date"}
                        </dd>
                      </dl>
                    </>
                  ) : (
                    <>
                      {!!(
                        chosenCampaign?.daily_budget ||
                        chosenCampaign?.lifetime_budget
                      ) && config.mode === "new_adset" ? (
                        <Notice>
                          <strong>Using the campaign’s shared budget.</strong>{" "}
                          This new ad set competes for the campaign budget
                          alongside its other ad sets.
                        </Notice>
                      ) : (
                        <>
                          <div className="ma-grid-2">
                            <Field label="Budget type">
                              <select
                                value={config.budgetType}
                                onChange={(e) =>
                                  update({
                                    budgetType: e.target
                                      .value as WizardConfig["budgetType"],
                                  })
                                }
                              >
                                <option value="daily">
                                  Daily average budget
                                </option>
                                <option value="lifetime">
                                  Lifetime budget
                                </option>
                              </select>
                            </Field>
                            <Field
                              label={`Amount (${currency})`}
                              hint={
                                config.budgetScope === "campaign"
                                  ? "Total for the whole campaign."
                                  : "Applied to each ad set unless you customise it below."
                              }
                            >
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={config.budget||""}
                                onChange={(e) =>
                                  update({ budget: Number(e.target.value) })
                                }
                              />
                            </Field>
                          </div>
                          {config.mode === "new_campaign" && (
                            <Field label="Budget allocation">
                              <select
                                value={config.budgetScope}
                                onChange={(e) =>
                                  update({
                                    budgetScope: e.target
                                      .value as WizardConfig["budgetScope"],
                                    layout: config.layout
                                      ? {
                                          ...config.layout,
                                          overrides: Object.fromEntries(
                                            Object.entries(
                                              config.layout.overrides,
                                            ).map(([k, v]) => {
                                              const { budget, ...rest } = v;
                                              return [k, rest];
                                            }),
                                          ),
                                        }
                                      : undefined,
                                  })
                                }
                              >
                                <option value="adset">
                                  Set a budget per ad set
                                </option>
                                <option value="campaign">
                                  Let Meta share a campaign budget across ad
                                  sets
                                </option>
                              </select>
                            </Field>
                          )}
                        </>
                      )}
                      <div className="mb-schedule">
                        <div className="mb-stack">
                          <strong>Start</strong>
                          <div className="ma-segment">
                            <button
                              aria-pressed={!schedule}
                              className={!schedule ? "selected" : ""}
                              onClick={() => {
                                setSchedule(false);
                                update({ startAt: "" });
                              }}
                            >
                              Now
                            </button>
                            <button
                              aria-pressed={schedule}
                              className={schedule ? "selected" : ""}
                              onClick={() => setSchedule(true)}
                            >
                              Schedule
                            </button>
                          </div>
                          {schedule && (
                            <Field label="Start date and time">
                              <input
                                type="datetime-local"
                                value={localDate(config.startAt)}
                                onChange={(e) =>
                                  update({
                                    startAt: e.target.value
                                      ? new Date(e.target.value).toISOString()
                                      : "",
                                  })
                                }
                              />
                            </Field>
                          )}
                        </div>
                        <div className="mb-stack">
                          <strong>End</strong>
                          <div className="ma-segment">
                            <button
                              aria-pressed={
                                !end && config.budgetType !== "lifetime"
                              }
                              disabled={config.budgetType === "lifetime"}
                              className={
                                !end && config.budgetType !== "lifetime"
                                  ? "selected"
                                  : ""
                              }
                              onClick={() => {
                                setEnd(false);
                                update({ endAt: "" });
                              }}
                            >
                              No end date
                            </button>
                            <button
                              aria-pressed={
                                end || config.budgetType === "lifetime"
                              }
                              className={
                                end || config.budgetType === "lifetime"
                                  ? "selected"
                                  : ""
                              }
                              onClick={() => setEnd(true)}
                            >
                              Set end date
                            </button>
                          </div>
                          {(end ||
                            config.budgetType === "lifetime" ||
                            config.endAt) && (
                            <Field label="End date and time">
                              <input
                                type="datetime-local"
                                value={localDate(config.endAt)}
                                onChange={(e) => {
                                  setEnd(true);
                                  update({
                                    endAt: e.target.value
                                      ? new Date(e.target.value).toISOString()
                                      : "",
                                  });
                                }}
                              />
                            </Field>
                          )}
                        </div>
                      </div>
                      <p className="ma-field-note">
                        {schedule || end || config.budgetType === "lifetime"
                          ? "Times shown in " + localTimezone + ". "
                          : ""}
                        A start time never turns on a paused ad set.
                      </p>
                      <details className="ma-details">
                        <summary>
                          Bidding & advertiser details
                          <ChevronDown size={16} />
                        </summary>
                        <Field label="Bid strategy">
                          <select
                            value={config.bidStrategy}
                            onChange={(e) =>
                              update({
                                bidStrategy: e.target
                                  .value as WizardConfig["bidStrategy"],
                              })
                            }
                          >
                            <option value="LOWEST_COST_WITHOUT_CAP">
                              Highest volume (recommended)
                            </option>
                            <option value="COST_CAP">
                              Cost per result goal
                            </option>
                          </select>
                        </Field>
                        {config.bidStrategy === "COST_CAP" && (
                          <Field
                            label={`Cost per result goal (${currency})`}
                            hint="Can restrict delivery. This is a bidding goal, not a guaranteed price."
                          >
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={config.bidAmount}
                              onChange={(e) =>
                                update({ bidAmount: Number(e.target.value) })
                              }
                            />
                          </Field>
                        )}
                        <div className="ma-grid-2">
                          <Field label="Beneficiary (if required)">
                            <input
                              value={config.beneficiary}
                              placeholder="Business benefiting from the ad"
                              onChange={(e) =>
                                update({ beneficiary: e.target.value })
                              }
                            />
                          </Field>
                          <Field label="Payer (if different)">
                            <input
                              value={config.payer}
                              placeholder="Business paying for the ad"
                              onChange={(e) =>
                                update({ payer: e.target.value })
                              }
                            />
                          </Field>
                        </div>
                      </details>
                    </>
                  )}
                  <Overrides
                    c={config}
                    update={update}
                    adsets={adsets}
                    campaign={chosenCampaign}
                    currency={currency}
                    api={api}
                    forms={forms}
                    audiences={audiences}
                  />
                  <div className="mb-off">
                    <Pause size={17} />
                    <div>
                      <strong>
                        {existing
                          ? "Start with new ads off"
                          : "Start with the ad set off"}
                      </strong>
                      <small>
                        {existing
                          ? "The existing campaign and ad set stay unchanged."
                          : "The new ad set and its ads stay paused until you turn them on in Meta."}
                      </small>
                    </div>
                    <b>Off</b>
                  </div>
                  <Templates id={templateKey} c={config} />
                </div>
              )}

              {step === 4 && (
                <div className="ma-step-body">
                  {!review ? (
                    <Notice tone="warning">
                      The review needs refreshing.{" "}
                      <button
                        className="ma-text-btn"
                        onClick={() => {
                          setStep(3);
                          setErrors([]);
                        }}
                      >
                        Return to checks
                      </button>
                    </Notice>
                  ) : (
                    <>
                      <div className="ma-review-check">
                        <CheckCircle2 size={23} />
                        <div>
                          <strong>Connected settings checked</strong>
                          <span>
                            {adsLabel(review.summary.adCount)} ·{" "}
                            {review.summary.account.name} ·{" "}
                            {review.summary.account.currency}
                          </span>
                        </div>
                      </div>
                      <dl className="ma-definition">
                        <dt>Campaign</dt>
                        <dd>{review.summary.campaign}</dd>
                        <dt>Ad set</dt>
                        <dd>{review.summary.adset}</dd>
                        <dt>Appears from</dt>
                        <dd>{review.summary.page}</dd>
                        <dt>Goal</dt>
                        <dd>{GOALS[config.goal].label}</dd>
                        <dt>Budget</dt>
                        <dd>{review.summary.budget}</dd>
                        <dt>Locations</dt>
                        <dd>
                          {review.summary.locations.join("; ") ||
                            "See inherited targeting"}
                        </dd>
                        <dt>Location expansion</dt>
                        <dd>
                          <span
                            className={`ma-badge ${review.summary.locationExpansion ? "ma-badge-warning" : "ma-badge-success"}`}
                          >
                            {review.summary.locationExpansion
                              ? "ON · You explicitly opted in"
                              : existing
                                ? "OFF · Verified with Meta"
                                : "OFF · Required for this new ad set"}
                          </span>
                        </dd>
                        <dt>
                          {config.goal === "instant_leads"
                            ? "Lead form"
                            : "Website"}
                        </dt>
                        <dd>
                          {config.goal === "instant_leads"
                            ? forms.find((f) => f.id === config.formId)?.name ||
                              config.formId
                            : "Website URL on each ad"}
                        </dd>
                        {config.locations.some((l) => l.type === "pin") && (
                          <>
                            <dt>Copied pin</dt>
                            <dd>
                              {config.locations
                                .filter((l) => l.type === "pin")
                                .map(
                                  (l) =>
                                    l.latitude +
                                    ", " +
                                    l.longitude +
                                    " · " +
                                    l.radius +
                                    " km",
                                )
                                .join(" / ")}
                            </dd>
                          </>
                        )}
                        <dt>Multi-advertiser ads</dt><dd>Off</dd>
                        <dt>Creative enhancements</dt><dd>Off</dd>
                        <dt>Schedule</dt>
                        <dd>
                          {existing
                            ? "Inherited from existing ad set"
                            : `${config.startAt ? new Date(config.startAt).toLocaleString("en-AU",{timeZone:setup?.account?.timezone_name,timeZoneName:"short"}) : config.brief?.timing==="off"?"Leave off":"Now, once switched on"}${config.endAt ? ` → ${new Date(config.endAt).toLocaleString()}` : " · No end date"}`}
                        </dd>
                      </dl>
                      <details className="ma-details" open>
                        <summary>
                          {config.creatives.length} source{" "}
                          {config.creatives.length === 1 ? "video" : "videos"} ·{" "}
                          {adsLabel(adCount)}
                          <ChevronDown size={16} />
                        </summary>
                        <div className="ma-review-ads">
                          {config.creatives.map((ad) => (
                            <div key={ad.assetId}>
                              <FileVideo size={17} />
                              <div>
                                <strong>{ad.name}</strong>
                                <small>{ad.headline}</small>
                                <small>{ad.url}</small>
                                {config.goal === "instant_leads" &&
                                  ad.formId && (
                                    <small>
                                      Form override ·{" "}
                                      {forms.find((f) => f.id === ad.formId)
                                        ?.name || ad.formId}
                                    </small>
                                  )}
                              </div>
                              <CheckCircle2 size={17} />
                            </div>
                          ))}
                        </div>
                      </details>
                      {review.imports?.map((f) => (
                        <Notice
                          key={f.id}
                          tone={f.lastImport ? "success" : "warning"}
                        >
                          <strong>
                            {forms.find((x) => x.id === f.id)?.name || f.id}
                          </strong>{" "}
                          ·{" "}
                          {f.lastImport
                            ? "Last lead received in BOLD on " +
                              new Date(f.lastImport).toLocaleDateString(
                                "en-AU",
                                {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                  timeZone: "Australia/Sydney",
                                },
                              ) +
                              "."
                            : f.checked
                              ? "No matching import in the past 90 days."
                              : "Could not check recent imports."}
                        </Notice>
                      ))}
                      {review.warnings.map((w) => (
                        <Notice key={w} tone="warning">
                          {w}
                        </Notice>
                      ))}
                      <div className="mb-block">
                        {review.sets?.map((s, i) => (
                          <div className="mb-review" key={i}>
                            <b>
                              {s.name} · {adsLabel(s.ads)}
                            </b>
                            <p>{s.locations.join(", ")}</p>
                            {s.excluded.length > 0 && (
                              <p>Excluded · {s.excluded.join(", ")}</p>
                            )}
                            <small>
                              {s.budget}{" "}
                              {s.form
                                ? " · " +
                                  (forms.find((f) => f.id === s.form)?.name ||
                                    s.form)
                                : ""}
                            </small>
                          </div>
                        ))}
                      </div>
                      {!setup?.liveEnabled && (
                        <Notice>
                          Live delivery is locked. Creating paused ads still
                          sends them to Meta.
                        </Notice>
                      )}
                      <fieldset className="ma-publish-options">
                        <legend>
                          How would you like to create this batch?
                        </legend>
                        <label
                          className={publishMode === "PAUSED" ? "selected" : ""}
                        >
                          <input
                            type="radio"
                            name="publish-mode"
                            checked={publishMode === "PAUSED"}
                            onChange={() => setPublishMode("PAUSED")}
                          />
                          <span>
                            <strong>
                              {existing
                                ? "Start with new ads off"
                                : "Start with the ad set off"}
                            </strong>
                            <small>
                              {existing
                                ? "New ads stay off. Existing ads and their ad set stay as they are."
                                : "New ad sets and ads are created paused. No spend until activated."}
                            </small>
                          </span>
                          <Pause size={18} />
                        </label>
                        {!quick && setup?.liveEnabled && (
                          <label
                            className={
                              publishMode === "ACTIVE" ? "selected" : ""
                            }
                          >
                            <input
                              type="radio"
                              name="publish-mode"
                              checked={publishMode === "ACTIVE"}
                              disabled={
                                !review.canActivate || !setup?.liveEnabled
                              }
                              onChange={() => setPublishMode("ACTIVE")}
                            />
                            <span>
                              <strong>
                                Publish and start delivery when approved
                              </strong>
                              <small>
                                Authorizes spending from the budget shown above,
                                subject to schedule and Meta review.
                              </small>
                            </span>
                            <Play size={18} />
                          </label>
                        )}
                      </fieldset>
                      {review.activationBlockers.map((e) => (
                        <Notice key={e} tone="warning">
                          {e}
                        </Notice>
                      ))}
                      {!setup?.workerReady && (
                        <Notice tone="warning">
                          The publishing worker must be connected before this
                          batch can be submitted.
                        </Notice>
                      )}
                    </>
                  )}
                </div>
              )}
              {uploadBusy && (
                <Notice>
                  Keep this page open while videos upload. You can edit their
                  copy as they finish.
                </Notice>
              )}
              <footer className="ma-editor-footer">
                <button
                  className="ma-btn"
                  disabled={step === 0 || !!busy}
                  onClick={() => {
                    setStep((s) => s - 1);
                    setErrors([]);
                  }}
                >
                  <ArrowLeft size={16} />
                  Back
                </button>
                <div>
                  <button
                    className="ma-btn ma-save-btn"
                    disabled={saving || !!busy || uploadBusy}
                    onClick={() =>
                      void save()
                        .then(() => toast.success("Draft saved."))
                        .catch(() => undefined)
                    }
                  >
                    <Save size={16} />
                    Save draft
                  </button>
                  {step < 4 ? (
                    <button
                      className="ma-btn ma-primary"
                      disabled={!!busy || saving || uploadBusy}
                      onClick={() => void nextStep()}
                    >
                      {busy ? (
                        <Spinner label={busy} />
                      ) : (
                        <>
                          {step === 3 ? "Check & review" : "Continue"}
                          <ArrowRight size={16} />
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      className="ma-btn ma-primary"
                      disabled={
                        !!busy ||
                        !review ||
                        !setup?.workerReady ||
                        saving ||
                        uploadBusy ||
                        review.summary.adCount !== adCount
                      }
                      onClick={() => void publish()}
                    >
                      {busy ? (
                        <Spinner label={busy} />
                      ) : (
                        <>
                          {publishMode === "ACTIVE"
                            ? `Publish ${adsLabel(adCount)}`
                            : `Create ${adCount} paused ${adCount === 1 ? "ad" : "ads"}`}
                          <ArrowRight size={16} />
                        </>
                      )}
                    </button>
                  )}
                </div>
              </footer>
            </main>
            <aside className="ma-side">
              <div className="ma-panel ma-summary">
                <span className="ma-eyebrow">YOUR BATCH</span>
                <h3>{config.campaignName || "New campaign"}</h3>
                <dl>
                  <dt>Videos</dt>
                  <dd>{config.creatives.length}</dd>
                  <dt>Ad sets</dt>
                  <dd>{structure.length}</dd>
                  {structure.length === 1 && structure[0].config.adsetName && (
                    <>
                      <dt>Ad set name</dt>
                      <dd>{structure[0].config.adsetName}</dd>
                    </>
                  )}
                  <dt>Ads</dt>
                  <dd>{adCount}</dd>
                  <dt>Budget</dt>
                  <dd>
                    {totalBudget(config, currency, chosenCampaign, adsets)}
                  </dd>
                  <dt>Form</dt>
                  <dd>
                    {config.goal === "instant_leads"
                      ? forms.find((f) => f.id === config.formId)?.name ||
                        "Choose in Videos & copy"
                      : GOALS[config.goal]?.label}
                  </dd>
                  <dt>Audience</dt>
                  <dd>
                    {existing
                      ? "Existing ad set"
                      : [
                          ...new Set(
                            structure.flatMap((r) =>
                              r.config.locations.map((l) => l.name),
                            ),
                          ),
                        ].join(", ") || "Not selected"}
                  </dd>
                  <dt>Location expansion</dt>
                  <dd
                    className={
                      config.locationExpansion
                        ? "ma-warning-text"
                        : "ma-success-text"
                    }
                  >
                    {config.locationExpansion
                      ? "Allowed by you"
                      : existing
                        ? "Not allowed"
                        : "Off"}
                  </dd>
                </dl>
                <div className="ma-summary-foot">
                  <LockKeyhole size={15} />
                  <span>Nothing goes live until you choose to publish.</span>
                </div>
              </div>
              {step >= 1 && selected && (
                <AdPreview
                  ad={selected}
                  asset={selectedVideo}
                  pageName={chosenPage?.name || "Your Facebook Page"}
                />
              )}
              <div className="ma-help">
                <ShieldCheck size={18} />
                <p>
                  New ads are prepared paused. Your audience settings are
                  checked again before activation.
                </p>
              </div>
            </aside>
          </div>
        </>
      )}

      {view === "progress" && draft && (
        <section className="ma-panel ma-progress-panel">
          <div className="ma-progress-heading">
            <span
              className={`ma-progress-symbol ${draft.status === "needs_attention" ? "is-warning" : ""}`}
            >
              {["queued", "running"].includes(draft.status) ? (
                <Loader2 size={28} className="ma-spin" />
              ) : draft.status === "needs_attention" ? (
                <AlertGlyph />
              ) : (
                <CheckCircle2 size={28} />
              )}
            </span>
            <div>
              <span className="ma-eyebrow">
                {STATUS[draft.status]?.toUpperCase()}
              </span>
              <h2>{draft.name}</h2>
              <p>
                {draft.progress.message ||
                  "Your batch is safely queued. You can leave this page and return later."}
              </p>
            </div>
          </div>
          {draft.error && <Notice tone="error">{draft.error}</Notice>}
          <div className="ma-progress-stats">
            <div>
              <strong>
                {
                  new Set(
                    Object.values(draft.progress.items)
                      .map((i) => i.videoId)
                      .filter(Boolean),
                  ).size
                }
                <span> / {draft.config.creatives.length}</span>
              </strong>
              <small>Videos sent to Meta</small>
            </div>
            <div>
              <strong>
                {
                  Object.values(draft.progress.items).filter((i) => i.adId)
                    .length
                }
                <span> / {adCount}</span>
              </strong>
              <small>Ads created</small>
            </div>
            <div>
              <strong>
                {draft.requested_mode === "ACTIVE" ? "Publish" : "Paused"}
              </strong>
              <small>Your selected launch mode</small>
            </div>
          </div>
          <div className="ma-progress-ads">
            {groups(draft.config)
              .flatMap(({ config: r }, n) =>
                r.creatives.map((a) => ({
                  ...a,
                  key: itemKey(n, a.assetId),
                  name: r.adsetName + " · " + a.name,
                })),
              )
              .map((ad) => {
                const item = draft.progress.items[ad.key];
                return (
                  <div key={ad.key}>
                    <span className="ma-batch-icon">
                      <FileVideo size={20} />
                    </span>
                    <div>
                      <strong>{ad.name}</strong>
                      <small>
                        {item?.error ||
                          (!item?.videoId
                            ? "Waiting for upload"
                            : !item?.creativeId
                              ? "Meta processing video"
                              : !item?.adId
                                ? "Preparing ad"
                                : `Meta ad ID: ${item.adId}`)}
                      </small>
                    </div>
                    <span className="ma-badge">
                      {item?.effectiveStatus
                        ? STATUS[item.effectiveStatus] || item.effectiveStatus
                        : item?.adId
                          ? "Created"
                          : item?.videoId
                            ? "Processing"
                            : "Queued"}
                    </span>
                    {item?.adId && (
                      <a
                        className="ma-icon-btn"
                        href={`https://adsmanager.facebook.com/adsmanager/manage/ads?act=${draft.config.accountId.replace("act_", "")}&selected_ad_ids=${item.adId}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${ad.name} in Ads Manager`}
                      >
                        <ExternalLink size={16} />
                      </a>
                    )}
                  </div>
                );
              })}
          </div>
          <div className="ma-progress-actions">
            {draft.status === "needs_attention" &&
              !draft.progress.inflight &&
              !draft.progress.campaignId &&
              !draft.progress.adsetId &&
              !Object.keys(draft.progress.items).length && (
                <button
                  className="ma-btn"
                  disabled={!!busy}
                  onClick={() => void action("reopen")}
                >
                  <ArrowLeft size={16} />
                  Return to draft
                </button>
              )}
            {draft.status === "needs_attention" && (
              <button
                className="ma-btn ma-primary"
                disabled={!!busy}
                onClick={() => void action("retry")}
              >
                <RefreshCw size={16} />
                {draft.progress.ambiguous
                  ? "Check again with Meta"
                  : "Retry unfinished work"}
              </button>
            )}
            <button
              className="ma-btn"
              disabled={!!busy}
              onClick={() => void action("statuses")}
            >
              <RefreshCw size={16} />
              Refresh ad status
            </button>
            {draft.status !== "cancelled" && (
              <button
                className="ma-btn"
                disabled={!!busy}
                onClick={() => void action("pause")}
              >
                <Pause size={16} />
                Pause this batch
              </button>
            )}
            <a
              className="ma-btn"
              href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${draft.config.accountId.replace("act_", "")}`}
              target="_blank"
              rel="noreferrer"
            >
              Open Ads Manager
              <ExternalLink size={15} />
            </a>
          </div>
          <p className="ma-field-note">
            Batch ID: {draft.id}. Meta review and delivery status are shown
            separately from upload completion.
          </p>
        </section>
      )}
    </div>
  );
}
function AlertGlyph() {
  return <span aria-hidden="true">!</span>;
}
function AudienceSelect({
  title,
  value,
  choices,
  onChange,
}: {
  title: string;
  value: Named[];
  choices: Named[];
  onChange: (v: Named[]) => void;
}) {
  return (
    <div>
      <Field label={title}>
        <select
          value=""
          onChange={(e) => {
            const a = choices.find((x) => x.id === e.target.value);
            if (a && !value.some((v) => v.id === a.id)) onChange([...value, a]);
          }}
        >
          <option value="">Choose an audience (optional)</option>
          {choices.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="ma-chips">
        {value.map((a) => (
          <button
            key={a.id}
            onClick={() => onChange(value.filter((v) => v.id !== a.id))}
          >
            {a.name}
            <X size={13} />
          </button>
        ))}
      </div>
    </div>
  );
}
function InheritedAudience({ adset }: { adset?: AdSet }) {
  if (!adset) return <Spinner label="Loading inherited settings…" />;
  const t = adset.targeting;
  return (
    <dl className="ma-definition">
      <dt>Locations</dt>
      <dd>
        {[
          ...(t.geo_locations?.countries || []),
          ...(t.geo_locations?.custom_locations || []).map(
            (p: any) =>
              p.latitude +
              ", " +
              p.longitude +
              " · " +
              p.radius +
              " " +
              p.distance_unit,
          ),
          ...(t.geo_locations?.regions || []).map((r: any) => r.name || r.key),
          ...(t.geo_locations?.cities || []).map(
            (c: any) =>
              `${c.name || c.key} · ${c.radius || 0} ${c.distance_unit || "km"}`,
          ),
          ...(t.geo_locations?.zips || []).map((z: any) => z.name || z.key),
        ].join("; ") || "See Meta targeting"}
      </dd>
      <dt>Age</dt>
      <dd>
        {t.age_min || 18}–{t.age_max || 65}
        {!t.age_max || t.age_max === 65 ? "+" : ""}
      </dd>
      <dt>Gender</dt>
      <dd>
        {t.genders?.length === 1
          ? t.genders[0] === 1
            ? "Men"
            : "Women"
          : "Everyone"}
      </dd>
      <dt>Placements</dt>
      <dd>{t.publisher_platforms?.join(", ") || "Automatic"}</dd>
      <dt>Exclusions</dt>
      <dd>
        {Object.keys(t.excluded_geo_locations || {}).length
          ? "Geographic exclusions inherited"
          : "No geographic exclusions"}
        {t.excluded_custom_audiences?.length
          ? ` · ${t.excluded_custom_audiences.length} audience exclusions`
          : ""}
      </dd>
      <dt>Expansion in Meta</dt>
      <dd>
        {geoExpansion(t) === null
          ? "Not confirmed"
          : geoExpansion(t)
            ? "On"
            : "Off"}
      </dd>
    </dl>
  );
}
function AdPreview({
  ad,
  asset,
  pageName,
}: {
  ad: Creative;
  asset?: Asset;
  pageName: string;
}) {
  return (
    <div className="ma-panel ma-preview">
      <div className="ma-preview-label">
        AD PREVIEW <span>Feed</span>
      </div>
      <div className="ma-preview-page">
        <span>{pageName.slice(0, 1)}</span>
        <div>
          <strong>{pageName}</strong>
          <small>Sponsored · ◉</small>
        </div>
        <MoreHorizontal size={18} />
      </div>
      <p className="ma-preview-copy">
        {ad.text || "Your primary text will appear here."}
      </p>
      {asset?.previewUrl ? (
        <video
          key={asset.id}
          src={asset.previewUrl}
          poster={asset.thumbnailUrl}
          controls
          playsInline
          preload="metadata"
        />
      ) : (
        <div className="ma-preview-placeholder">
          <FileVideo size={34} />
          <span>Your video preview</span>
        </div>
      )}
      <div className="ma-preview-cta">
        <div>
          <small>
            {(() => {
              try {
                return new URL(ad.url).hostname;
              } catch {
                return "YOUR WEBSITE";
              }
            })()}
          </small>
          <strong>{ad.headline || "Your headline"}</strong>
        </div>
        <span>{ad.cta.replaceAll("_", " ").toLowerCase()}</span>
      </div>
      <p className="ma-preview-note">
        Illustrative feed preview. Meta adapts the layout for each placement.
      </p>
    </div>
  );
}
