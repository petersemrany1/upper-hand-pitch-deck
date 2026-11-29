import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";

type ReplacementStatus = {
  release_enabled: boolean;
  retention_days: number;
  enabled: boolean;
  target_active: number;
  active_numbers: number;
  max_additional_numbers: number;
  used_numbers: number;
  max_monthly_cents: number;
  committed_cents: number;
  currency: string;
  checked_at: string | null;
  last_result: string | null;
  last_error: string | null;
};

// Keep the committed RPC contract typed while the managed migration is pending.
type ReplacementDatabase = Database & {
  public: {
    Functions: {
      voice_pool_status: {
        Args: Record<string, never>;
        Returns: ReplacementStatus;
      };
    };
  };
};
const replacementClient =
  supabase as unknown as SupabaseClient<ReplacementDatabase>;

export function NumberHealth({
  numbers,
}: {
  numbers: { number: string; status: string }[];
}) {
  const [health, setHealth] = useState<
    (Database["public"]["Tables"]["voice_number_health"]["Row"] & {
      connected_10s_7d?: number;
    })[]
  >([]);
  const [healthError, setHealthError] = useState(false);
  const [replacement, setReplacement] = useState<ReplacementStatus | null>(
    null,
  );
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const [result, lifecycle] = await Promise.all([
          supabase.from("voice_number_health").select("*").order("number"),
          replacementClient.rpc("voice_pool_status"),
        ]);
        if (active) {
          setHealth(result.data || []);
          setHealthError(Boolean(result.error));
          setReplacement(
            lifecycle.error
              ? null
              : (lifecycle.data as unknown as ReplacementStatus),
          );
        }
      } catch {
        if (active) setHealthError(true);
      }
    };
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const fmtDate = (s: string | null) =>
    s ? new Date(s).toLocaleString() : "Never";
  return (
    <div className="mb-5 rounded-lg border border-border p-4 text-xs">
      <h3 className="font-semibold text-sm mb-2">Automatic number rotation</h3>
      <p className="text-muted-foreground mb-3">
        Checks run hourly, even with the portal closed. Each number allows up to
        80 outbound attempts per rolling 24 hours, then traffic moves to another
        eligible number. Clear, recent caller-ID spam reports trigger automatic
        outbound retirement. Numbers below 25% pickup over the past 7 days, with
        at least 30 calls, retire one at a time when the approved allowance can
        fund a replacement.
      </p>
      <div className="mb-3 rounded-md bg-muted/40 p-3">
        <h4 className="font-semibold">Automatic replacements</h4>
        {replacement ? (
          <>
            <p>
              {replacement.enabled
                ? `Enabled · maintains ${replacement.target_active} active numbers`
                : "Disabled"}{" "}
              · {replacement.active_numbers} active now
            </p>
            <p>
              {replacement.used_numbers} of {replacement.max_additional_numbers}{" "}
              approved replacements committed · US$
              {(replacement.committed_cents / 100).toFixed(2)} of US$
              {(replacement.max_monthly_cents / 100).toFixed(2)}/month rental
              allowance
            </p>
            {replacement.used_numbers >= replacement.max_additional_numbers && (
              <p className="text-amber-700">
                Approved replacement allowance used. Further performance
                retirements pause; scheduled 60-day releases continue.
              </p>
            )}
            {replacement.checked_at && (
              <p className="text-muted-foreground">
                Checked {fmtDate(replacement.checked_at)}
              </p>
            )}
            {replacement.last_error && (
              <p className="text-amber-700">
                Replacement needs attention: {replacement.last_error}
              </p>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">
            Replacement status is currently unavailable.
          </p>
        )}
      </div>
      <div className="mb-3 rounded-md bg-muted/40 p-3">
        <h4 className="font-semibold">60-day retirement rule</h4>
        <p>
          {replacement?.release_enabled ? "Enabled" : "Awaiting activation"} ·
          retired numbers keep callbacks for 60 days, then the hourly check
          releases them from Twilio.
        </p>
        <p className="text-muted-foreground">
          Rental continues during those 60 days. After release, calls and texts
          to that number stop. Saved history remains.
        </p>
      </div>
      {healthError || health.length === 0 ? (
        <p className="text-amber-700">
          Health checks are unavailable or have not run yet.
        </p>
      ) : (
        <div className="space-y-2">
          {health
            .filter((h) =>
              numbers.some(
                (n) => n.number === h.number && n.status === "active",
              ),
            )
            .map((h) => (
              <div
                key={h.number}
                className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-2"
              >
                <span className="font-mono font-semibold">{h.number}</span>
                <span>
                  {h.attempts_7d} attempts ·{" "}
                  {h.attempts_7d
                    ? Math.round(
                        ((h.connected_10s_7d ?? 0) / h.attempts_7d) * 100,
                      )
                    : 0}
                  % pickup (10s+) · past 7 days
                </span>
                <span
                  className={
                    h.alert ? "text-amber-700" : "text-muted-foreground"
                  }
                >
                  {h.alert || "No new performance alert"}
                </span>
                {h.transcript_signals > 0 && (
                  <span className="text-amber-700">
                    {h.transcript_signals} transcript signal(s) to review
                  </span>
                )}
                <span
                  className={
                    Date.now() - new Date(h.checked_at).getTime() > 2 * 3600_000
                      ? "text-red-700"
                      : "text-muted-foreground"
                  }
                >
                  Checked {fmtDate(h.checked_at)}
                  {Date.now() - new Date(h.checked_at).getTime() > 2 * 3600_000
                    ? " — overdue"
                    : ""}
                </span>
              </div>
            ))}
        </div>
      )}
      <p className="text-muted-foreground mt-3">
        Pickup counts calls lasting at least 10 seconds and can include
        voicemail. Transcript signals may refer to calls or texts; neither
        measure proves a carrier spam label. Retired numbers remain billed
        during their 60-day callback period. Replacement purchases stop at the
        approved allowance, which does not reset monthly. Release runs
        automatically after the 60-day period. Alerts appear in the error log.
      </p>
    </div>
  );
}
