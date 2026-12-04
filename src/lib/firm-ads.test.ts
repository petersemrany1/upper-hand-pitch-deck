import { expect, test } from "bun:test";
import { fetchFirmAds } from "./firm-ads.server";
import { firmAdMetrics, type FirmAd } from "./firm-ads";
const base: FirmAd = { id:"1", name:"Same name", campaign:"Firms", adset:"Lawyers", status:"ACTIVE", spend:100, impressions:1000, leads:4, linkClicks:12, threeSecond:300, thruPlays:90, p50:null,p100:null };
test("rates weight underlying counts, exclude image impressions, and keep zero leads undefined",()=>{
  const report = firmAdMetrics([base,{...base,id:"2",spend:50,impressions:100,leads:0,threeSecond:50,thruPlays:10},{...base,id:"image",impressions:5000,threeSecond:null,thruPlays:null}]);
  expect(report.hookRate).toBeCloseTo(350/1100); expect(report.holdRate).toBeCloseTo(100/350);
  expect(firmAdMetrics([{...base,leads:0}]).costPerLead).toBeNull();
  expect(firmAdMetrics([{...base,threeSecond:null,thruPlays:null}]).hookRate).toBeNull();
  expect(firmAdMetrics([base,{...base,thruPlays:null}]).holdRate).toBeNull();
});
const raw = { ad_id:"1",ad_name:"Same name",spend:"100.25",impressions:"1000",actions:[{action_type:"lead",value:"3"},{action_type:"onsite_conversion.lead_grouped",value:"3"},{action_type:"video_view",value:"250"}],video_thruplay_watched_actions:[{action_type:"video_view",value:"75"}] };
function mocked(page: (url: URL)=>unknown, accountId = "act_1196309936030194") {
  return (async (url: RequestInfo | URL, init?: RequestInit)=> {
    const u = new URL(String(url)); expect(u.origin).toBe("https://graph.facebook.com"); expect(u.pathname).toContain("act_1196309936030194");
    expect(u.searchParams.has("access_token")).toBe(false); expect((init?.headers as Record<string,string>).Authorization).toBe("Bearer fixture");
    return Response.json(u.pathname.endsWith("/insights") ? page(u) : u.pathname.endsWith("/ads") ? {data:[{id:"1",effective_status:"PAUSED"},{id:"2",effective_status:"ARCHIVED"}]} : {id:accountId,name:"Bold - Marketing",currency:"AUD",timezone_name:"Australia/Sydney"});
  }) as typeof fetch;
}
test("requires the exact Bold Marketing account in Meta's prefixed format",async()=>{
  await expect(fetchFirmAds("fixture",{},mocked(()=>({data:[raw]}),"act_999"))).rejects.toThrow();
});
test("reads every page, preserves identical names by ID, includes archived ads, no lead double counting",async()=>{
  const r=await fetchFirmAds("fixture",{},mocked(u=> {
    expect(u.searchParams.get("date_preset")).toBe("maximum"); expect(u.searchParams.get("filtering")).toContain("DELETED");
    return u.searchParams.get("after") ? {data:[{...raw,ad_id:"2"}]} : {data:[raw],paging:{next:"ignored",cursors:{after:"next-page"}}};
  }));
  expect(r.ads.length).toBe(2); expect(r.ads[0].leads).toBe(3); expect(r.ads[1].status).toBe("ARCHIVED");
  expect(firmAdMetrics(r.ads).spend).toBe(200.5); expect(firmAdMetrics(r.ads).holdRate).toBe(.3);
});
test("broken pagination never returns deceptively complete totals",async()=>{
  await expect(fetchFirmAds("fixture",{},mocked(()=>({data:[raw],paging:{next:"next"}})))).rejects.toThrow("pagination");
  await expect(fetchFirmAds("fixture",{},mocked(()=>({data:[raw],paging:{next:"next",cursors:{after:"repeated"}}})))).rejects.toThrow("pagination");
});
test("unexpected duplicate actions and malformed money fail instead of misleading the user",async()=>{
  await expect(fetchFirmAds("fixture",{},mocked(()=>({data:[{...raw,spend:null}]})))).rejects.toThrow();
  await expect(fetchFirmAds("fixture",{},mocked(()=>({data:[{...raw,actions:[{action_type:"lead",value:"2"},{action_type:"lead",value:"2"}]}]})))).rejects.toThrow();
});
test("quiet video metrics are measured zeros; no video metrics remain unknown",async()=>{
  const r=await fetchFirmAds("fixture",{from:"2026-12-01",to:"2026-12-04"},mocked(u=>{
    expect(JSON.parse(u.searchParams.get("time_range")!)).toEqual({since:"2026-12-01",until:"2026-12-04"});
    return {data:[{...raw,video_thruplay_watched_actions:undefined},{...raw,ad_id:"2",actions:[],video_thruplay_watched_actions:undefined}]};
  }));
  expect(r.ads[0].thruPlays).toBe(0); expect(r.ads[1].threeSecond).toBeNull(); expect(r.ads[1].thruPlays).toBeNull(); expect(r.ads[1].leads).toBe(0);
});
