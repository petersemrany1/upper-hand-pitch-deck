import { afterAll, expect, mock, test } from "bun:test";
const logs:any[]=[];
mock.module("@/integrations/supabase/client.server",()=>({supabaseAdmin:{from:(table:string)=>({insert:async(row:any)=>{expect(table).toBe("email_send_log");logs.push(row);return {error:null};}})}}));
const {sendNewFirmLeadAlert}=await import("./firm-lead-alert.server");
const saved={live:process.env.LEGAL_LIVE,key:process.env.LEGAL_RESEND_API_KEY,fetch:globalThis.fetch};
process.env.LEGAL_LIVE="true";process.env.LEGAL_RESEND_API_KEY="re_test_fixture";
afterAll(()=>{globalThis.fetch=saved.fetch;if(saved.live===undefined)delete process.env.LEGAL_LIVE;else process.env.LEGAL_LIVE=saved.live;if(saved.key===undefined)delete process.env.LEGAL_RESEND_API_KEY;else process.env.LEGAL_RESEND_API_KEY=saved.key;});
const lead={first_name:"Fixture",last_name:null,email:"fixture@example.invalid",phone:null,firm_name:"Fixture firm",city:null,ad_name:"Fixture ad",adset_name:null,campaign_name:"Fixture campaign",lead_id:"fixture-lead"};
test("sends only to Peter, records a real provider receipt and stable dedupe key",async()=>{
 globalThis.fetch=(async(url:any,init:any)=>{
  expect(url).toBe("https://api.resend.com/emails");expect(init.headers["Idempotency-Key"]).toBe("firm-lead-alert/application-fixture");
  const payload=JSON.parse(init.body);expect(payload.to).toEqual(["peter@gobold.com.au"]);expect(payload.text).toContain("Fixture ad");
  return Response.json({id:"receipt-fixture"});
 }) as typeof fetch;
 const result=await sendNewFirmLeadAlert(lead,"application-fixture");
 expect(result.ok).toBe(true);expect(logs.at(-1).message_id).toBe("receipt-fixture");expect(logs.at(-1).status).toBe("sent");
});
test("provider rejection and missing receipts are not reported as sent",async()=>{
 globalThis.fetch=(async()=>Response.json({error:"fixture"},{status:403})) as typeof fetch;
 expect((await sendNewFirmLeadAlert(lead,"rejected-fixture")).ok).toBe(false);expect(logs.at(-1).status).toBe("failed");
 globalThis.fetch=(async()=>Response.json({})) as typeof fetch;
 expect((await sendNewFirmLeadAlert(lead,"unknown-fixture")).ok).toBe(false);expect(logs.at(-1).message_id).toBeNull();
});
