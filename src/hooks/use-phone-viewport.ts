import { useEffect, type RefObject } from "react";

// The on-screen keyboard can resize only the visual viewport. Keep the last
// normal-scale measurements while the user is pinching or panning a zoomed page.
export function usePhoneViewport(ref: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return;
    const viewport = window.visualViewport;
    const fit = () => {
      if (viewport && Math.abs(viewport.scale - 1) >= 0.01) return;
      const height = Math.round(viewport?.height ?? window.innerHeight);
      element.style.setProperty("--phone-view-height", height + "px");
      element.style.setProperty("--phone-view-top", (viewport?.offsetTop ?? 0) + "px");
      element.toggleAttribute("data-short-view", height <= 590);
    };
    fit();
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    window.addEventListener("resize", fit);
    return () => {
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
      element.style.removeProperty("--phone-view-height");
      element.style.removeProperty("--phone-view-top");
      element.removeAttribute("data-short-view");
    };
  }, [ref, enabled]);
}
