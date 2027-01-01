// Run with node scripts/test-phone-alerts-worker.mjs. No external network or real subscriptions.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "bold-push-"));
const put = (file, content) => writeFileSync(join(dir, file), content);
try {
  const runtime = ts.parseConfigFileTextToJson(
    "wrangler.jsonc",
    readFileSync(join(root, "wrangler.jsonc"), "utf8"),
  ).config;
  const source = readFileSync(
    join(root, "src/lib/crm-push/web-push.server.ts"),
    "utf8",
  );
  put(
    "push.js",
    ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
      },
    }).outputText,
  );
  put(
    "test.js",
    `
    import {createSigningKey, publicKey, sendPush} from "./push.js";
    import {randomBytes} from "node:crypto";
    export default { async test() {
      const device = {
        endpoint: "https://web.push.apple.com/local-fixture",
        p256dh: publicKey(createSigningKey()),
        auth_key: randomBytes(16).toString("base64url")
      };
      const key = JSON.parse(JSON.stringify(createSigningKey()));
      const reply = "2263eabc-9387-4da6-91bd-6d8dc9083fb5";
      for (const [body, ttl] of [
        [{test: true}, 30],
        [{business: "hair", tag: "CA"+"0".repeat(32)}, 30],
        [{business: "legal", tag: "SM"+"2".repeat(32), reply}, 600],
        [{reply}, 600]
      ]) {
        const status = await sendPush(device, key, body, reply.replaceAll("-", ""), ttl);
        if (status !== 201) throw Error("The local push provider rejected a request");
      }
    }};
  `,
  );
  put(
    "provider.js",
    `
    let i = 0;
    export default { async fetch(request) {
      const h = request.headers;
      const valid = request.method === "POST" &&
        request.url === "https://web.push.apple.com/local-fixture" &&
        h.get("TTL") === ["30","30","600","600"][i++] &&
        h.get("Content-Encoding") === "aes128gcm" &&
        h.get("Urgency") === "high" &&
        h.get("Authorization")?.startsWith("vapid t=") &&
        (await request.arrayBuffer()).byteLength > 90;
      return new Response(null, {status: valid ? 201 : 400});
    }};
  `,
  );
  put(
    "test.capnp",
    `
    using Workerd = import "/workerd/workerd.capnp";
    const config :Workerd.Config = (services = [
      (name = "verify", worker = (
        modules = [(name="test.js", esModule=embed "test.js"),(name="push.js", esModule=embed "push.js")],
        compatibilityDate = "${runtime.compatibility_date}",
        compatibilityFlags = ${JSON.stringify(runtime.compatibility_flags)},
        globalOutbound = "provider"
      )),
      (name = "provider", worker = (
        modules = [(name="provider.js", esModule=embed "provider.js")],
        compatibilityDate = "${runtime.compatibility_date}",
        globalOutbound = "offline"
      )),
      (name = "offline", network = (allow = []))
    ]);
  `,
  );
  execFileSync(
    join(root, "node_modules/.bin/workerd"),
    ["test", "-I" + join(root, "node_modules"), "test.capnp"],
    { cwd: dir, stdio: "inherit" },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
