// Ported from the Legal app (family-law-floater/src/components/firm-portal/BoldBrand.tsx). Re-run the port script to refresh.
import { BOLD_LOGO_URL } from "@/lib/legal-host";
export function BoldBrand() {
  return (
    <div className="bold-portal-brand" aria-label="Bold partner portal">
      <img src={BOLD_LOGO_URL} alt="Bold" width={44} height={44} />
      <span>Partner portal</span>
    </div>
  );
}
