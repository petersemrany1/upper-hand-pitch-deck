// RFC 8291 (aes128gcm, one short record) and RFC 8292 (VAPID).
import {
  createCipheriv,
  createECDH,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from "node:crypto";

export type Device = { endpoint: string; p256dh: string; auth_key: string };
export type SigningKey = {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
  d: string;
};

export function createSigningKey(): SigningKey {
  return generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  }).privateKey.export({ format: "jwk" }) as SigningKey;
}

export function publicKey(key: SigningKey) {
  return Buffer.concat([
    Buffer.from([4]),
    Buffer.from(key.x, "base64url"),
    Buffer.from(key.y, "base64url"),
  ]).toString("base64url");
}

export function pushEndpoint(value: string) {
  const url = new URL(value);
  const allowed =
    url.hostname === "fcm.googleapis.com" ||
    url.hostname === "web.push.apple.com" ||
    url.hostname.endsWith(".push.apple.com") ||
    url.hostname === "updates.push.services.mozilla.com" ||
    url.hostname.endsWith(".push.services.mozilla.com") ||
    url.hostname.endsWith(".notify.windows.com");
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    !allowed ||
    url.pathname === "/" ||
    value.length > 4096
  )
    throw new Error("Unsupported phone notification service.");
  return url;
}

export function encryptPush(device: Device, message: string) {
  const peer = Buffer.from(device.p256dh, "base64url");
  const auth = Buffer.from(device.auth_key, "base64url");
  if (auth.length !== 16 || peer.length !== 65 || peer[0] !== 4)
    throw new Error("Invalid phone subscription.");
  const ecdh = createECDH("prime256v1");
  const local = ecdh.generateKeys();
  const secret = ecdh.computeSecret(peer);
  const ikm = Buffer.from(
    hkdfSync(
      "sha256",
      secret,
      auth,
      Buffer.concat([Buffer.from("WebPush: info\0"), peer, local]),
      32,
    ),
  );
  const salt = randomBytes(16);
  const cek = hkdfSync(
    "sha256",
    ikm,
    salt,
    Buffer.from("Content-Encoding: aes128gcm\0"),
    16,
  );
  const nonce = hkdfSync(
    "sha256",
    ikm,
    salt,
    Buffer.from("Content-Encoding: nonce\0"),
    12,
  );
  const cipher = createCipheriv(
    "aes-128-gcm",
    Buffer.from(cek),
    Buffer.from(nonce),
  );
  const header = Buffer.alloc(5);
  header.writeUInt32BE(4096);
  header[4] = local.length;
  return Buffer.concat([
    salt,
    header,
    local,
    cipher.update(Buffer.concat([Buffer.from(message), Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

export async function sendPush(
  device: Device,
  key: SigningKey,
  message: object,
  topic: string,
  ttl = 30,
) {
  const endpoint = pushEndpoint(device.endpoint);
  const header = Buffer.from(
    JSON.stringify({ typ: "JWT", alg: "ES256" }),
  ).toString("base64url");
  const claims = Buffer.from(
    JSON.stringify({
      aud: endpoint.origin,
      exp: Math.floor(Date.now() / 1000) + 3600,
      sub: "https://hairtransplantgroup.lovable.app",
    }),
  ).toString("base64url");
  const unsigned = header + "." + claims;
  // workerd rejects a nested Node KeyObject in sign(). Web Crypto accepts the
  // existing VAPID JWK and returns the raw ES256 signature required by Web Push.
  const signer = await crypto.subtle.importKey(
    "jwk",
    key,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = Buffer.from(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signer,
      new TextEncoder().encode(unsigned),
    ),
  ).toString("base64url");
  const response = await fetch(endpoint, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
    headers: {
      Authorization:
        "vapid t=" + unsigned + "." + signature + ", k=" + publicKey(key),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(ttl),
      Urgency: "high",
      Topic: topic,
    },
    body: new Uint8Array(encryptPush(device, JSON.stringify(message))),
  });
  return response.status;
}
