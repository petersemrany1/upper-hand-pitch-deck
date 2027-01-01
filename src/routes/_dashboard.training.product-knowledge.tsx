import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef } from "react";
import { LessonVideo } from "@/components/TrainingResource";
import { ModuleGate, CompleteModuleBar, useVideoEnded } from "@/components/ModuleProgress";

export const Route = createFileRoute("/_dashboard/training/product-knowledge")({
  component: ProductKnowledge,
});

function ProductKnowledge() {
  return (
    <ModuleGate slug="product-knowledge">
      <LessonVideo slug="product-knowledge">{src => <Inner src={src} />}</LessonVideo>
    </ModuleGate>
  );
}

function Inner({ src }: { src: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ended = useVideoEnded(videoRef);
  return (
    <div style={{ padding: 32, maxWidth: 960, fontFamily: "'DM Sans', sans-serif" }}>
      <Link to="/training" style={{ textDecoration: "none" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "#6b6b6b", marginBottom: 10, cursor: "pointer", transition: "color 0.15s ease" }}
          onMouseEnter={(e) => { e.currentTarget.style.color = "#f4522d"; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = "#6b6b6b"; }}
        >
          <span style={{ fontSize: 16 }}>‹</span>
          <span>Back to Training</span>
        </div>
      </Link>
      <h1 style={{ fontSize: 28, fontWeight: 600, color: "#111", marginBottom: 8 }}>Product Knowledge</h1>
      <p style={{ color: "#6b6b6b", fontSize: 14, marginBottom: 24 }}>
        Module 1 — Learn everything about the product, services, pricing, and clinic partnerships.
      </p>
      <div style={{ borderRadius: 12, overflow: "hidden", background: "#000", boxShadow: "0 4px 14px rgba(0,0,0,0.08)", aspectRatio: "16 / 9" }}>
        <video
          onError={event => { event.currentTarget.nextElementSibling?.removeAttribute("hidden"); }}
          ref={videoRef}
          src={src}
          controls
          preload="metadata"
          playsInline
          style={{ width: "100%", height: "100%", display: "block", objectFit: "contain" }}
        />
        <p role="alert" className="p-3 text-white" hidden>Video unavailable. Reopen the lesson to try again.</p>
      </div>
      <CompleteModuleBar
        slug="product-knowledge"
        canComplete={ended}
        notReadyHint="Watch the video to the end to enable this."
      />
    </div>
  );
}
