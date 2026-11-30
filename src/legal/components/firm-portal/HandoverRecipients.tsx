// Ported from the Legal app (family-law-floater/src/components/firm-portal/HandoverRecipients.tsx). Re-run the port script to refresh.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  getHandoverCcFn,
  saveHandoverCcFn,
} from "@/legal/lib/firm-portal.functions";
import { Button } from "@/legal/components/ui/button";
import { HandoverCcFields } from "./HandoverCcFields";
import {
  HANDOVER_OWNER_EMAIL,
  parseHandoverCc,
} from "@/legal/lib/handover-recipients";

export function HandoverRecipients({
  firmId,
  mainEmail,
}: {
  firmId: string;
  mainEmail?: string | null;
}) {
  const load = useServerFn(getHandoverCcFn);
  const save = useServerFn(saveHandoverCcFn);
  const [cc, setCc] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError("");
    void load({ data: { firmId } })
      .then((addresses) => {
        if (cancelled) return;
        setCc(addresses);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load the saved CC list.");
      });
    return () => {
      cancelled = true;
    };
  }, [firmId, load, retry]);

  const submit = async () => {
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const addresses = await save({
        data: { firmId, cc: parseHandoverCc(cc).join("\n") },
      });
      setCc(addresses);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the CC list.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <section
      className="mb-8 space-y-3 rounded-lg border p-4"
      aria-labelledby="handover-emails-title"
    >
      <h3 id="handover-emails-title" className="text-sm font-semibold">
        Handover emails
      </h3>
      {mainEmail && (
        <p className="break-all text-sm">
          <span className="font-medium">To</span> · {mainEmail}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        These people receive a copy of every handover for this firm.
      </p>
      <HandoverCcFields
        emails={cc}
        disabled={!loaded || saving}
        onChange={(next) => {
          setCc(next);
          setSaved(false);
          setError("");
        }}
      />
      <p className="break-words text-xs text-muted-foreground">
        Always copied: {HANDOVER_OWNER_EMAIL}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-green-700">
          CC recipients saved.
        </p>
      )}
      {!loaded && error ? (
        <Button variant="outline" onClick={() => setRetry((v) => v + 1)}>
          Retry
        </Button>
      ) : (
        <Button onClick={() => void submit()} disabled={!loaded || saving}>
          {saving ? "Saving…" : "Save CC recipients"}
        </Button>
      )}
    </section>
  );
}
