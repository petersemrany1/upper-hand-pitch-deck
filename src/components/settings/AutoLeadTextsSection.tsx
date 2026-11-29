import { useEffect, useState } from "react";
import { toast } from "sonner";
import { MessageSquareText, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { APP_TIMEZONE } from "@/lib/timezone";
import { defaultSettingsFor, fillTemplate, zonedDayStart, type AutoTextBusiness, type AutoTextSettings } from "@/lib/lead-auto-texts";

// Settings → Messages → "Automatic lead texts" (Hair and Legal, one card each). Admin-only; RLS enforces it too.
// The worker re-reads these on every run, so changes apply within a minute.

type Editable = Omit<AutoTextSettings, "business" | "timezone">;
type Counts = { sent: number; replies: number; optOuts: number };

const WORDING: { key: "intro_body" | "nudge_body" | "no_rep_reply_body"; label: string; help: string }[] = [
  { key: "intro_body", label: "Text 1 — expect our call", help: "Sent within a minute of a new enquiry, from the number that will call them." },
  { key: "nudge_body", label: "Text 2 — consultant free now", help: "Sent once, after the missed calls below, only while a rep is free. Keep the “reply NO” line: the Spam Act needs an unsubscribe option." },
  { key: "no_rep_reply_body", label: "Answer when they ask for a call and nobody is free", help: "Every reply is read first. This goes out (once, after a minute or two) only when they ask for a call and no rep is free. “Thanks”, questions and “call me later” get no automatic answer: a person replies from the Inbox." },
];

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-50"
      style={{ background: checked ? "#f4522d" : "#e5e5e3" }}
    >
      <span
        className="inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform"
        style={{ transform: checked ? "translateX(22px)" : "translateX(2px)" }}
      />
    </button>
  );
}

function Row({ title, help, children }: { title: string; help: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 pt-5" style={{ borderTop: "0.5px solid #f0f0ee" }}>
      <div className="flex-1">
        <div className="text-sm font-semibold text-foreground">{title}</div>
        <p className="text-xs text-muted-foreground mt-1">{help}</p>
      </div>
      {children}
    </div>
  );
}

