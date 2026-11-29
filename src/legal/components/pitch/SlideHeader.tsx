// Ported from the Legal app (family-law-floater/src/components/pitch/SlideHeader.tsx). Re-run the port script to refresh.
import { BOLD_LOGO_URL } from "@/lib/legal-host";
export function SlideHeader() {
  return (
    <img
      src={BOLD_LOGO_URL}
      alt="Bold"
      width={44}
      height={44}
      className="pointer-events-none absolute top-4 left-6 z-50 h-11 w-11 rounded-full object-contain"
    />
  );
}
