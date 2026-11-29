// One-off sealed transfers from the old Legal app (see
// api.public.legal-cron.import-firm-passwords.ts for the full description):
// publish a one-time public key for 3 minutes, ask the old app's export URL,
// which confirms the nonce with this app's own website and seals its answer
// with that key, then open it here. The private key never leaves this call.
export async function fetchSealedFromOldApp<T>(exportUrl: string): Promise<T> {
  const crypto = await import("node:crypto");
  const { supabaseAdmin: legalDb } = await import("@/legal/integrations/supabase/client.server");
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 3072 });
  const nonce = crypto.randomBytes(32).toString("hex");
  const { error } = await legalDb.from("app_settings").upsert(
    {
      key: "firm_password_transfer",
      value: {
        nonce,
        public_key: publicKey.export({ type: "spki", format: "pem" }).toString(),
        expires_at: new Date(Date.now() + 3 * 60_000).toISOString(),
      },
    },
    { onConflict: "key" },
  );
  if (error) throw new Error(`Could not start transfer: ${error.message}`);
  try {
    const res = await fetch(`${exportUrl}?nonce=${nonce}`, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`Old app answered HTTP ${res.status}`);
    const sealed = (await res.json()) as { key: string; iv: string; tag: string; data: string };
    const aesKey = crypto.privateDecrypt(
      { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
      Buffer.from(sealed.key, "base64"),
    );
    const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey, Buffer.from(sealed.iv, "base64"));
    decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(sealed.data, "base64")), decipher.final()]);
    return JSON.parse(plain.toString("utf8")) as T;
  } finally {
    await legalDb.from("app_settings").delete().eq("key", "firm_password_transfer");
  }
}
