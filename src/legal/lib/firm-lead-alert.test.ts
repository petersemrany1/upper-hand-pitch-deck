import { expect, test } from "bun:test";
import { firmAlertAuth } from "./firm-lead-alert.server";
test("direct Resend authentication does not require the missing Legal Lovable key",()=>{
  expect(firmAlertAuth({RESEND_API_KEY:"re_fixture"})).toEqual({key:"re_fixture",gateway:null});
});
test("gateway credentials use the host project key and fail closed without it",()=>{
  expect(firmAlertAuth({RESEND_API_KEY:"lovc_fixture"},"host-fixture")).toEqual({key:"lovc_fixture",gateway:"host-fixture"});
  expect(firmAlertAuth({RESEND_API_KEY:"lovc_fixture"})).toBeNull();
  expect(firmAlertAuth({RESEND_API_KEY:"auto"},"host-fixture")).toBeNull();
});