export function AutoLeadTextsSection({ business = "hair" }: { business?: AutoTextBusiness }) {
  const legal = business === "legal";
  const defaults = defaultSettingsFor(business);
  const [saved, setSaved] = useState<Editable | null>(null);
  const [draft, setDraft] = useState<Editable | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    (async () => {
      const { data, error } = await supabase.from("lead_auto_text_settings").select("*").eq("business", business).maybeSingle();
      if (!current) return;
      if (error || !data) { setLoadError(error?.message ?? "Settings not found"); return; }
      const { business: _b, timezone: _t, updated_at: _u, updated_by: _by, ...rest } = data;
      setSaved(rest); setDraft(rest);
      const since = zonedDayStart(new Date(), APP_TIMEZONE).toISOString();
      const [sent, replies, optOuts] = await Promise.all([
        supabase.from("lead_auto_texts").select("id", { count: "exact", head: true })
          .eq("business", business).eq("status", "sent").gte("sent_at", since),
        supabase.from("lead_auto_text_replies").select("provider_id", { count: "exact", head: true })
          .eq("business", business).eq("opted_out", false).gte("received_at", since),
        supabase.from("lead_auto_text_replies").select("provider_id", { count: "exact", head: true })
          .eq("business", business).eq("opted_out", true).gte("received_at", since),
      ]);
      if (current) setCounts({ sent: sent.count ?? 0, replies: replies.count ?? 0, optOuts: optOuts.count ?? 0 });
    })();
    return () => { current = false; };
  }, [business]);

  const save = async (patch: Partial<Editable>, message?: string) => {
    if (!draft) return;
    const next = { ...draft, ...patch };
    for (const w of WORDING) {
      if (!next[w.key].trim()) { toast.error(`“${w.label}” can’t be empty`); return; }
    }
    if (next.send_until_hour <= next.send_from_hour) { toast.error("The finish time must be after the start time"); return; }
    setSaving(true);
    const { error } = await supabase.from("lead_auto_text_settings").update(patch).eq("business", business);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    setSaved(next); setDraft(next);
    toast.success(message ?? "Saved");
  };

  const header = (
    <div className="flex items-center gap-3 mb-5">
      <MessageSquareText className="w-5 h-5 text-primary" />
      <div>
        <h2 className="text-lg font-bold text-foreground">Automatic lead texts</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          {legal ? "Legal clients" : "Hair leads"} get a text from the same number that will call them, so they know it’s us and pick up.
          Leads who text back go to the top of the Sales Call queue.
        </p>
      </div>
    </div>
  );

  if (loadError) {
    return (
      <section className="bg-card border border-border rounded-2xl p-6 md:p-8">
        {header}
        <p className="text-sm text-muted-foreground">Couldn’t load these settings ({loadError}). The database update may not be applied yet.</p>
      </section>
    );
  }
  if (!draft || !saved) {
    return (
      <section className="bg-card border border-border rounded-2xl p-6 md:p-8">
        {header}
        <div className="text-sm text-muted-foreground py-6 text-center"><Loader2 className="inline w-4 h-4 animate-spin" /> Loading…</div>
      </section>
    );
  }

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const hourLabel = (h: number) => new Date(2000, 0, 1, h).toLocaleTimeString("en-AU", { hour: "numeric" });

  return (
    <section className="bg-card border border-border rounded-2xl p-6 md:p-8">
      {header}

      {counts && (
        <div className="grid grid-cols-3 gap-3 mb-2">
          {[
            ["Sent today", counts.sent],
            ["Replies today", counts.replies],
            ["Said no today", counts.optOuts],
          ].map(([label, value]) => (
            <div key={label as string} className="rounded-xl border border-border px-4 py-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
              <div className="text-2xl font-bold text-foreground mt-1">{value}</div>
            </div>
          ))}
        </div>
      )}

      <Row title="Send automatic texts" help="Master switch. Off means nothing is sent or queued.">
        <Toggle checked={draft.enabled} disabled={saving}
          onChange={(v) => void save({ enabled: v }, v ? "Automatic texts are on" : "Automatic texts are off")} />
      </Row>
      <Row title="Text 1 — expect our call" help="Every new enquiry, once. Repeat enquiries within 30 days are skipped.">
        <Toggle checked={draft.intro_enabled} disabled={saving} onChange={(v) => void save({ intro_enabled: v })} />
      </Row>
      <Row title="Text 2 — consultant free now" help="Once per lead, after they’ve missed this many of our calls in a row.">
        <div className="flex items-center gap-3">
          <input
            type="number" min={1} max={20} value={draft.nudge_after_missed}
            onChange={(e) => setDraft({ ...draft, nudge_after_missed: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })}
            onBlur={() => { if (draft.nudge_after_missed !== saved.nudge_after_missed) void save({ nudge_after_missed: draft.nudge_after_missed }); }}
            className="w-16 px-2 py-1.5 rounded-md text-sm bg-background border border-border focus:outline-none focus:border-primary"
            aria-label="Missed calls before Text 2"
          />
          <Toggle checked={draft.nudge_enabled} disabled={saving} onChange={(v) => void save({ nudge_enabled: v })} />
        </div>
      </Row>
      <Row title="Only send between" help="Sydney time. Leads who enquire outside these hours get Text 1 when sending opens.">
        <div className="flex items-center gap-2 text-sm">
          <select value={draft.send_from_hour} disabled={saving}
            onChange={(e) => void save({ send_from_hour: Number(e.target.value) })}
            className="px-2 py-1.5 rounded-md bg-background border border-border">
            {hours.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
          </select>
          <span className="text-muted-foreground">and</span>
          <select value={draft.send_until_hour} disabled={saving}
            onChange={(e) => void save({ send_until_hour: Number(e.target.value) })}
            className="px-2 py-1.5 rounded-md bg-background border border-border">
            {hours.slice(1).concat(24).map((h) => <option key={h} value={h}>{h === 24 ? "Midnight" : hourLabel(h)}</option>)}
          </select>
        </div>
      </Row>
      {!legal && (
        <Row title="Attach contact card" help="Adds a “Hair Transplant Group” contact card to Text 1 as a picture message. Off until we’ve confirmed Australian phones show it properly.">
          <Toggle checked={draft.vcard_enabled} disabled={saving} onChange={(v) => void save({ vcard_enabled: v })} />
        </Row>
      )}

      <div className="pt-5 space-y-5" style={{ borderTop: "0.5px solid #f0f0ee" }}>
        {legal && (
          <p className="text-xs text-muted-foreground">
            Keep Legal texts discreet: don’t mention family law, separation or divorce. Someone else may see their phone.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Wording: type <code className="px-1 rounded bg-muted">{"{first_name}"}</code> where their first name goes. If we don’t have one it reads “there”.
        </p>
        {WORDING.map((w) => {
          const changed = draft[w.key] !== saved[w.key];
          return (
            <div key={w.key}>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{w.label}</label>
                <div className="flex items-center gap-3">
                  {draft[w.key] !== defaults[w.key] && (
                    <button type="button" className="text-[11px] text-muted-foreground underline"
                      onClick={() => setDraft({ ...draft, [w.key]: defaults[w.key] })}>Use default</button>
                  )}
                  {changed && (
                    <button type="button" disabled={saving}
                      className="text-[11px] font-semibold text-primary disabled:opacity-50"
                      onClick={() => void save({ [w.key]: draft[w.key] } as Partial<Editable>)}>Save</button>
                  )}
                </div>
              </div>
              <textarea
                rows={3}
                maxLength={480}
                value={draft[w.key]}
                onChange={(e) => setDraft({ ...draft, [w.key]: e.target.value })}
                className="w-full px-3 py-2 rounded-md text-sm bg-background border border-border focus:outline-none focus:border-primary transition-colors"
              />
              <p className="text-xs text-muted-foreground mt-1">{w.help}</p>
              <p className="text-xs text-muted-foreground mt-1">Preview: “{fillTemplate(draft[w.key], "Sam")}”</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
