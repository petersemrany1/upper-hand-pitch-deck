import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef } from "react";
import { LessonVideo } from "@/components/TrainingResource";
import { ModuleGate, CompleteModuleBar, useVideoEnded } from "@/components/ModuleProgress";

export const Route = createFileRoute("/_dashboard/training/platform")({
  component: PlatformTraining,
});

const ACCENT = "#f4522d";

function PlatformTraining() {
  return (
    <ModuleGate slug="platform">
      <LessonVideo slug="platform">{src => <Inner src={src} />}</LessonVideo>
    </ModuleGate>
  );
}

function Inner({ src }: { src: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ended = useVideoEnded(videoRef);
  return (
    <div style={{ fontFamily: `"DM Sans", system-ui, sans-serif`, background: "#f7f7f5", minHeight: "100%" }}>
      <div style={{ padding: "32px 28px", maxWidth: 880, margin: "0 auto" }}>
        <Link
          to="/training"
          style={{
            display: "inline-flex", alignItems: "center", gap: 4,
            fontSize: 13, color: "#6b6b6b", textDecoration: "none",
            marginBottom: 16, cursor: "pointer", transition: "color 0.15s ease",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = ACCENT)}
          onMouseLeave={(e) => (e.currentTarget.style.color = "#6b6b6b")}
        >
          ‹ Back to Training
        </Link>
        <h1 style={{ fontSize: 28, fontWeight: 700, color: "#111", marginBottom: 6, letterSpacing: "-0.01em" }}>
          Platform Training
        </h1>
        <p style={{ color: "#6b6b6b", fontSize: 14, marginBottom: 24 }}>
          Tour of the portal: leads, dialler, callbacks, SMS, bookings and reporting.
        </p>
        <div style={{ background: "#000", border: "1px solid #ebebeb", borderRadius: 12, overflow: "hidden" }}>
          <video
          onError={event => { event.currentTarget.nextElementSibling?.removeAttribute("hidden"); }}
            ref={videoRef}
            src={src}
            controls
            playsInline
            style={{ width: "100%", display: "block" }}
          />
        <p role="alert" className="p-3 text-white" hidden>Video unavailable. Reopen the lesson to try again.</p>
        </div>
        <CompleteModuleBar
          slug="platform"
          canComplete={ended}
          notReadyHint="Watch the video to the end to enable this."
        />
      </div>
    </div>
  );
}
