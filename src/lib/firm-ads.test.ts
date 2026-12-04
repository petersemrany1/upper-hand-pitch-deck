import { expect, test } from "bun:test";
import { fetchFirmAds } from "./firm-ads.server";
import { adManagerUrl, firmAdMetrics, groupFirmAds, type FirmAd } from "./firm-ads";
const base: FirmAd = { id:"1", name:"Same name", campaign:"Firms", adset:"Lawyers", status:"ACTIVE", spend:100, impressions:1000, leads:4, linkClicks:12, threeSecond:300, thruPlays:90, p50:null,p100:null };
test("combines duplicate pitch and green-screen copies across ad sets without losing performance", () => {
  const ads = [
    {...base, id:"52553656070835", name:"Legal Pitch | Targeted", spend:4854.95, leads:21, impressions:44690, threeSecond:9140, thruPlays:3843},
    {...base, id:"52545648608235", name:"Legal Pitch | Targeted", adset:"Old audience", status:"ADSET_PAUSED", spend:1612.67, leads:20, impressions:18079, threeSecond:3397, thruPlays:1227},
    {...base, id:"52563168710835", name:"Legal Green Screen | AUS – Copy", spend:1641.41, leads:13, impressions:19111, threeSecond:2762, thruPlays:772},
    {...base, id:"52560940761435", name:"Legal Green Screen | AUS", adset:"Green screen", spend:1037.75, leads:11, impressions:11880, threeSecond:1799, thruPlays:662},
    {...base, id:"other", name:"Legal | Targeted"},
  ];
  const groups = groupFirmAds(ads);
  expect(groups.map(g => g.name)).toEqual(["Legal Pitch | Targeted", "Legal Green Screen | AUS", "Legal | Targeted"]);
  const pitch = firmAdMetrics(groups[0].ads), green = firmAdMetrics(groups[1].ads);
  expect(pitch.spend).toBe(6467.62); expect(pitch.leads).toBe(41);
  expect(pitch.hookRate).toBeCloseTo(12537 / 62769); expect(pitch.holdRate).toBeCloseTo(5070 / 12537);
  expect(green.spend).toBe(2679.16); expect(green.leads).toBe(24);
  expect(green.costPerLead).toBeCloseTo(2679.16 / 24);
  expect(green.hookRate).toBeCloseTo(4561 / 30991); expect(green.holdRate).toBeCloseTo(1434 / 4561);
  expect(firmAdMetrics(groups.flatMap(g => g.ads))).toEqual(firmAdMetrics(ads));
  expect(new URL(adManagerUrl(groups[0].ads.map(a => a.id))).searchParams.get("selected_ad_ids")).toBe("52553656070835,52545648608235");
  expect(ads[2].name).toBe("Legal Green Screen | AUS – Copy");
});
test("copy suffixes group consistently while real creative variants stay separate", () => {
  const names = ["Green Screen – Copy", "Green Screen - Copy (2)", "Green Screen — Copy - Copy", "Green Screen", "Green Screen – New Hook", "Copywriting"];
  const groups = groupFirmAds(names.map((name, i) => ({...base, id:String(i), name})));
  expect(groups.map(g => [g.name, g.ads.length])).toEqual([["Green Screen", 4], ["Green Screen – New Hook", 1], ["Copywriting", 1]]);
});
test("grouping retains raw video availability for weighted rates", () => {
  const group = groupFirmAds([base, {...base, id:"2", name:"Same name – Copy", threeSecond:null, thruPlays:null, impressions:5000}])[0];
  expect(firmAdMetrics(group.ads).hookRate).toBe(.3);
  expect(firmAdMetrics(group.ads).holdRate).toBe(.3);
});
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
