import { createFileRoute } from "@tanstack/react-router";
import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

// Sealed firm-password transfer from the old Legal app (one-off, safe to repeat).
// 1. Make a one-time key pair + nonce; publish only the public key (3 minutes).
// 2. Ask the old app for its law-firm logins' password hashes. It confirms the
//    nonce with this app's own website, then seals them with the public key.
// 3. Open them here (private key never leaves this request) and give each
//    firm login that has never signed in here its existing password.
// No password data is logged or returned.
const OLD_APP = "https://family-law-floater.lovable.app/api/public/firm-password-export";
const BCRYPT = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

export const Route = createFileRoute("/api/public/legal-cron/import-firm-passwords")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rejection = await authenticateCronRequest(request);
        if (rejection) return rejection;
        const crypto = await import("node:crypto");
        const { supabaseAdmin: legalDb } = await import("@/legal/integrations/supabase/client.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 3072 });
        const nonce = crypto.randomBytes(32).toString("hex");
        const setting = {
          key: "firm_password_transfer",
          value: {
            nonce,
            public_key: publicKey.export({ type: "spki", format: "pem" }).toString(),
            expires_at: new Date(Date.now() + 3 * 60_000).toISOString(),
          },
        };
        const { error: saveErr } = await legalDb.from("app_settings").upsert(setting, { onConflict: "key" });
        if (saveErr) return Response.json({ error: `Could not start transfer: ${saveErr.message}` }, { status: 500 });
        const clear = () => legalDb.from("app_settings").delete().eq("key", "firm_password_transfer");
        try {
          const res = await fetch(`${OLD_APP}?nonce=${nonce}`, { signal: AbortSignal.timeout(30000) });
          if (!res.ok) return Response.json({ error: `Old app answered HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` }, { status: 502 });
          const sealed = (await res.json()) as { key: string; iv: string; tag: string; data: string };
          const aesKey = crypto.privateDecrypt(
            { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
            Buffer.from(sealed.key, "base64"),
          );
          const decipher = crypto.createDecipheriv("aes-256-gcm", aesKey, Buffer.from(sealed.iv, "base64"));
          decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
          const plain = Buffer.concat([decipher.update(Buffer.from(sealed.data, "base64")), decipher.final()]).toString("utf8");
          const rows = JSON.parse(plain) as { email: string; password_hash: string }[];

          // Every login in this app, by email.
          const byEmail = new Map<string, { id: string; meta: Record<string, unknown>; signedIn: boolean }>();
          for (let page = 1; ; page++) {
            const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
            if (error) throw new Error(error.message);
            for (const u of data.users)
              if (u.email)
                byEmail.set(u.email.trim().toLowerCase(), {
                  id: u.id,
                  meta: (u.user_metadata ?? {}) as Record<string, unknown>,
                  signedIn: !!u.last_sign_in_at,
                });
            if (data.users.length < 1000) break;
          }
          const mask = (e: string) => `${e.slice(0, 2)}…@${e.split("@")[1] ?? ""}`;
          let updated = 0;
          const skipped: { email: string; reason: string }[] = [];
          for (const r of rows) {
            const email = (r.email ?? "").trim().toLowerCase();
            const u = byEmail.get(email);
            if (!u) skipped.push({ email: mask(email), reason: "no login in this app" });
            else if (u.meta.legal_firm_login !== true) skipped.push({ email: mask(email), reason: "not a migrated firm login" });
            else if (u.signedIn) skipped.push({ email: mask(email), reason: "already signed in here (kept their password)" });
            else if (!BCRYPT.test(r.password_hash ?? "")) skipped.push({ email: mask(email), reason: "no usable password in old app" });
            else {
              const { error } = await supabaseAdmin.auth.admin.updateUserById(u.id, { password_hash: r.password_hash });
              if (error) skipped.push({ email: mask(email), reason: `update failed: ${error.message}` });
              else updated++;
            }
          }
          return Response.json({ received: rows.length, updated, skipped });
        } catch (e) {
          return Response.json({ error: (e as Error).message }, { status: 500 });
        } finally {
          await clear();
        }
      },
    },
  },
});
