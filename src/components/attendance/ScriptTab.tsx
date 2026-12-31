import { BizLabel } from "./bits";
import { CallGuide } from "./CallGuide";
import { useState } from "react";
import { scriptTemplate } from "@/lib/attendance/flow";
import type { Biz } from "@/lib/attendance/model";

export function ScriptTab({ initialBusiness = "hair" }: { initialBusiness?: Biz }) {
  const [business, setBusiness] = useState<Biz>(initialBusiness);
  return (
    <section className="at-script-page" data-at-business={business} aria-label="Booking pass call script">
      <header>
        <h2>Call script</h2>
        <div className="at-tabs small" role="group" aria-label="Consultation type">
          {(["hair", "legal"] as const).map((b) => (
            <button type="button" key={b} data-at-business={b} aria-pressed={business === b} onClick={() => setBusiness(b)}>
              <BizLabel business={b} full={b === "legal"} />
            </button>
          ))}
        </div>
      </header>
      <p className="at-muted">For a personalised script, open a booking in Calendar and select <b>Call script</b> above the call button.</p>
      <CallGuide key={business} business={business}>
        <div className="at-say">
          <small>Confirm who answered and that it’s private. Check the pass, deposit and provider title first. Pause after each question.</small>
          {scriptTemplate(business).map(line => <p key={line}>{line}</p>)}
        </div>
      </CallGuide>
    </section>
  );
}
