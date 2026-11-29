import { expect, test } from "bun:test";
import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from "node:crypto";
import {
  createSigningKey,
  publicKey,
  pushEndpoint,
  sendPush,
} from "./web-push.server";

test("call alerts use a signed, expiring VAPID token and can be decrypted by the subscribed device", async () => {
  const ua = createECDH("prime256v1");
  const peer = ua.generateKeys();
  const auth = randomBytes(16);
  const endpoint = "https://web.push.apple.com/example-subscription";
  const key = createSigningKey();
  const original = globalThis.fetch;
  let captured: Request | undefined;
  globalThis.fetch = (async (url, init) => {
    captured = new Request(url, init);
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  try {
    const payload = { business: "legal" };
    expect(
      await sendPush(
        {
          endpoint,
          p256dh: peer.toString("base64url"),
          auth_key: auth.toString("base64url"),
        },
        key,
        payload,
        "call",
      ),
    ).toBe(201);
    const req = captured!;
    expect(req.url).toBe(endpoint);
    expect(req.headers.get("Urgency")).toBe("high");
    expect(req.headers.get("TTL")).toBe("30");
    const [jwt, applicationKey] = req.headers
      .get("Authorization")!
      .slice(8)
      .split(", k=");
    expect(applicationKey).toBe(publicKey(key));
    const [header, claims, signature] = jwt.split(".");
    expect(JSON.parse(Buffer.from(claims, "base64url").toString()).aud).toBe(
      new URL(endpoint).origin,
    );
    expect(
      verify(
        "sha256",
        Buffer.from(header + "." + claims),
        {
          key: createPublicKey({ key, format: "jwk" }),
          dsaEncoding: "ieee-p1363",
        },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
    const bytes = Buffer.from(await req.arrayBuffer());
    expect(bytes.readUInt32BE(16)).toBe(4096);
    expect(bytes[20]).toBe(65);
    const salt = bytes.subarray(0, 16),
      sender = bytes.subarray(21, 86);
    const ikm = hkdfSync(
      "sha256",
      ua.computeSecret(sender),
      auth,
      Buffer.concat([Buffer.from("WebPush: info\0"), peer, sender]),
      32,
    );
    const derive = (label: string, n: number) =>
      Buffer.from(
        hkdfSync(
          "sha256",
          ikm,
          salt,
          Buffer.from("Content-Encoding: " + label + "\0"),
          n,
        ),
      );
    const decipher = createDecipheriv(
      "aes-128-gcm",
      derive("aes128gcm", 16),
      derive("nonce", 12),
    );
    decipher.setAuthTag(bytes.subarray(-16));
    const clear = Buffer.concat([
      decipher.update(bytes.subarray(86, -16)),
      decipher.final(),
    ]);
    expect(clear.at(-1)).toBe(2);
    expect(JSON.parse(clear.subarray(0, -1).toString())).toEqual(payload);
  } finally {
    globalThis.fetch = original;
  }
});

test("push delivery only contacts supported browser notification services", () => {
  for (const url of [
    "https://example.com/x",
    "https://web.push.apple.com.example.net/x",
    "http://fcm.googleapis.com/x",
    "https://u@web.push.apple.com/x",
    "https://fcm.googleapis.com:8443/x",
  ]) {
    expect(() => pushEndpoint(url)).toThrow();
  }
});
