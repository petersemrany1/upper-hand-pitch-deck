import { lazy, Suspense, useMemo, useState } from "react";
import { ArrowUpRight, ChevronRight, SlidersHorizontal } from "lucide-react";
import type { Feed, Row } from "@/lib/ad-doctor/engine";
import { overview } from "@/lib/ad-doctor/overview";
import {
  cash,
  percent,
  ratio,
  showStatus,
  showTargets,
} from "@/lib/ad-doctor/leaderboard";
import { ShowCost } from "@/components/ad-doctor/ShowCost";
import type { View } from "@/lib/ad-doctor/workspace";

const Tools = lazy(() => import("./ReportTools"));
const number = (v: number) => v.toLocaleString("en-AU");
export function Overview({
  feed,
  from,
  city,
  rows,
  move,
  privateReview,
  refresh,
}: {
  feed: Feed;
  from: string;
  city: string;
  rows: Row[];
  move: (patch: View) => void;
  privateReview: boolean;
  refresh: () => void;
}) {
  const [tools, setTools] = useState(false);
  const data = useMemo(
    () => overview(feed, from, city, rows),
    [feed, from, city, rows],
  );
  const { all, ads, spendOk } = data;
  const cost = spendOk ? ads.cps : null;
  const status = showStatus(cost, feed.business);
  const target = showTargets[feed.business];
  const showAds = (market?: string) =>
    move({
      view: "ads",
      market: market ?? (city || undefined),
      layout: "combined",
    });
  return (
    <div className="numbers-summary">
      <div className="num-heading">
        <h2>Appointments{city && " · " + city}</h2>
        {privateReview && (
          <button onClick={() => move({ view: "missed" })}>
            Review no-shows <ArrowUpRight size={14} />
          </button>
        )}
      </div>
      <div className="num-kpi">
        <div>
          <span>Bookings made</span>
          <strong>{number(data.made)}</strong>
          <small>
            {data.upcoming} scheduled after this period
            {data.markedLater > 0 &&
              " · " + data.markedLater + " already marked"}
          </small>
        </div>
        <div>
          <span>Shows</span>
          <strong>{number(data.shows)}</strong>
          <small>Confirmed by visit date</small>
        </div>
        <div>
          <span>No-shows</span>
          <strong>{number(data.missed)}</strong>
          <small>
            {data.awaiting} past {data.awaiting === 1 ? "visit" : "visits"}{" "}
            unmarked
            {data.today > 0 && " · " + data.today + " open today"}
          </small>
        </div>
        <div>
          <span>Show rate</span>
          <strong>{percent(data.rate)}</strong>
          <small>
            {data.shows} attended ÷ {data.shows + data.missed} recorded outcomes
          </small>
        </div>
      </div>
      <details className="num-about">
        <summary>How dates and rebookings work</summary>
        <p>
          Bookings count each appointment on the day it was made, including{" "}
          {data.excluded} later cancelled or disqualified. Shows and no-shows
          use the visit date, even if booked earlier. A missed visit followed by
          an attended rebooking counts once in each. Future and unmarked visits
          stay out of the show rate.{" "}
          {data.markedLater > 0 &&
            "Visits dated after the selected period are excluded even when someone has already recorded an outcome."}
        </p>
        <p>
          Enquiries follow their original submission date. Each counts once,
          including rebookings against that enquiry. A person who comes back
          after missing a visit counts as attended in the enquiry table. City
          follows the matched campaign, then the enquiry city. Records without a
          city appear under Other.
        </p>
      </details>

      <div className="num-heading">
        <h2>Ad performance</h2>
        <button onClick={() => showAds()}>
          See all ads <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="num-ads">
        <div className="num-cost">
          <span>Ad cost per show</span>
          <div className="num-cps">
            <ShowCost stats={ads.cost} value={cost} />
            {status && <span data-tone={status.tone}>{status.label}</span>}
          </div>
          <small>
            {target && "Goal " + cash(target.goal)}
            {ads.cost.booked > ads.cost.resolved
              ? " · Estimate based on recorded outcomes"
              : ""}
          </small>
        </div>
        <div>
          <span>Recorded spend</span>
          <strong>
            {feed.start && ads.spend !== null ? cash(ads.spend) : "—"}
          </strong>
          <small>
            {ads.cost.missing > 0
              ? ads.cost.missing +
                (ads.cost.missing === 1 ? " ad" : " ads") +
                " excluded from costs"
              : "AUD · selected period"}
          </small>
        </div>
        <div>
          <span>Cost per enquiry</span>
          <strong>
            {cash(
              spendOk && ads.spend
                ? ratio(ads.spend, ads.cost.coveredLeads)
                : null,
            )}
          </strong>
          <small>
            {ads.cost.missing
              ? number(ads.cost.coveredLeads) +
                " of " +
                number(ads.leads) +
                " with spend"
              : number(ads.leads) + " matched to ads"}
          </small>
        </div>
        <div>
          <span>Cost per booking</span>
          <strong>{cash(spendOk ? ads.cpb : null)}</strong>
          <small>
            {number(ads.cost.booked)} booked · {ads.cost.attended} attended
          </small>
        </div>
      </div>
      {!spendOk && (
        <p className="dd-warn">
          Spend coverage needs checking. Costs are unavailable until the import
          is verified.
        </p>
      )}
      <div className="num-heading">
        <h2>Enquiries by source</h2>
        <small>By enquiry date · all channels</small>
      </div>
      <div className="num-table num-sources">
        <table>
          <thead>
            <tr>
              <th>Source</th>
              <th>Enquiries</th>
              <th>Booked</th>
              <th>Book rate</th>
              <th>Attended in period</th>
            </tr>
          </thead>
          <tbody>
            {[...data.sources, all].map((v, i) => (
              <tr key={i}>
                <th scope="row">
                  {i === 0 ? (
                    <button onClick={() => showAds()}>
                      Matched ads <ChevronRight size={14} />
                    </button>
                  ) : (
                    ["", "Unmatched", "Website or manual", "All enquiries"][i]
                  )}
                </th>
                <td>{number(v.leads)}</td>
                <td>{v.booked}</td>
                <td>{percent(v.rate)}</td>
                <td>{v.attended}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="num-heading">
        <h2>City comparison</h2>
        {privateReview && (
          <button onClick={() => move({ view: "cities" })}>
            View labour &amp; cost per show <ArrowUpRight size={14} />
          </button>
        )}
        {city ? (
          <button onClick={() => move({ market: undefined })}>
            Show all cities
          </button>
        ) : (
          <small>Select a city to see its ads</small>
        )}
      </div>
      <div className="num-table">
        <table>
          <thead>
            <tr>
              <th>City</th>
              <th>Enquiries</th>
              <th>Booked</th>
              <th>Book rate</th>
              <th>Attended in period</th>
              <th>Ad spend</th>
              <th>Ad cost / show</th>
            </tr>
          </thead>
          <tbody>
            {data.cityRows.map((v) => (
              <tr key={v.name}>
                <th scope="row">
                  <button onClick={() => showAds(v.name)}>
                    {v.name} <ChevronRight size={14} />
                  </button>
                </th>
                <td>{number(v.leads)}</td>
                <td>{v.booked}</td>
                <td>{percent(v.rate)}</td>
                <td>{v.attended}</td>
                <td>{cash(feed.start ? v.ads.spend : null)}</td>
                <td>
                  <ShowCost
                    stats={v.ads.cost}
                    value={spendOk ? v.ads.cps : null}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.cityRows.length && <p>No city records in this selection.</p>}
      </div>
      <small>
        Volumes include every source. Ad costs use matched enquiries with
        recorded spend. Select the eye to check the maths.
      </small>
      {!city && (
        <div className="num-tools">
          <button aria-expanded={tools} onClick={() => setTools(!tools)}>
            <SlidersHorizontal size={15} /> Labour, outcomes and spend settings
          </button>
          {tools && (
            <Suspense fallback={<p role="status">Loading reporting tools…</p>}>
              <Tools
                key={from + feed.today}
                business={feed.business}
                range={{ from: from || null, to: feed.today }}
                refresh={refresh}
              />
            </Suspense>
          )}
        </div>
      )}
    </div>
  );
}
