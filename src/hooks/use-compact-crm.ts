import { useSyncExternalStore } from "react";

const phoneScreen = "(max-width: 767px), (max-width: 1000px) and (max-height: 540px)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(phoneScreen);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function useCompactCrm() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(phoneScreen).matches, () => false);
}
