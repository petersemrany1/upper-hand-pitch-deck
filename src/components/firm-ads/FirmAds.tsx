import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw, Search, ExternalLink, Mail } from "lucide-react";
import { getFirmAdReport, getFirmLeadAlertStatus, testFirmLeadAlert } from "@/lib/firm-ads.functions";
import { adManagerUrl, firmAdMetrics, firmAdSignal, groupFirmAds, FIRM_BOOKING_URL, type FirmAdReport } from "@/lib/firm-ads";
import "./firm-ads.css";
const integer = (n: number) => n.toLocaleString("en-AU");
const pct = (n: number | null) => n === null ? "—" : `${(n * 100).toFixed(1)}%`;
const date = (s: string) => new Date(s).toLocaleString("en-AU", { timeZone: "Australia/Sydney", dateStyle: "medium", timeStyle: "short" });
function rangeFor(period: string, from: string, to: string) {
  if (period === "maximum") return { from: null, to: null };
  if (period === "custom") return { from, to };
  const end = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
  const d = new Date(`${end}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - Number(period) + 1);
  return { from: d.toISOString().slice(0,10), to: end };
}
export default function FirmAds() {
  const fetchReport = useServerFn(getFirmAdReport), fetchHealth = useServerFn(getFirmLeadAlertStatus), sendTest = useServerFn(testFirmLeadAlert);
  const [report, setReport] = useState<FirmAdReport | null>(null);
  const [health, setHealth] = useState<Awaited<ReturnType<typeof getFirmLeadAlertStatus>> | null>(null);
  const [healthError, setHealthError] = useState("");
  const [period, setPeriod] = useState("30"), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [error, setError] = useState(""), [loading, setLoading] = useState(false), [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState(""), [campaign, setCampaign] = useState(""), [delivery, setDelivery] = useState("all"), [sort, setSort] = useState("spend");
  const [testing, setTesting] = useState(false), [testResult, setTestResult] = useState("");
  const requestId = useRef(0);
  useEffect(() => {
    let alive = true;
    fetchHealth().then(r => { if(alive) {setHealth(r); setHealthError("");} }).catch(() => { if(alive) setHealthError("Lead email status could not be checked."); });
    return () => { alive = false; };
  }, [fetchHealth, refresh]);
  useEffect(() => {
    const id = ++requestId.current;
    setReport(null); setError("");
    if (period === "custom" && (!from || !to || from > to)) { setLoading(false); return; }
    setLoading(true);
    fetchReport({data: {...rangeFor(period, from, to), refresh: refresh > 0}}).then(r => { if (id === requestId.current) setReport(r); }).catch(e => { if (id === requestId.current) setError(e instanceof Error ? e.message : "Could not load firm ads."); }).finally(() => { if (id === requestId.current) setLoading(false); });
    return () => { requestId.current++; };
  }, [fetchReport, period, from, to, refresh]);
  const rows = useMemo(() => {
    const selected = (report?.ads ?? []).filter(a => (!campaign || a.campaign === campaign) && (delivery === "all" || (delivery === "active" ? a.status === "ACTIVE" : a.status !== null && a.status !== "ACTIVE")) && `${a.name} ${a.adset} ${a.campaign} ${a.id}`.toLowerCase().includes(search.toLowerCase()));
    return groupFirmAds(selected).sort((a,b) => {
      const am = firmAdMetrics(a.ads), bm = firmAdMetrics(b.ads);
      if(sort === "costPerLead") return (am.costPerLead ?? Infinity) - (bm.costPerLead ?? Infinity);
      const key = sort as "spend" | "leads" | "hookRate" | "holdRate";
      return (bm[key] ?? -1) - (am[key] ?? -1);
    });
  }, [report, campaign, delivery, search, sort]);
  const selectedAds = rows.flatMap(row => row.ads);
  const metrics = firmAdMetrics(selectedAds);
  const money = (n: number | null) => n === null ? "—" : new Intl.NumberFormat("en-AU", {style:"currency", currency: report?.currency ?? "AUD"}).format(n);
  const latest = health?.attempts[0];
  async function testEmail() {
    setTesting(true); setTestResult("");
    try { const result = await sendTest(); setTestResult(result.ok ? `Accepted by the email provider for ${result.recipient}. Check your inbox to confirm delivery.` : result.error || "Could not confirm sending."); setHealth(await fetchHealth()); }
    catch { setTestResult("Could not confirm sending. Check the email log before retrying."); }
    finally { setTesting(false); }
  }
  return <main className="firm-ads">
    <div className="fa-heading"><div><p className="fa-eyebrow">BOLD · MARKETING</p><h1>Ads for firms</h1><p>See which ads earn attention and bring in firm enquiries.</p></div><a className="fa-link" href={adManagerUrl()} target="_blank" rel="noreferrer">Open Ads Manager <ExternalLink size={14}/></a></div>
    <div className="fa-toolbar">
      <label>Period<select value={period} onChange={e => setPeriod(e.target.value)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="maximum">All available history</option><option value="custom">Custom dates</option></select></label>
      {period === "custom" && <><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>To<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)}/></label></>}
      <button className="fa-button" onClick={()=>setRefresh(n=>n+1)} disabled={loading}><RefreshCw size={15} className={loading ? "fa-spin" : ""}/> Refresh</button>
      <span className="fa-updated">{report ? `Updated ${date(report.fetchedAt)} · ${report.currency} · ${report.timezone}` : loading ? "Reading Meta performance…" : ""}</span>
    </div>
    {period === "custom" && (!from || !to || from > to) && <p className="fa-notice">Choose a valid start and end date.</p>}
    {error && <div role="alert" className="fa-notice fa-error">{error}</div>}
    {report?.warnings.map(w=><p className="fa-notice" key={w}>{w}</p>)}
    {loading && <div role="status" className="fa-loading"><RefreshCw className="fa-spin" size={20}/> Loading ads and video performance…</div>}
    {report && <>
      <div className="fa-cards">{[
        ["Spend",money(metrics.spend)], ["Meta leads",integer(metrics.leads)], ["Cost per lead",money(metrics.costPerLead)], ["Hook rate",pct(metrics.hookRate)], ["Hold rate",pct(metrics.holdRate)],
      ].map(([label,value])=><div className="fa-card" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <p className="fa-definitions"><strong>Hook:</strong> 3-second plays ÷ video impressions. <strong>Hold:</strong> ThruPlays ÷ 3-second plays. A ThruPlay is 15 seconds, or completion for shorter videos. Missing video data is shown as —. Totals follow the filters below.</p>
      <div className="fa-filters"><label className="fa-search"><Search size={16}/><input aria-label="Search firm ads" placeholder="Search ads, ad sets or IDs" value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <label>Campaign<select value={campaign} onChange={e=>setCampaign(e.target.value)}><option value="">All campaigns</option>{[...new Set(report.ads.map(a=>a.campaign))].map(c=><option key={c}>{c}</option>)}</select></label>
        <label>Delivery<select value={delivery} onChange={e=>setDelivery(e.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="other">Paused / other</option></select></label>
        <label>Sort by<select value={sort} onChange={e=>setSort(e.target.value)}><option value="spend">Spend</option><option value="leads">Leads</option><option value="costPerLead">Lowest cost per lead</option><option value="hookRate">Hook rate</option><option value="holdRate">Hold rate</option></select></label>
      </div>
      <div className="fa-table-wrap"><table><caption>{rows.length} {rows.length === 1 ? "creative" : "creatives"} · {selectedAds.length} {selectedAds.length === 1 ? "ad" : "ads"} with delivery in the selected period · Copies combined · Meta attribution: 7-day click / 1-day view</caption><thead><tr>{["Ad / campaign","Delivery","Spend","Leads","Cost / lead","Hook","Hold","Link CTR","Impressions","3-sec plays","ThruPlays","Readout"].map(t=><th key={t} scope="col">{t}</th>)}</tr></thead><tbody>
        {rows.map(group => {
          const m = firmAdMetrics(group.ads);
          const statuses = [...new Set(group.ads.map(a => a.status))];
          const statusLabel = (status: string | null) => status ? status.toLowerCase().replaceAll("_", " ") : "unavailable";
          const videoAds = group.ads.filter(a => a.threeSecond !== null);
          const videoTotal = (key: "threeSecond" | "thruPlays") => videoAds.length && videoAds.every(a => a[key] !== null) ? integer(videoAds.reduce((n, a) => n + a[key]!, 0)) : "—";
          return <tr key={group.id}>
            <td><a href={adManagerUrl(group.ads.map(a => a.id))} target="_blank" rel="noreferrer">{group.name} <ExternalLink size={12}/></a>
              <small>{[...new Set(group.ads.map(a => a.campaign))].join(" · ")}</small>
              {group.ads.length > 1 ? <details className="fa-copies"><summary>{group.ads.length} ads combined</summary>
                {group.ads.map(a => <div key={a.id}><a href={adManagerUrl(a.id)} target="_blank" rel="noreferrer">{a.name} <ExternalLink size={12}/></a><small>{a.adset} · {statusLabel(a.status)}</small><small>Ad {a.id}</small></div>)}
              </details> : <small>{group.ads[0].adset} · Ad {group.ads[0].id}</small>}
            </td>
            <td><span className={`fa-status ${statuses.length === 1 && statuses[0] === "ACTIVE" ? "fa-active" : ""}`}>{statuses.length > 1 ? "Mixed" : statusLabel(statuses[0])}</span>{statuses.length > 1 && statuses.map(status => <small key={status ?? "unknown"}>{group.ads.filter(a => a.status === status).length} {statusLabel(status)}</small>)}</td>
            <td>{money(m.spend)}</td><td>{integer(m.leads)}</td><td>{money(m.costPerLead)}</td><td>{pct(m.hookRate)}</td><td>{pct(m.holdRate)}</td><td>{pct(m.linkCtr)}</td><td>{integer(m.impressions)}</td><td>{videoTotal("threeSecond")}</td><td>{videoTotal("thruPlays")}</td><td>{firmAdSignal(m, report.ads)}</td>
          </tr>;
        })}
      </tbody></table>{!rows.length && <div className="fa-loading">No ads with delivery match this period and these filters.</div>}</div>
      <p className="fa-footnote">Copies with the same ad name are combined, including names ending in “Copy”. Filters select which copies contribute; rates use their combined counts. Includes ads that have since been paused, deleted or archived. All available history uses Meta’s maximum retained reporting period. Lead totals are Meta-attributed results and may differ from the CRM. Readouts compare cost per lead with this account’s average; fewer than 5 leads or 1,000 impressions is early data.</p>
    </>}
    <details className="fa-followup"><summary><Mail size={16}/> Lead follow-up <span>{health ? (health.configured ? "Email connection configured" : "Email needs attention") : "Check email and calendar"}</span></summary>
      <div className="fa-followup-body"><div><h2>New-firm email alerts</h2>{healthError && <p role="alert">{healthError}</p>}{health && <><p>Recipient: <strong>{health.recipient}</strong></p><p>{!health.configured ? "The email connection needs attention." : latest ? `Last attempt: ${latest.status === "sent" ? "accepted by provider" : latest.status} · ${date(latest.created_at)}` : "No recorded send receipt yet. Send a test to verify the connection."}</p>{latest?.error_message && <p role="alert">{latest.error_message}</p>}{!health.logAvailable && <p>Email log unavailable; receipt history could not be checked.</p>}{health.latestLeadAt && <p>Latest CRM application: {date(health.latestLeadAt)}</p>}</>}
        <button className="fa-button" disabled={testing || !health?.configured} onClick={testEmail}>{testing ? "Sending…" : "Send me a test email"}</button>{testResult && <p role="status">{testResult}</p>}<small>Provider acceptance confirms sending. Inbox delivery must be checked in your email account.</small>
      </div><div><h2>Calendar and video follow-up</h2><p><a href={FIRM_BOOKING_URL} target="_blank" rel="noreferrer">Open discovery-call calendar <ExternalLink size={13}/></a></p><p>Verified on 4 December 2026: “Legal Green Screen | AUS” opens this Calendly event after the form is submitted.</p><p>The existing booking-text automation targets the older “Legal Pitch | Targeted” ad-set labels. A follow-up video is not configured here yet.</p><p>A video can be sent after the lead submits their details. A simple ad click does not supply an email or phone number.</p></div></div>
    </details>
  </main>;
}
