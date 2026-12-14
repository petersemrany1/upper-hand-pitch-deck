import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Calculator, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import {
  calculateMatterValue,
  formatMatterFeeInput,
  parseMatterFee,
  readMatterValueInputs,
  type MatterValueInputs,
} from "@/legal/lib/firm-matter-value";
import { updateFeeInput } from "@/legal/lib/matter-fee-input";

import { formatCurrency } from "./deck-utils";

const STORAGE_KEY = "legal-deck-matter-calculation";
const COURT_COUNTS = Array.from({ length: 11 }, (_, i) => i);

function loadInputs(): MatterValueInputs | null {
  try {
    return readMatterValueInputs(localStorage.getItem(STORAGE_KEY) ?? undefined);
  } catch {
    return null;
  }
}

function storeInputs(inputs: MatterValueInputs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(inputs));
  } catch {
    /* storage unavailable — ignore */
  }
}

const feeText = (fee: number | undefined) =>
  fee === undefined ? "" : formatMatterFeeInput(String(fee));

/**
 * The discovery-call matter-value maths (src/legal/lib/firm-matter-value.ts),
 * presented in the pitch deck's own style so it can be filled in live with the firm.
 * Rendered into the deck root, so it stays visible in full screen.
 */
export function MatterValueModal({
  open,
  container,
  onClose,
  onApply,
}: {
  open: boolean;
  container: HTMLElement | null;
  onClose: () => void;
  onApply: (average: number) => void;
}) {
  if (!container) return null;
  return createPortal(
    <AnimatePresence>
      {open ? <MatterValueDialog key="matter" onClose={onClose} onApply={onApply} /> : null}
    </AnimatePresence>,
    container,
  );
}

