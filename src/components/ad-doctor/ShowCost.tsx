import { useEffect, useRef, useState, useId } from "react";
import { Eye } from "lucide-react";
import { cash, percent, formula } from "@/lib/ad-doctor/leaderboard";
import type { Stats } from "@/lib/ad-doctor/engine";

type Basis = Pick<
  Stats,
  "booked" | "spend" | "resolved" | "attended" | "future"
> & { withoutShows?: number; missing?: number };
export function Breakdown({
  stats: x,
  value,
}: {
  stats: Basis;
  value: number | null;
}) {
  const other = x.booked - x.resolved - x.future;
  return (
    <span className="lb-maths">
      <strong>
        {value !== null && x.resolved < x.booked
          ? "Estimated cost per show"
          : "Cost per show"}
        {value !== null && " · " + cash(value)}
      </strong>
      <span>
        {x.resolved
          ? x.attended +
            " attended and " +
            (x.resolved - x.attended) +
            " missed (" +
            percent(x.attended / x.resolved) +
            " attended)."
          : "No completed visits with a recorded result."}{" "}
        Only appointments due in this period with a recorded result count.
      </span>
      {(x.future > 0 || other > 0) && (
        <span>
          Excluded{" "}
          {[
            x.future ? x.future + " upcoming" : "",
            other > 0 ? other + " unmarked or outside the period" : "",
          ]
            .filter(Boolean)
            .join(" and ")}
          .
        </span>
      )}
      {x.withoutShows !== undefined && x.withoutShows > 0 && (
        <span>
          Spend includes {cash(x.withoutShows)} from ads with no recorded shows
          due in this period.
        </span>
      )}
      {!!x.missing && (
        <span>Ads missing spend and their bookings are excluded.</span>
      )}
      {value !== null && (
        <>
          {x.resolved < x.booked && (
            <span>
              We use the average cost per booking for those {x.resolved} visits.
            </span>
          )}
          <span>
            {formula(x)} = {cash(value)}
          </span>
        </>
      )}
      {value === null && (
        <span>
          {x.attended
            ? "Spend couldn’t be verified."
            : !x.spend && x.missing
              ? "Spend unavailable."
              : "Cost appears once someone attends."}
        </span>
      )}
    </span>
  );
}

export function ShowCost({
  stats: x,
  value,
}: {
  stats: Basis;
  value: number | null;
}) {
  const [pos, setPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
  }>();
  const id = useId(),
    wrap = useRef<HTMLSpanElement>(null);
  function reveal() {
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    setPos({
      left: Math.max(10, Math.min(window.innerWidth - 322, r.right - 312)),
      ...(r.top > window.innerHeight / 2
        ? { bottom: window.innerHeight - r.top + 4 }
        : { top: r.bottom + 4 }),
    });
  }
  const visible = !!pos;
  useEffect(() => {
    if (!visible) return;
    const hide = () => setPos(undefined);
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) hide();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", hide);
      window.removeEventListener("scroll", hide, true);
    };
  }, [visible]);
  return (
    <span
      className="lb-cps"
      ref={wrap}
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={reveal}
      onMouseLeave={() => setPos(undefined)}
    >
      <button
        aria-label={
          "How cost per show is calculated, " +
          (value === null ? "unavailable" : cash(value))
        }
        aria-describedby={visible ? id : undefined}
        aria-expanded={visible}
        onClick={reveal}
        onFocus={reveal}
        onBlur={() => setPos(undefined)}
      >
        <b>
          {value !== null && x.resolved < x.booked && (
            <span aria-label="Estimated">≈ </span>
          )}
          {cash(value)}
        </b>
        <Eye size={14} />
      </button>
      {pos && (
        <span className="lb-tip" id={id} role="tooltip" style={pos}>
          <Breakdown stats={x} value={value} />
        </span>
      )}
    </span>
  );
}
