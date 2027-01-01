import { createServerFn } from "@tanstack/react-start";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { TrainingResource } from "@/components/TrainingResource";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ModuleGate, CompleteModuleBar } from "@/components/ModuleProgress";

export const Route = createFileRoute("/_dashboard/training/sales-call-example")({
  component: SalesCallExample,
});

const FONT = `"DM Sans", system-ui, -apple-system, sans-serif`;

type Recording = { name: string; url: string; requiresToken?: boolean };

const callExamples = createServerFn({ method: "POST" })
  .middleware([attachSupabaseAuth, requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { grantMedia } = await import("@/lib/training-gate.server");
    const [rajAsset, nathanAsset, angusAsset] =
      (await grantMedia(context.supabase, "sales-call-example")).map(url => ({ url }));
const DARMA_TWILIO_URL =
  "https://api.twilio.com/2010-04-01/Accounts/AC4e4b3797155ad508c8dffa4b13a1fd6e/Recordings/RE1f300baefb5966cdff137f8e01fceeb1.mp3";

// Clint's live call from 29 Jun 2026 (26min) — proxied via twilio-recording.
const CLINT_TWILIO_URL =
  "https://api.twilio.com/2010-04-01/Accounts/AC4e4b3797155ad508c8dffa4b13a1fd6e/Recordings/RE5b15c6a9b8b723678a334c6dcecc0ad9.mp3";

const recordings: Recording[] = [
  { name: "Khin Win", url: "https://api.twilio.com/2010-04-01/Accounts/AC4e4b3797155ad508c8dffa4b13a1fd6e/Recordings/RE709c231143cc1b790497d0e16bc8c025.mp3", requiresToken: true },
  { name: "Nick Tioulis", url: "https://api.twilio.com/2010-04-01/Accounts/AC4e4b3797155ad508c8dffa4b13a1fd6e/Recordings/REb554753b30e4573b1623d634a48928bb.mp3", requiresToken: true },
  { name: "David Crofts", url: "https://api.twilio.com/2010-04-01/Accounts/AC4e4b3797155ad508c8dffa4b13a1fd6e/Recordings/RE0ad8da8372f2f53d0e4675a8d5a2f2e9.mp3", requiresToken: true },
  { name: "Raj", url: rajAsset.url },
  { name: "Nathan", url: nathanAsset.url },
  { name: "Angus", url: angusAsset.url },
  { name: "Darmalingum", url: DARMA_TWILIO_URL, requiresToken: true },
  { name: "Clint", url: CLINT_TWILIO_URL, requiresToken: true },
  { name: "Charan Tej", url: "https://api.twilio.com/2010-04-01/Accounts/AC4e4b3797155ad508c8dffa4b13a1fd6e/Recordings/REac28a0ea7be14bb2c45ae62995ba5de4.mp3", requiresToken: true },
];

    return recordings;
  });

function SalesCallExample() {
  return (
    <ModuleGate slug="sales-call-example">
      <TrainingResource load={callExamples} renew>{list => <Inner recordings={list} />}</TrainingResource>
    </ModuleGate>
  );
}

function Inner({ recordings }: { recordings: Recording[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [endedAny, setEndedAny] = useState(false);
  const [source, setSource] = useState<{ index: number; url?: string } | null>(null);
  const chosen = selected === null ? null : recordings[selected];
  const remote = chosen?.requiresToken;
  const url = chosen?.url;
  useEffect(() => {
    if (selected === null || !url || !remote) return;
    const controller = new AbortController();
    let blob: string | undefined;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error();
      const base = import.meta.env.VITE_SUPABASE_URL;
      const response = await fetch(base + "/functions/v1/twilio-recording?url=" + encodeURIComponent(url), {
        headers: { Authorization: "Bearer " + token },
        signal: controller.signal, cache: "no-store", redirect: "error",
      });
      if (!response.ok || !response.headers.get("Content-Type")?.startsWith("audio/")) throw new Error();
      const audio = await response.blob();
      if (controller.signal.aborted) return;
      blob = URL.createObjectURL(audio);
      setSource({ index: selected, url: blob });
    })().catch(() => {
      if (!controller.signal.aborted) setSource({ index: selected });
    });
    return () => { controller.abort(); if (blob) URL.revokeObjectURL(blob); };
  }, [selected, remote, url]);

  const handleTimeUpdate = (e: React.SyntheticEvent<HTMLAudioElement>) => {
    const a = e.currentTarget;
    if (a.duration > 0 && a.currentTime / a.duration >= 0.95) setEndedAny(true);
  };

  return (
    <div style={{ fontFamily: FONT, background: "#f7f7f5", minHeight: "100%" }}>
      <div style={{ padding: "32px 28px", maxWidth: 880, margin: "0 auto" }}>
        <Link to="/training" style={{ textDecoration: "none" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "#6b6b6b", marginBottom: 10, cursor: "pointer", transition: "color 0.15s ease" }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "#f4522d"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "#6b6b6b"; }}
          >
            <span style={{ fontSize: 16 }}>‹</span>
            <span>Back to Training</span>
          </div>
        </Link>
        <h1 style={{ fontSize: 28, fontWeight: 700, color: "#111", marginBottom: 6, letterSpacing: "-0.01em" }}>
          Sales Call Example
        </h1>
        <p style={{ color: "#6b6b6b", fontSize: 14, marginBottom: 24 }}>
          Click a name to play the recording and study the structure step by step.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {recordings.map((r, i) => {
            const isOpen = selected === i;
            return (
              <div
                key={r.name}
                style={{
                  border: `1px solid ${isOpen ? "#111" : "#ebebeb"}`,
                  borderRadius: 10,
                  background: "#ffffff",
                  overflow: "hidden",
                  transition: "border-color 0.15s ease",
                }}
              >
                <button
                  onClick={() => { setSource(null); setSelected(isOpen ? null : i); }}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    gap: 16,
                    padding: "18px 20px",
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                    textAlign: "left",
                    fontFamily: FONT,
                  }}
                >
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 8,
                      background: isOpen ? "#111" : "#f3f3f3",
                      color: isOpen ? "#fff" : "#9a9a9a",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 600,
                      fontSize: 14,
                      flexShrink: 0,
                    }}
                  >
                    {i + 1}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 600, color: "#111", marginBottom: 4 }}>{r.name}</div>
                    <p style={{ fontSize: 13, color: "#6b6b6b", margin: 0 }}>Call recording</p>
                  </div>
                  <span style={{ color: "#c4c4c4", fontSize: 18, flexShrink: 0 }}>{isOpen ? "⌄" : "›"}</span>
                </button>
                {isOpen && (
                  <div style={{ padding: "0 20px 20px 20px" }}>
                    {r.requiresToken && source?.index !== i ? (
                      <div style={{ fontSize: 13, color: "#6b6b6b" }}>Loading…</div>
                    ) : r.requiresToken && !source?.url ? (
                      <p role="alert">Couldn’t load audio. Reopen this example to try again.</p>
                    ) : (
                      <audio
                        controls
                        autoPlay
                        src={r.requiresToken ? source?.url : r.url}
                        onEnded={() => setEndedAny(true)}
                        onTimeUpdate={handleTimeUpdate}
                        style={{ width: "100%" }}
                      >
                        Your browser does not support audio playback.
                      </audio>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <CompleteModuleBar
          slug="sales-call-example"
          canComplete={endedAny}
          notReadyHint="Listen to at least one recording all the way through to enable this."
        />
      </div>
    </div>
  );
}
