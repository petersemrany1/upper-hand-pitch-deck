// Portal-owned. "Today": the rep's to-do list for law firms, most urgent first.
// Each firm appears once, with one line saying why it's here and a Call button.
import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Phone } from "lucide-react";
import { displayName, personName, type FirmApplication } from "@/legal/lib/firm-applications";
import { buildToday, sydneyDay, type MeetingSummary, type TodayItem, type WaitingOnUs } from "@/legal/lib/firm-today";
import { stageLabel } from "@/legal/lib/firm-applications";
import "./firm-today.css";

export function FirmToday({
  apps,
  waiting,
  meetings,
  loading,
  error,
  onOpen,
  onCall,
  callDisabled,
}: {
  apps: FirmApplication[];
  waiting: WaitingOnUs[];
  meetings: MeetingSummary;
  loading: boolean;
  error: string | null;
  onOpen: (id: string) => void;
  onCall: (app: FirmApplication) => void;
  callDisabled: boolean;
}) {
  const [showIdle, setShowIdle] = useState(false);
  const { sections, noNextStep } = useMemo(() => buildToday(apps, waiting, meetings), [apps, waiting, meetings]);
  const total = sections.reduce((n, s) => n + s.items.length, 0);
  const date = new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", weekday: "long", day: "numeric", month: "long" }).format(
    new Date(sydneyDay() + "T12:00:00Z"),
  );
  return (
    <div className="ft">
      <header className="ft-head">
        <div>
          <h2>Today</h2>
          <p>{date}</p>
        </div>
        {!loading && !error && <span className="ft-count">{total === 0 ? "All clear" : `${total} to do`}</span>}
      </header>
      {error && <p className="ft-empty" role="alert">Could not load your list. {error}</p>}
      {loading && !apps.length && <p className="ft-empty">Loading your list…</p>}
      {!loading && !error && total === 0 && (
        <p className="ft-empty">Nothing urgent. Work through the firms below, or check the pipeline.</p>
      )}
      {sections.map((section) => (
        <section key={section.key} className="ft-section" aria-label={section.title}>
          <h3>
            {section.title} <span>{section.items.length}</span>
          </h3>
          <p className="ft-hint">{section.hint}</p>
          <ul>
            {section.items.map((item) => (
              <Row key={item.app.id} item={item} onOpen={onOpen} onCall={onCall} callDisabled={callDisabled} />
            ))}
          </ul>
        </section>
      ))}
      {noNextStep.length > 0 && (
        <section className="ft-section ft-idle">
          <button type="button" className="ft-toggle" aria-expanded={showIdle} onClick={() => setShowIdle((v) => !v)}>
            {showIdle ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            {noNextStep.length} open firms have no next step
          </button>
          {!showIdle && <p className="ft-hint">Set one as you go so nobody slips through.</p>}
          {showIdle && (
            <ul>
              {noNextStep.map((app) => (
                <Row
                  key={app.id}
                  item={{ app, reason: stageLabel(app.stage) + " · no next step", tone: "grey" }}
                  onOpen={onOpen}
                  onCall={onCall}
                  callDisabled={callDisabled}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function Row({
  item,
  onOpen,
  onCall,
  callDisabled,
}: {
  item: TodayItem;
  onOpen: (id: string) => void;
  onCall: (app: FirmApplication) => void;
  callDisabled: boolean;
}) {
  const { app } = item;
  const person = personName(app);
  return (
    <li className={"ft-row " + item.tone}>
      <button type="button" className="ft-main" onClick={() => onOpen(app.id)}>
        <span className="ft-name">
          {displayName(app)}
          {person !== "—" && person !== displayName(app) && <small> · {person}</small>}
          {app.city && <small> · {app.city}</small>}
        </span>
        <span className="ft-reason">{item.reason}</span>
        {item.detail && <span className="ft-detail">{item.detail.length > 140 ? item.detail.slice(0, 137) + "…" : item.detail}</span>}
      </button>
      <button
        type="button"
        className="ft-call"
        aria-label={`Call ${displayName(app)}`}
        disabled={callDisabled || !app.phone}
        onClick={() => onCall(app)}
      >
        <Phone size={15} /> Call
      </button>
    </li>
  );
}