function MatterValueDialog({
  onClose,
  onApply,
}: {
  onClose: () => void;
  onApply: (average: number) => void;
}) {
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const [initial] = useState(loadInputs);
  const [nonCourt, setNonCourt] = useState(feeText(initial?.nonCourtFee));
  const [court, setCourt] = useState(feeText(initial?.courtFee));
  const [courtMatters, setCourtMatters] = useState<number | null>(initial?.courtMatters ?? null);

  const nonCourtFee = parseMatterFee(nonCourt);
  const courtFee = parseMatterFee(court);
  const inputs: MatterValueInputs | null =
    nonCourtFee !== null && courtFee !== null && courtMatters !== null
      ? { nonCourtFee, courtFee, courtMatters }
      : null;
  const result = inputs ? calculateMatterValue(inputs) : null;
  const nonCourtInvalid = nonCourt.trim() !== "" && nonCourtFee === null;
  const courtInvalid = court.trim() !== "" && courtFee === null;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    firstFieldRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const apply = () => {
    if (!inputs || !result) return;
    storeInputs(inputs);
    onApply(Math.round(result.average));
    onClose();
  };

  // The deck listens for arrow keys on window to change slides; keep every key
  // inside the dialog, close on Escape and keep Tab within it.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
      "button:not(:disabled), input:not(:disabled)",
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  // Roving arrow-key selection for the 0–10 picker, like a native radio group.
  const onCountKey = (event: KeyboardEvent<HTMLButtonElement>, value: number) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const next = Math.min(10, Math.max(0, value + step));
    setCourtMatters(next);
    event.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`[data-count="${next}"]`)
      ?.focus();
  };

  const settled = courtMatters === null ? null : 10 - courtMatters;

  return (
    <motion.div
      className="deck-modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="deck-modal"
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={{ duration: 0.22, ease: "easeOut" }}
        onKeyDown={onKeyDown}
      >
        <header className="deck-modal-header">
          <div>
            <p className="deck-modal-eyebrow">
              <Calculator aria-hidden="true" />
              Average matter value
            </p>
            <h3 id={`${id}-title`} className="deck-modal-title">
              Let's work out your average matter.
            </h3>
          </div>
          <button
            type="button"
            className="deck-modal-close"
            aria-label="Close calculator"
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <form
          className="deck-matter"
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
        >
          <div className="deck-matter-inputs">
            <div className="deck-matter-fees">
              <label className="deck-matter-field" htmlFor={`${id}-non-court`}>
                <span className="deck-matter-field-label">Settles without court</span>
                <span className="deck-matter-field-hint">Negotiation or mediation fee</span>
                <span className="deck-matter-money" data-invalid={nonCourtInvalid || undefined}>
                  <span aria-hidden="true">$</span>
                  <input
                    ref={firstFieldRef}
                    id={`${id}-non-court`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="25,000"
                    value={nonCourt}
                    aria-invalid={nonCourtInvalid}
                    onChange={(event) => updateFeeInput(event, setNonCourt)}
                  />
                </span>
              </label>
              <label className="deck-matter-field" htmlFor={`${id}-court`}>
                <span className="deck-matter-field-label">Ends up in court</span>
                <span className="deck-matter-field-hint">Total fee, including earlier work</span>
                <span className="deck-matter-money" data-invalid={courtInvalid || undefined}>
                  <span aria-hidden="true">$</span>
                  <input
                    id={`${id}-court`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="100,000"
                    value={court}
                    aria-invalid={courtInvalid}
                    onChange={(event) => updateFeeInput(event, setCourt)}
                  />
                </span>
              </label>
            </div>
            <p
              className="deck-matter-note"
              role={nonCourtInvalid || courtInvalid ? "alert" : undefined}
            >
              {nonCourtInvalid || courtInvalid
                ? "Enter a dollar amount, such as 25,000 or 25k."
                : "Use the same GST basis for both fees."}
            </p>

            <fieldset className="deck-matter-count">
              <legend className="deck-matter-field-label">
                Out of 10 matters, how many end up in court?
              </legend>
              <div
                className="deck-matter-count-options"
                role="radiogroup"
                aria-label="Matters in court out of 10"
              >
                {COURT_COUNTS.map((value) => {
                  const selected = courtMatters === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-count={value}
                      tabIndex={selected || (courtMatters === null && value === 0) ? 0 : -1}
                      className="deck-matter-count-option"
                      onClick={() => setCourtMatters(value)}
                      onKeyDown={(event) => onCountKey(event, value)}
                    >
                      {value}
                    </button>
                  );
                })}
              </div>
              <div className="deck-matter-split" aria-hidden="true">
                {COURT_COUNTS.slice(1).map((n) => (
                  <span
                    key={n}
                    className="deck-matter-split-cell"
                    data-kind={
                      courtMatters === null ? "empty" : n > 10 - courtMatters ? "court" : "settled"
                    }
                  />
                ))}
              </div>
              <p className="deck-matter-split-legend">
                {settled === null ? (
                  "Pick a number to see the split."
                ) : (
                  <>
                    <span className="deck-matter-key deck-matter-key-settled" />
                    {settled} settle
                    <span className="deck-matter-key deck-matter-key-court" />
                    {courtMatters} go to court
                  </>
                )}
              </p>
            </fieldset>
          </div>

          <div className="deck-matter-result" aria-live="polite" aria-atomic="true">
            <p className="deck-matter-result-label">Average per matter</p>
            <p className="deck-matter-average" data-empty={!result || undefined}>
              {result ? formatCurrency(result.average) : "—"}
            </p>
            {result && inputs ? (
              <dl className="deck-matter-working">
                <div>
                  <dt>
                    {result.nonCourtMatters} × {formatCurrency(inputs.nonCourtFee)}
                  </dt>
                  <dd>{formatCurrency(result.nonCourtTotal)}</dd>
                </div>
                <div>
                  <dt>
                    {inputs.courtMatters} × {formatCurrency(inputs.courtFee)}
                  </dt>
                  <dd>{formatCurrency(result.courtTotal)}</dd>
                </div>
                <div className="deck-matter-working-total">
                  <dt>Total across 10, ÷ 10</dt>
                  <dd>{formatCurrency(result.total)}</dd>
                </div>
              </dl>
            ) : (
              <p className="deck-matter-empty">
                Fill in both fees and the court split, and the average appears here.
              </p>
            )}
          </div>

          <footer className="deck-modal-footer">
            <button type="button" className="deck-button deck-button-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="deck-button deck-button-primary" disabled={!result}>
              {result ? `Use ${formatCurrency(result.average)}` : "Use this figure"}
              <ArrowRight aria-hidden="true" />
            </button>
          </footer>
        </form>
      </motion.div>
    </motion.div>
  );
}
