import { afterAll, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { act, createElement } from "react";
const browser = new Window({url:"http://localhost"});
const env = { window:browser, document:browser.document, navigator:browser.navigator, IS_REACT_ACT_ENVIRONMENT:true };
const previous = new Map(Object.keys(env).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
for(const [k,v] of Object.entries(env)) Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});
const pending: {data:any; resolve:(r:any)=>void; reject:(e:Error)=>void}[]=[];
let testsSent=0;
const getReport=({data}:any)=>new Promise((resolve,reject)=>pending.push({data,resolve,reject}));
const health=async()=>({configured:true,recipient:"peter@gobold.com.au",attempts:[],logAvailable:true,latestLeadAt:null});
mock.module("@tanstack/react-start",()=>({useServerFn:(fn:any)=>fn}));
mock.module("@/lib/firm-ads.functions",()=>({getFirmAdReport:getReport,getFirmLeadAlertStatus:health,testFirmLeadAlert:async()=>{testsSent++;return {ok:true,recipient:"peter@gobold.com.au"};}}));
const {createRoot}=await import("react-dom/client");
const {default:FirmAds}=await import("./FirmAds");
afterAll(()=>{browser.happyDOM.abort();for(const[k,d]of previous){if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);}});
const report={account:"Fixture only",currency:"AUD",timezone:"Australia/Sydney",fetchedAt:"2026-12-04T00:00:00Z",warnings:[],ads:[{id:"1",name:"Fixture creative",campaign:"Fixture",adset:"Lawyers",status:"ACTIVE",spend:100,impressions:1000,leads:4,linkClicks:10,threeSecond:200,thruPlays:50,p50:null,p100:null}]};
test("period switches ignore stale responses, failed refresh clears figures, and viewing sends no email",async()=>{
 const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
 try {
  await act(async()=>root.render(createElement(FirmAds)));
  expect(testsSent).toBe(0);expect(pending.length).toBe(1);
  const period=host.querySelector("select")!;
  await act(async()=>{period.value="maximum";period.dispatchEvent(new browser.Event("change",{bubbles:true}) as unknown as Event);});
  expect(pending[1].data.from).toBeNull();
  await act(async()=>pending[1].resolve(report));
  expect(host.textContent).toContain("Fixture creative");expect(host.textContent).toContain("25.0%");
  await act(async()=>pending[0].resolve({...report,ads:[{...report.ads[0],name:"Stale wrong range"}]}));
  expect(host.textContent).not.toContain("Stale wrong range");
  await act(async()=>[...host.querySelectorAll("button")].find(b=>b.textContent?.includes("Refresh"))!.click());
  expect(host.textContent).not.toContain("Fixture creative");
  await act(async()=>pending[2].reject(new Error("Meta access unavailable")));
  expect(host.textContent).toContain("Meta access unavailable");expect(host.textContent).not.toContain("$100.00");expect(testsSent).toBe(0);
 }finally{await act(async()=>root.unmount());host.remove();}
});
test("renders one row per creative, with combined totals and filters applied to individual copies", async () => {
 const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
 try {
  const request=pending.length;
  await act(async()=>root.render(createElement(FirmAds)));
  await act(async()=>pending[request].resolve({...report, ads:[
   {...report.ads[0],name:"Legal Green Screen | AUS – Copy",spend:200,leads:2},
   {...report.ads[0],id:"2",name:"Legal Green Screen | AUS",adset:"Old audience",status:"ADSET_PAUSED",spend:100,leads:4},
  ]}));
  expect(host.querySelectorAll("tbody tr").length).toBe(1);
  expect(host.querySelector("caption")?.textContent).toContain("1 creative · 2 ads");
  let cells=host.querySelectorAll("tbody tr td");
  expect(cells[0].querySelector("a")?.textContent).toContain("Legal Green Screen | AUS");
  expect(cells[0].querySelector("a")?.textContent).not.toContain("Copy");
  expect(cells[0].querySelector("details summary")?.textContent).toBe("2 ads combined");
  expect(cells[1].textContent).toContain("Mixed");
  expect(cells[2].textContent).toBe("$300.00");expect(cells[3].textContent).toBe("6");expect(cells[4].textContent).toBe("$50.00");
  const delivery=[...host.querySelectorAll("label")].find(l=>l.textContent?.startsWith("Delivery"))!.querySelector("select")!;
  await act(async()=>{delivery.value="active";delivery.dispatchEvent(new browser.Event("change",{bubbles:true}) as unknown as Event);});
  cells=host.querySelectorAll("tbody tr td");
  expect(cells[2].textContent).toBe("$200.00");expect(cells[3].textContent).toBe("2");
  expect(host.querySelector("caption")?.textContent).toContain("1 creative · 1 ad");
  expect(host.querySelector("tbody details")).toBeNull();
  expect(testsSent).toBe(0);
 } finally {await act(async()=>root.unmount());host.remove();}
});
