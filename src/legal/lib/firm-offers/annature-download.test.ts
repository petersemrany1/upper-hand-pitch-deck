import { expect, test } from "bun:test";
import { annatureDownloadUrl } from "./worker.server";
test("annature hosts", () => {
  expect(annatureDownloadUrl("https://ann-production-master-ap-southeast-2.s3.ap-southeast-2.amazonaws.com/x.pdf?sig=1", ["annature.com.au"])).toContain("ann-production-master");
  expect(annatureDownloadUrl("https://ann-production-certificate-ap-southeast-2.s3.ap-southeast-2.amazonaws.com/x", ["annature.com.au"])).toContain("certificate");
  expect(() => annatureDownloadUrl("https://evil.s3.ap-southeast-2.amazonaws.com/x", ["annature.com.au"])).toThrow();
  expect(() => annatureDownloadUrl("http://ann-production-master-ap-southeast-2.s3.ap-southeast-2.amazonaws.com/x", ["annature.com.au"])).toThrow();
  expect(annatureDownloadUrl("https://files.annature.com.au/x", ["annature.com.au"])).toContain("files.annature");
});
