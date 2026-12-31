import { CallGuide } from "./CallGuide";
import { useState } from "react";
import { scriptTemplate } from "@/lib/attendance/flow";
import type { Biz } from "@/lib/attendance/model";

export function ScriptTab() {
  const [business, setBusiness] = useState<Biz>("hair");
  return (
    <section className="at-script-page" aria-label="Booking pass call script">
      <header>
        <h2>Call script</h2>
        <div className="at-tabs small" role="group" aria-label="Consultation type">
          <button type="button" aria-pressed={business === "hair"} onClick={() => setBusiness("hair")}>Hair</button>
          <button type="button" aria-pressed={business === "legal"} onClick={() => setBusiness("legal")}>Family Law</button>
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
