import { useEffect, useMemo, useState } from "react";
import { ChartNoAxesCombined, UploadCloud } from "lucide-react";
import { MetaAdsWizard } from "./MetaAdsWizard";
import { Intelligence } from "./Intelligence";
import { metaAdsApi, type MetaAdsApi } from "@/lib/meta-ads/api";
import { rememberView, rememberedView, type Business } from "@/lib/business";
import type { creativeData } from "@/lib/ad-doctor/doctor.functions";
import "./studio.css";

export function Workspace({
  owner,
  demo,
}: {
  owner: string;
  demo?: {
    api: (b: Business) => MetaAdsApi;
    sample: (b: Business) => Awaited<ReturnType<typeof creativeData>>;
  };
}) {
  const [brand, set] = useState<Business>("hair"),
    [intel, toggle] = useState(false),
    [editing, lock] = useState(false),
    [ready, init] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    set(
      params.get("biz") === "legal"
        ? "legal"
        : params.get("biz") === "hair"
          ? "hair"
          : !demo && rememberedView(false) === "legal"
            ? "legal"
            : "hair",
    );
    toggle(params.get("section") === "intelligence");
    init(true);
  }, [demo]);
  function change(b: Business, i: boolean) {
    if (editing) return;
    const u = new URL(location.href);
    u.searchParams.set("biz", b);
    u.searchParams.set("section", i ? "intelligence" : "upload");
    window.history.replaceState(window.history.state, "", u);
    set(b);
    toggle(i);
    if (!demo) rememberView(b);
  }
  const apis = useMemo(
    () => (demo ? { legal: demo.api("legal"), hair: demo.api("hair") } : null),
    [demo],
  );
  const api: MetaAdsApi = useMemo(
    () =>
      apis?.[brand] || {
        request: (action, data) =>
          metaAdsApi.request(action, { ...data, business: brand }),
      },
    [brand, apis],
  );
  const sample = useMemo(() => demo?.sample(brand), [brand, demo]);
  if (!ready) return null;
  return (
    <div className="mb-studio" data-business={brand}>
      <div className="mb-header">
        <h1>Meta Ads</h1>
        <div className="mb-pick">
          {(["hair", "legal"] as const).map((b) => (
            <button
              key={b}
              disabled={editing}
              aria-pressed={brand === b}
              onClick={() => change(b, intel)}
            >
              {b === "legal" ? "Legal" : "Hair Transplant"}
            </button>
          ))}
        </div>
      </div>
      <nav className="mb-tabs" aria-label="Meta Ads sections">
        <button
          aria-pressed={!intel}
          onClick={() => change(brand, false)}
          disabled={editing}
        >
          <UploadCloud size={17} />
          Upload ads
        </button>
        <button
          aria-pressed={intel}
          onClick={() => change(brand, true)}
          disabled={editing}
        >
          <ChartNoAxesCombined size={17} />
          Ad Intelligence
        </button>
        {editing && <small>Use All batches to save and switch.</small>}
      </nav>
      {intel ? (
        <Intelligence key={brand} business={brand} sample={sample} />
      ) : (
        <MetaAdsWizard
          key={brand}
          ownerKey={owner + ":" + brand}
          onEditing={lock}
          api={api}
          demo={!!demo}
        />
      )}
    </div>
  );
}
