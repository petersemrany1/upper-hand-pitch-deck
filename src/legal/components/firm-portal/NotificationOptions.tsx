// Stage beside MemberFirmWorkspace. The server validates the caller on every read and change.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { memberRollout } from "./availability";

type Props = { firmId: string; scope: "personal" | "offer" };
type Channels = { email: boolean; push: boolean };
type Change = Channels & { revision: string };
type Status = Change & { emailAvailable: boolean; pushAvailable: boolean };
type Endpoint = {
  rpc(name: "flp_notification_options", args: {
    p_firm: string; p_scope: Props["scope"]; p_change: Change | null;
  }): PromiseLike<{ data: unknown; error: unknown }>;
};

export function NotificationOptions(props: Props) {
  if (!memberRollout || import.meta.env.VITE_FIRM_CHANNELS !== "enabled") return null;
  return <NotificationForm key={props.scope + props.firmId} {...props} />;
}

function NotificationForm({ firmId, scope }: Props) {
  const offering = scope === "offer";
  const [saved, setSaved] = useState<Status>();
  const [choice, setChoice] = useState<Channels>({ email: false, push: false });
  const [feedback, setFeedback] = useState<"loading" | "saving" | "saved" | "failed" | "">("");
  const request = useRef(0);
  const pending = useRef(false);
  useEffect(() => () => { ++request.current; }, []);

  async function load(change: Change | null) {
    if (pending.current) return;
    pending.current = true;
    const current = ++request.current;
    setFeedback(change ? "saving" : "loading");
    try {
      const result = await (supabase as unknown as Endpoint).rpc("flp_notification_options", {
        p_firm: firmId, p_scope: scope, p_change: change,
      });
      if (request.current !== current) return;
      const data = result.data as Status | null;
      if (result.error || !data || typeof data.revision !== "string" || !/^[0-9a-f]{64}$/.test(data.revision)
        || [data.email, data.push, data.emailAvailable, data.pushAvailable].some(v => typeof v !== "boolean")
        || (change && (data.email !== change.email || data.push !== change.push))) throw Error();
      setSaved(data);
      setChoice({ email: data.email && data.emailAvailable, push: data.push && data.pushAvailable });
      setFeedback(change ? "saved" : "");
    } catch {
      if (request.current === current) { setSaved(undefined); setFeedback("failed"); }
    } finally { pending.current = false; }
  }

  const dirty = saved && (choice.email !== saved.email || choice.push !== saved.push);
  return <details className="rounded-lg border bg-background p-3 text-sm"
    onToggle={event => { if (event.currentTarget.open && !saved) void load(null); }}>
    <summary className="cursor-pointer font-medium text-primary">{offering ? "Notification options for this firm" : "My notifications"}</summary>
    {feedback === "loading" && <p role="status">Checking preferences…</p>}
    {feedback === "failed" && <p role="alert" className="mt-3">
      We couldn’t confirm your settings.{" "}
      <button type="button" className="underline" onClick={() => void load(null)}>Reload settings</button>
    </p>}
    {saved && <fieldset disabled={feedback === "saving"} className="mt-3 space-y-3">
      <legend className="text-muted-foreground">{offering
        ? "Choose what this firm can receive. Each person opts in separately. Turning an option off stops it for everyone at this firm."
        : "Choose how to receive alerts for your own login. You can turn either option off here at any time."}</legend>
      {(["email", "push"] as const).map(key => {
        const enabled = key === "email" ? saved.emailAvailable : saved.pushAvailable;
        return <label key={key} className="flex items-center gap-2">
          <input type="checkbox" disabled={!enabled} checked={choice[key]}
            onChange={event => { setChoice({ ...choice, [key]: event.target.checked }); setFeedback(""); }} />
          {key === "email" ? "Email attendance reminders" : "iPhone alerts for bookings, changes and attendance"}
          {!enabled && <span className="text-muted-foreground">Unavailable</span>}
        </label>;
      })}
      {!offering && choice.push && !saved.push && <p className="text-muted-foreground">
        After saving, close and reopen Family Law Portal on your iPhone, then allow notifications.
      </p>}
      <button type="button" className="rounded-md bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
        disabled={!dirty} onClick={() => void load({ revision: saved.revision, ...choice })}>
        {feedback === "saving" ? "Saving…" : offering ? "Save firm options" : "Save my preferences"}
      </button>
      {feedback === "saved" && <p role="status">Preferences saved.</p>}
    </fieldset>}
  </details>;
}
