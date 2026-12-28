import { useEffect, useState } from "react";
import { useTwilioDevice } from "@/hooks/useTwilioDevice";
import { findLeadByPhone } from "@/utils/sales-call.functions";
import { sendSms } from "@/utils/sms.functions";
import { supabase } from "@/integrations/supabase/client";
import { Check, Phone } from "lucide-react";
import { INCOMING_BANNER_HEIGHT } from "@/components/incoming-call-status";
import { startRingtone, stopRingtone } from "@/utils/ringtone";

// Slim incoming-call banner that slides in from the top of the screen.
// Sits ABOVE app content (the dashboard layout reserves 64px when this
// is visible, so it pushes content down rather than overlaying it).
//
// Replaces the old full-screen modal — the old name is kept so existing
// imports keep working.

type MatchedLead = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  status: string | null;
  call_notes: string | null;
};

function statusLabel(s: string | null): string {
  if (!s) return "New";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function statusColor(s: string | null): { bg: string; fg: string } {
  switch (s) {
    case "callback_scheduled":
      return { bg: "#fef3c7", fg: "#92400e" };
    case "booked_deposit_paid":
    case "booked_no_deposit":
      return { bg: "#d1fae5", fg: "#065f46" };
    case "not_interested":
    case "dropped":
      return { bg: "#fee2e2", fg: "#991b1b" };
    case "no_answer":
      return { bg: "#e0e7ff", fg: "#3730a3" };
    default:
      return { bg: "#f3f4f6", fg: "#374151" };
  }
}

/** `sales` off: the attendance person's calls must never put a client back in the sales queue. */
export function IncomingCallDialog({ sales = true }: { sales?: boolean }) {
  const { status: deviceStatus, incomingFrom, answer, reject } = useTwilioDevice();
  const isActive = deviceStatus === "ringing-incoming";
  const callerNumber = incomingFrom;

  const [matched, setMatched] = useState<MatchedLead | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [smsSent, setSmsSent] = useState(false);
  const [smsBusy, setSmsBusy] = useState(false);

  // Reset transient UI whenever a new call starts/ends
  useEffect(() => {
    if (!isActive) {
      setMatched(null);
      setSummary(null);
      setSmsSent(false);
      setSmsBusy(false);
    }
  }, [isActive]);

  // Audible ringtone while the call is ringing. Suppressed on /training.
  useEffect(() => {
    const inTraining = typeof window !== "undefined" && window.location.pathname.startsWith("/training");
    if (isActive && !inTraining) {
      startRingtone();
      return () => stopRingtone();
    }
    stopRingtone();
  }, [isActive]);

  // Match incoming caller to a lead via phone tail
  useEffect(() => {
    if (!isActive || !callerNumber) return;
    void findLeadByPhone({ data: { phone: callerNumber } })
      .then((r) => {
        if (r.success && r.lead) {
          setMatched({
            id: r.lead.id,
            first_name: r.lead.first_name,
            last_name: r.lead.last_name,
            phone: r.lead.phone,
            status: r.lead.status,
            call_notes: r.lead.call_notes,
          });
        }
      })
      .catch(() => { /* noop */ });
  }, [isActive, callerNumber]);

  // Fetch / generate the AI one-liner once we have a matched lead
  useEffect(() => {
    if (!matched) return;
    let cancelled = false;
    void (async () => {
      try {
        // Try cached summary on most recent call_records first
        const { data: latest } = await supabase
          .from("call_records")
          .select("call_analysis")
          .eq("lead_id", matched.id)
          .order("called_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const cached = (latest?.call_analysis as { summary?: string } | null)?.summary;
        if (cached && !cancelled) setSummary(cached);

        // Fire generation in background to refresh
        const { data, error } = await supabase.functions.invoke("generate-lead-summary", {
          body: { leadId: matched.id },
        });
        if (!cancelled && !error && (data as { summary?: string })?.summary) {
          setSummary((data as { summary: string }).summary);
        }
      } catch { /* noop */ }
    })();
    return () => { cancelled = true; };
  }, [matched]);

  // Banner stays visible for the entire ringing lifecycle. It is
  // cleared automatically when the device transitions out of the ringing
  // state (answered, rejected, or remote hangup) — never by a stray click
  // or a local timer.

  if (!isActive) return null;
  // Suppress the incoming-call banner across the training portal so reps
  // aren't interrupted while studying.
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/training")) return null;

  const fullName = matched
    ? [matched.first_name, matched.last_name].filter(Boolean).join(" ") || "Unnamed lead"
    : null;
  const leadStatus = matched?.status ?? null;
  const statusCol = statusColor(leadStatus);

  const handleSendSms = async () => {
    if (!callerNumber || smsBusy || smsSent) return;
    setSmsBusy(true);
    try {
      const r = await sendSms({
        data: {
          to: callerNumber,
          body:
            "Hi, I'm just on the phone at the moment — I'll call you back shortly.",
        },
      });
      if (r.success) {
        setSmsSent(true);
        // Auto-schedule callback for 15 min from now and reject the call so
        // it falls to voicemail. The lead will pop back into the
        // "Callbacks today" queue.
        //
        // EXCEPTION: if the lead is already booked in (deposit paid or
        // booked without deposit), do NOT change their status or add them
        // back into the callback queue — they're past the dialler stage
        // and Peter only needs the SMS sent to them.
        if (sales && matched?.id) {
          const raw = (matched.status ?? "").toLowerCase();
          const isBooked = raw.includes("booked") || raw.includes("deposit_paid");
          if (!isBooked) {
            const callbackAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
            try {
              await supabase
                .from("meta_leads")
                .update({
                  status: "callback_scheduled",
                  callback_scheduled_at: callbackAt,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", matched.id);
            } catch { /* noop */ }
          }
        }
        try { reject(); } catch { /* noop */ }
      }
    } catch { /* noop */ }
    setSmsBusy(false);
  };

  const handleAnswer = () => {
    try { answer(); } catch { /* noop */ }
  };

  const handleVoicemail = () => {
    // Reject in the SDK — voice-inbound TwiML routes to voicemail on no-answer.
    // The banner will disappear automatically when the device leaves the
    // ringing state.
    try { reject(); } catch { /* noop */ }
  };

  return (
    <>
      <style>{`
        @keyframes incoming-banner-slide {
          from { transform: translateY(-100%); }
          to { transform: translateY(0); }
        }
        @keyframes incoming-banner-pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.55; transform: scale(1.25); }
        }
      `}</style>
      <div
        role="alert"
        aria-label="Incoming call"
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          height: INCOMING_BANNER_HEIGHT,
          background: "#ffffff",
          borderBottom: "1px solid #e8e8e6",
          boxShadow: "0 2px 12px rgba(0,0,0,0.08)",
          zIndex: 200,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 20px",
          gap: 16,
          animation: "incoming-banner-slide 200ms ease-out",
        }}
      >
        {/* Left side — caller info */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1 }}>
          <span
            aria-hidden
            style={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              background: "#ff6b5c",
              flexShrink: 0,
              animation: "incoming-banner-pulse 1.4s ease-in-out infinite",
            }}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                style={{
                  fontSize: 11,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: "#999",
                  fontWeight: 600,
                }}
              >
                Incoming call
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "2px 8px",
                  borderRadius: 999,
                  background: "#fff1ee",
                  color: "#c2410c",
                  boxShadow: "inset 0 0 0 1px #fbd5c9",
                  whiteSpace: "nowrap",
                }}
              >
                Hair Transplants
              </span>
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: "#111",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: 240,
                }}
              >
                {fullName || callerNumber || "Unknown caller"}
              </span>
              {matched && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: statusCol.bg,
                    color: statusCol.fg,
                    whiteSpace: "nowrap",
                  }}
                >
                  {statusLabel(leadStatus)}
                </span>
              )}
              {fullName && callerNumber && (
                <span style={{ fontSize: 11, color: "#aaa" }}>{callerNumber}</span>
              )}
            </div>
            {summary && (
              <div
                style={{
                  fontSize: 12,
                  fontStyle: "italic",
                  color: "#888",
                  marginTop: 2,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
                title={summary}
              >
                {summary}
              </div>
            )}
          </div>
        </div>

        {/* Right side — actions */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            onClick={handleAnswer}
            style={{
              fontSize: 13,
              fontWeight: 700,
              padding: "8px 12px",
              borderRadius: 8,
              background: "#16a34a",
              color: "#fff",
              border: "1px solid #15803d",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
              whiteSpace: "nowrap",
            }}
          >
            <Phone size={13} /> Answer
          </button>

          <button
            type="button"
            onClick={() => void handleSendSms()}
            disabled={smsBusy || smsSent}
            style={{
              fontSize: 13,
              fontWeight: 500,
              padding: "8px 12px",
              borderRadius: 8,
              background: "#fff",
              color: smsSent ? "#15803d" : "#111",
              border: "1px solid #e0e0de",
              cursor: smsBusy || smsSent ? "default" : "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
              whiteSpace: "nowrap",
            }}
          >
            {smsSent ? (
              <>
                <Check size={14} strokeWidth={2.5} /> Sent
              </>
            ) : (
              <>📱 {smsBusy ? "Sending…" : "Send Busy Text"}</>
            )}
          </button>

          <button
            type="button"
            onClick={handleVoicemail}
            style={{
              fontSize: 13,
              fontWeight: 500,
              padding: "8px 12px",
              borderRadius: 8,
              background: "#fff",
              color: "#111",
              border: "1px solid #e0e0de",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
              whiteSpace: "nowrap",
            }}
          >
            <Phone size={13} /> Send to Voicemail
          </button>
        </div>
      </div>
    </>
  );
}

