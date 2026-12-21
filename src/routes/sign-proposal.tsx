import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { Check, ChevronDown, Download, FileText, Lock, PenLine, ShieldCheck, Type as TypeIcon, Eraser } from "lucide-react";
import type { PortalField, SignatureInput } from "@/legal/lib/firm-offers/portal-signing";

// The page a law firm opens from Peter's proposal email to read and sign it,
// and where Peter countersigns. Replaces Annature (Peter, 2026-12-17).
// 2026-12-21 rebuilt to feel like DocuSign, phone first (Peter: "this is
// showing them how professional we are"): the whole proposal as one scroll
// of pages, a guided Start → Next → Finish button, and a proper finish screen.
export const Route = createFileRoute("/sign-proposal")({
  head: () => ({
    meta: [
      { title: "Review and sign — BOLD" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
      { name: "theme-color", content: "#0b1033" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Dancing+Script:wght@600&display=swap" },
    ],
  }),
  component: SignProposalPage,
});

type Session = {
  party: "firm" | "peter";
  firmName: string;
  signerName: string;
  signerEmail: string;
  startDate: string | null;
  fields: PortalField[];
  consentText: string;
  state: "ready" | "signed" | "waiting" | "closed";
  completed: boolean;
  signedAt: string | null;
};

const BLUE = "#1d33ff";
const NAVY = "#0b1033";

const STYLES = `
.sp{min-height:100vh;min-height:100dvh;background:#eef0f5;color:#111427;font-family:Inter,system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.sp *{box-sizing:border-box}
.sp button{font:inherit;cursor:pointer}
.sp-bar{position:sticky;top:0;z-index:30;background:${NAVY};color:#fff;box-shadow:0 1px 0 #ffffff14,0 6px 20px #0b103333}
.sp-bar-in{max-width:1040px;margin:0 auto;display:flex;align-items:center;gap:12px;padding:10px 16px;min-height:60px}
.sp-logo{width:34px;height:34px;border-radius:99px;flex:none;background:#fff}
.sp-doc{min-width:0;flex:1}
.sp-doc b{display:block;font-size:14px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-.1px}
.sp-doc span{display:flex;align-items:center;gap:5px;font-size:11.5px;color:#aab1d6;margin-top:1px}
.sp-cta{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:10px;background:#ffd23f;color:#111427;font-weight:700;font-size:14px;padding:10px 18px;box-shadow:0 2px 0 #c99b00;transition:transform .12s,filter .12s;white-space:nowrap}
.sp-cta:hover{filter:brightness(1.04)}.sp-cta:active{transform:translateY(1px)}
.sp-cta:disabled{opacity:.6;cursor:default}
.sp-cta.blue{background:${BLUE};color:#fff;box-shadow:0 2px 0 #0f1fb8}
.sp-bar .sp-cta{display:none}
@media(min-width:760px){.sp-bar .sp-cta{display:inline-flex}}
.sp-progress{height:3px;background:#ffffff1a}
.sp-progress i{display:block;height:100%;background:#ffd23f;transition:width .35s ease}

.sp-main{max-width:1040px;margin:0 auto;padding:20px 12px 140px}
@media(min-width:760px){.sp-main{padding:28px 20px 80px}}

.sp-card{background:#fff;border-radius:16px;box-shadow:0 1px 2px #10182814,0 8px 24px -12px #10182826;border:1px solid #e3e6ef}
.sp-intro{display:flex;gap:14px;padding:18px;align-items:flex-start}
@media(min-width:760px){.sp-intro{padding:22px 24px}}
.sp-av{width:44px;height:44px;border-radius:99px;flex:none;display:grid;place-items:center;background:${BLUE};color:#fff;font-weight:700;font-size:16px}
.sp-intro h1{font-size:18px;font-weight:700;letter-spacing:-.3px;margin:0;line-height:1.3}
.sp-intro p{font-size:14px;color:#5b6180;margin:5px 0 0;line-height:1.5}
.sp-start{display:inline-flex;gap:6px;margin-top:10px;font-size:12.5px;color:#5b6180;background:#f3f4f8;border-radius:8px;padding:5px 10px}.sp-start b{color:#111427}
.sp-steps{display:flex;gap:6px;padding:0 18px 18px;flex-wrap:wrap}
@media(min-width:760px){.sp-steps{padding:0 24px 22px}}
.sp-step{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:#7a809e;background:#f3f4f8;border-radius:99px;padding:6px 11px 6px 6px}
.sp-step i{width:20px;height:20px;border-radius:99px;display:grid;place-items:center;background:#fff;border:1px solid #d9dce8;font-style:normal;font-size:11px;font-weight:700}
.sp-step.on{color:#111427;background:#e9ecff}.sp-step.on i{background:${BLUE};border-color:${BLUE};color:#fff}
.sp-step.done{color:#0f7a43;background:#e7f7ee}.sp-step.done i{background:#12a150;border-color:#12a150;color:#fff}

.sp-docwrap{margin-top:16px}
.sp-doc-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 4px 10px}
.sp-doc-head h2{font-size:13px;font-weight:650;color:#5b6180;margin:0;display:flex;align-items:center;gap:7px;text-transform:uppercase;letter-spacing:.05em}
.sp-link{display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:${BLUE};background:none;border:0;padding:6px 4px;text-decoration:none}
.sp-pages{display:flex;flex-direction:column;gap:14px;align-items:center}
.sp-page{position:relative;width:100%;max-width:860px;background:#fff;border-radius:4px;box-shadow:0 1px 3px #10182824,0 10px 30px -14px #10182840;overflow:hidden}
.sp-page canvas{display:block;width:100%;height:auto}
.sp-page .ph{position:absolute;inset:0;display:grid;place-items:center;color:#a0a5bd;font-size:13px;background:linear-gradient(90deg,#f6f7fa 0%,#fbfbfd 50%,#f6f7fa 100%);background-size:200% 100%;animation:sp-sk 1.4s ease-in-out infinite}
.sp-pno{position:absolute;right:10px;bottom:8px;font-size:11px;font-weight:600;color:#8a90ad;background:#ffffffe6;border-radius:6px;padding:2px 7px}
.sp-pill{position:fixed;left:50%;transform:translateX(-50%);top:76px;z-index:20;background:#111427e6;color:#fff;font-size:12px;font-weight:600;border-radius:99px;padding:6px 12px;pointer-events:none;transition:opacity .25s;backdrop-filter:blur(6px)}
@keyframes sp-sk{0%{background-position:100% 0}100%{background-position:-100% 0}}

.sp-sign{margin-top:22px;scroll-margin-top:84px}
.sp-sign-head{padding:20px 18px 6px;display:flex;gap:12px;align-items:flex-start}
@media(min-width:760px){.sp-sign-head{padding:24px 26px 6px}}
.sp-sign-head .ic{width:38px;height:38px;border-radius:11px;background:#e9ecff;color:${BLUE};display:grid;place-items:center;flex:none}
.sp-sign-head h2{margin:0;font-size:18px;font-weight:700;letter-spacing:-.3px}
.sp-sign-head p{margin:3px 0 0;font-size:13.5px;color:#5b6180;line-height:1.45}
.sp-body{padding:14px 18px 20px}
@media(min-width:760px){.sp-body{padding:16px 26px 26px}}
.sp-sec{font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#7a809e;margin:8px 0 10px}
.sp-grid{display:grid;gap:12px}
@media(min-width:640px){.sp-grid{grid-template-columns:1fr 1fr}.sp-grid .wide{grid-column:1/-1}}
.sp-field{position:relative;display:block}
.sp-field input{width:100%;font:inherit;font-size:16px;color:#111427;background:#fbfbfd;border:1.5px solid #dadded;border-radius:12px;padding:22px 14px 8px;outline:none;transition:border-color .15s,box-shadow .15s,background .15s;-webkit-appearance:none}
.sp-field span{position:absolute;left:15px;top:15px;font-size:15px;color:#7a809e;pointer-events:none;transition:all .15s}
.sp-field input:focus,.sp-field input:not(:placeholder-shown){background:#fff}
.sp-field input:focus{border-color:${BLUE};box-shadow:0 0 0 4px #1d33ff1f}
.sp-field input:focus+span,.sp-field input:not(:placeholder-shown)+span{top:7px;font-size:11.5px;font-weight:600;color:#5b6180}
.sp-field.missing input{border-color:#f2b8b5;background:#fffafa}
.sp-field .tick{position:absolute;right:12px;top:50%;transform:translateY(-50%);color:#12a150}
.sp-field em{font-style:normal;font-weight:500;color:#a0a5bd}
.sp-flash{animation:sp-flash 1.1s ease}
@keyframes sp-flash{0%,100%{box-shadow:0 0 0 0 #ffd23f00}30%{box-shadow:0 0 0 6px #ffd23f99}}

.sp-tabs{display:inline-flex;background:#f1f2f7;border-radius:11px;padding:3px;gap:3px;margin-bottom:10px}
.sp-tabs button{display:inline-flex;align-items:center;gap:6px;border:0;background:none;border-radius:8px;padding:7px 13px;font-size:13.5px;font-weight:600;color:#5b6180}
.sp-tabs button.on{background:#fff;color:#111427;box-shadow:0 1px 2px #10182824}
.sp-pad{position:relative;border:1.5px dashed #c5c9dc;border-radius:14px;background:#fff;overflow:hidden}
.sp-pad.inked{border-style:solid;border-color:#b9bfe0}
.sp-pad canvas{display:block;width:100%;height:170px;touch-action:none}
.sp-pad .line{position:absolute;left:22px;right:22px;bottom:38px;border-top:1.5px solid #d6d9e6;pointer-events:none}
.sp-pad .x{position:absolute;left:22px;bottom:42px;font-size:20px;color:#b0b5cc;pointer-events:none;font-weight:300}
.sp-pad .hint{position:absolute;inset:0;display:grid;place-items:center;font-size:14px;color:#a0a5bd;pointer-events:none}
.sp-pad .meta{position:absolute;left:22px;bottom:12px;font-size:11px;color:#a0a5bd;pointer-events:none}
.sp-clear{position:absolute;right:10px;top:10px;display:inline-flex;align-items:center;gap:5px;border:1px solid #e3e6ef;background:#fff;border-radius:8px;padding:5px 9px;font-size:12px;font-weight:600;color:#5b6180}
.sp-typed{font-family:"Dancing Script",cursive;font-size:44px;line-height:1;color:#141a40;padding:44px 22px 52px;min-height:170px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

.sp-consent{display:flex;gap:12px;align-items:flex-start;margin-top:18px;padding:14px;border-radius:12px;background:#f6f7fb;border:1.5px solid transparent;cursor:pointer;font-size:13.5px;line-height:1.5;color:#3b4060}
.sp-consent.missing{border-color:#f2b8b5;background:#fffafa}
.sp-box{width:22px;height:22px;border-radius:7px;border:1.5px solid #b9bfd6;background:#fff;flex:none;display:grid;place-items:center;margin-top:1px;transition:all .15s}
.sp-box.on{background:${BLUE};border-color:${BLUE};color:#fff}
.sp-consent input{position:absolute;opacity:0;pointer-events:none}
.sp-err{margin-top:14px;padding:11px 14px;border-radius:10px;background:#fef3f2;color:#b42318;font-size:13.5px;font-weight:550}
.sp-finish{margin-top:18px;width:100%;padding:16px 18px;font-size:16px;border-radius:12px}
.sp-legal{display:flex;gap:8px;align-items:flex-start;margin-top:14px;font-size:12px;color:#7a809e;line-height:1.5}

.sp-dock{position:fixed;left:0;right:0;bottom:0;z-index:40;background:#ffffffeb;backdrop-filter:blur(12px);border-top:1px solid #e3e6ef;padding:10px 14px calc(10px + env(safe-area-inset-bottom));display:flex;align-items:center;gap:12px}
.sp-dock .txt{flex:1;min-width:0;font-size:12.5px;color:#5b6180;line-height:1.3}
.sp-dock .txt b{display:block;color:#111427;font-size:14px}
.sp-dock .sp-cta{padding:13px 20px;font-size:15px}
@media(min-width:760px){.sp-dock{display:none}}

.sp-done{padding:30px 20px 26px;text-align:center}
@media(min-width:760px){.sp-done{padding:40px 30px 34px}}
.sp-seal{width:76px;height:76px;border-radius:99px;margin:0 auto;display:grid;place-items:center;background:#12a150;color:#fff;box-shadow:0 0 0 10px #12a1501f,0 12px 30px -8px #12a15080;animation:sp-pop .5s cubic-bezier(.2,1.4,.4,1) both}
@keyframes sp-pop{0%{transform:scale(.4);opacity:0}100%{transform:scale(1);opacity:1}}
.sp-done h1{font-size:24px;font-weight:750;letter-spacing:-.5px;margin:20px 0 6px}
.sp-done p{font-size:14.5px;color:#5b6180;margin:0 auto;max-width:440px;line-height:1.55}
.sp-time{max-width:380px;margin:24px auto 0;text-align:left;display:flex;flex-direction:column}
.sp-t{display:flex;gap:12px;position:relative;padding-bottom:16px}
.sp-t:last-child{padding-bottom:0}
.sp-t:not(:last-child)::after{content:"";position:absolute;left:11px;top:24px;bottom:0;width:2px;background:#e3e6ef}
.sp-t.ok:not(:last-child)::after{background:#12a150}
.sp-t i{width:24px;height:24px;border-radius:99px;flex:none;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:700;background:#fff;border:2px solid #d6d9e6;color:#7a809e}
.sp-t.ok i{background:#12a150;border-color:#12a150;color:#fff}
.sp-t.now i{border-color:${BLUE};color:${BLUE}}
.sp-t b{display:block;font-size:14px;font-weight:650}
.sp-t span{font-size:12.5px;color:#7a809e}
.sp-dl{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:24px}
.sp-ghost{display:inline-flex;align-items:center;gap:7px;border:1.5px solid #dadded;background:#fff;border-radius:10px;padding:10px 16px;font-size:14px;font-weight:600;color:#111427}

.sp-foot{display:flex;flex-wrap:wrap;justify-content:center;gap:6px 16px;margin-top:28px;font-size:12px;color:#8a90ad}
.sp-foot span{display:inline-flex;align-items:center;gap:5px}
.sp-msg{padding:28px 22px;text-align:center}
.sp-msg h1{font-size:20px;font-weight:700;margin:14px 0 6px;letter-spacing:-.3px}
.sp-msg p{font-size:14px;color:#5b6180;margin:0;line-height:1.55}
.sp-spin{width:34px;height:34px;border-radius:99px;border:3px solid #dfe2f0;border-top-color:${BLUE};animation:sp-rot .8s linear infinite;margin:0 auto}
@keyframes sp-rot{to{transform:rotate(360deg)}}
`;

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/public/proposal-sign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({ error: "Something went wrong. Please try again." }));
  if (!r.ok || j.error) throw new Error(j.error ?? "Something went wrong. Please try again.");
  return j as T;
}

function pdfUrl(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
}

function download(base64: string, name: string) {
  const a = document.createElement("a");
  a.href = pdfUrl(base64);
  a.download = name;
  a.click();
}

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-AU", { timeZone: "Australia/Sydney", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

function SignProposalPage() {
  const [ref, setRef] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [pdf, setPdf] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);

  const load = useCallback(async (r: string) => {
    setLoading(true);
    setError("");
    try {
      const s = await call<Session>({ ref: r, action: "open" });
      setSession(s);
      const d = await call<{ pdf: string }>({ ref: r, action: "pdf" });
      setPdf((old) => {
        if (old) URL.revokeObjectURL(old);
        return pdfUrl(d.pdf);
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const r = decodeURIComponent(window.location.hash.replace(/^#/, ""));
    setRef(r);
    if (r) void load(r);
    else {
      setError("This signing link is incomplete. Open it again from the email.");
      setLoading(false);
    }
  }, [load]);

  const title = session ? `${session.firmName} — Family Law Marketing Proposal` : "Family Law Marketing Proposal";
  const signing = session?.state === "ready" && !error;

  return (
    <div className="sp">
      <style>{STYLES}</style>
      <header className="sp-bar">
        <div className="sp-bar-in">
          <img src="/media/bold-logo.png" alt="BOLD" className="sp-logo" />
          <div className="sp-doc">
            <b>{title}</b>
            <span><Lock size={11} /> Secure signing by BOLD</span>
          </div>
          {signing && <div id="sp-top-cta" />}
        </div>
        {signing && <div className="sp-progress"><i style={{ width: `${progress}%` }} /></div>}
      </header>
      <main className="sp-main">
        {loading && !session && (
          <div className="sp-card sp-msg"><div className="sp-spin" /><h1>Opening your proposal</h1><p>This takes a few seconds.</p></div>
        )}
        {error && (
          <div className="sp-card sp-msg">
            <FileText size={34} color="#b42318" />
            <h1>We couldn't open this proposal</h1>
            <p>{error} If you need help, reply to Peter's email.</p>
          </div>
        )}
        {session && !error && <Body session={session} pdf={pdf} refValue={ref} onSigned={() => load(ref)} onProgress={setProgress} />}
        <footer className="sp-foot">
          <span><ShieldCheck size={13} /> Encrypted connection</span>
          <span><Lock size={12} /> Every view and signature is recorded</span>
          <span>© BOLD Marketing</span>
        </footer>
      </main>
    </div>
  );
}

function Body({ session, pdf, refValue, onSigned, onProgress }: { session: Session; pdf: string; refValue: string; onSigned: () => void; onProgress: (n: number) => void }) {
  const first = session.signerName.split(" ")[0] || "there";
  if (session.state === "closed")
    return <Message title="This proposal is no longer open for signing">Peter may have sent you a newer version. Check your email, or reply to Peter.</Message>;
  if (session.state === "waiting")
    return <Message title="Not ready to countersign yet">The firm hasn't signed yet. You'll get an email as soon as they do.</Message>;
  if (session.state === "signed")
    return (
      <>
        <Done session={session} refValue={refValue} pdf={pdf} first={first} />
        {pdf && <DocView url={pdf} title="Your proposal" />}
      </>
    );
  return <Signing session={session} pdf={pdf} refValue={refValue} onSigned={onSigned} onProgress={onProgress} first={first} />;
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="sp-card sp-msg">
      <FileText size={34} color="#7a809e" />
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}

// ---------- finished ----------

function Done({ session, refValue, pdf, first }: { session: Session; refValue: string; pdf: string; first: string }) {
  const [busy, setBusy] = useState("");
  const get = async (kind: "signed" | "certificate") => {
    setBusy(kind);
    try {
      const d = await call<{ pdf: string }>({ ref: refValue, action: kind });
      download(d.pdf, `${session.firmName} - ${kind === "signed" ? "signed agreement" : "signing certificate"}.pdf`);
    } finally {
      setBusy("");
    }
  };
  const firm = session.party === "firm";
  return (
    <section className="sp-card sp-done">
      <div className="sp-seal"><Check size={38} strokeWidth={3} /></div>
      <h1>{session.completed ? "All signed. You're done." : `Thanks, ${first}. You've signed.`}</h1>
      <p>
        {session.completed
          ? "Both signatures are in. A signed copy and its signing certificate have been emailed to you."
          : "Peter will countersign, then you'll both get the fully signed copy by email. There's nothing else you need to do."}
      </p>
      <div className="sp-time">
        <div className="sp-t ok"><i><Check size={13} strokeWidth={3} /></i><div><b>Proposal sent</b><span>From Peter at BOLD</span></div></div>
        <div className="sp-t ok"><i><Check size={13} strokeWidth={3} /></i><div><b>{firm ? "You signed" : `${session.firmName} signed`}</b><span>{firm && session.signedAt ? fmtDate(session.signedAt) : "Done"}</span></div></div>
        <div className={`sp-t ${session.completed ? "ok" : "now"}`}><i>{session.completed ? <Check size={13} strokeWidth={3} /> : "3"}</i><div><b>Peter countersigns</b><span>{session.completed ? "Done" : "Usually the same day"}</span></div></div>
        <div className={`sp-t ${session.completed ? "ok" : ""}`}><i>{session.completed ? <Check size={13} strokeWidth={3} /> : "4"}</i><div><b>Signed copy emailed to you</b><span>{session.completed ? "Sent" : "Straight after"}</span></div></div>
      </div>
      <div className="sp-dl">
        {session.completed ? (
          <>
            <button className="sp-cta blue" disabled={!!busy} onClick={() => get("signed")}><Download size={16} />{busy === "signed" ? "Preparing…" : "Download signed agreement"}</button>
            <button className="sp-ghost" disabled={!!busy} onClick={() => get("certificate")}><ShieldCheck size={16} />{busy === "certificate" ? "Preparing…" : "Signing certificate"}</button>
          </>
        ) : (
          pdf && <a className="sp-ghost" href={pdf} download={`${session.firmName} - proposal.pdf`}><Download size={16} /> Download a copy</a>
        )}
      </div>
    </section>
  );
}

// ---------- the document ----------

type PdfDoc = PDFDocumentProxy;

function usePdf(url: string) {
  const [doc, setDoc] = useState<PdfDoc>();
  const [sizes, setSizes] = useState<number[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let destroy: (() => Promise<void>) | undefined;
    void import("pdfjs-dist")
      .then(async (pdfjs) => {
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        const task = pdfjs.getDocument({ url, isEvalSupported: false });
        destroy = () => task.destroy();
        const d = await task.promise;
        // Show the pages straight away sized like page 1, then correct any
        // page that's a different shape.
        const v1 = (await d.getPage(1)).getViewport({ scale: 1 });
        const ratios = Array.from({ length: d.numPages }, () => v1.height / v1.width);
        if (cancelled) return;
        setSizes(ratios); setDoc(d);
        for (let i = 2; i <= d.numPages; i++) {
          const v = (await d.getPage(i)).getViewport({ scale: 1 });
          if (cancelled) return;
          const r = v.height / v.width;
          if (Math.abs(r - ratios[i - 1]!) > 0.01) setSizes((s) => s.map((x, j) => (j === i - 1 ? r : x)));
        }
      })
      .catch(() => { if (!cancelled) setError("The proposal couldn't be shown on this device. Use Download to open it."); });
    return () => { cancelled = true; void destroy?.(); };
  }, [url]);
  return { doc, sizes, error };
}

function DocView({ url, title, onPageSeen }: { url: string; title: string; onPageSeen?: (page: number, total: number) => void }) {
  const { doc, sizes, error } = usePdf(url);
  const [current, setCurrent] = useState(1);
  const [pillOn, setPillOn] = useState(false);
  const hide = useRef<number | undefined>(undefined);
  const seen = (n: number) => {
    setCurrent(n);
    if (window.scrollY < 40) return onPageSeen?.(n, sizes.length);
    setPillOn(true);
    window.clearTimeout(hide.current);
    hide.current = window.setTimeout(() => setPillOn(false), 1200);
    onPageSeen?.(n, sizes.length);
  };
  return (
    <section className="sp-docwrap" aria-label="Proposal document">
      <div className="sp-doc-head">
        <h2><FileText size={14} /> {title}{sizes.length ? ` · ${sizes.length} pages` : ""}</h2>
        <a className="sp-link" href={url} download="BOLD proposal.pdf"><Download size={15} /> Download</a>
      </div>
      {error && <div className="sp-card sp-msg"><p>{error}</p></div>}
      <div className="sp-pages">
        {!doc && !error && [0, 1].map((i) => <div key={i} className="sp-page" style={{ aspectRatio: "1 / 1.414" }}><div className="ph">Loading page…</div></div>)}
        {doc && sizes.map((r, i) => <PdfPage key={i} doc={doc} n={i + 1} ratio={r} total={sizes.length} onSeen={seen} />)}
      </div>
      {doc && <div className="sp-pill" style={{ opacity: pillOn ? 1 : 0 }}>Page {current} of {sizes.length}</div>}
    </section>
  );
}

function PdfPage({ doc, n, ratio, total, onSeen }: { doc: PdfDoc; n: number; ratio: number; total: number; onSeen: (n: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(n <= 2);
  const [width, setWidth] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const seenRef = useRef(onSeen);
  seenRef.current = onSeen;

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver((e) => setWidth(Math.floor(e[0]!.contentRect.width)));
    ro.observe(el);
    const load = new IntersectionObserver((e) => { if (e[0]!.isIntersecting) setNear(true); }, { rootMargin: "800px 0px" });
    load.observe(el);
    const view = new IntersectionObserver((e) => { if (e[0]!.isIntersecting) seenRef.current(n); }, { threshold: 0.45 });
    view.observe(el);
    return () => { ro.disconnect(); load.disconnect(); view.disconnect(); };
  }, [n]);

  // pdf.js refuses two draws on one canvas at once, so each draw waits for the
  // previous (cancelled) one to finish before starting.
  const running = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!near || !width) return;
    let cancelled = false;
    let cancel: (() => void) | undefined;
    const run = running.current.catch(() => {}).then(async () => {
      if (cancelled || !canvas.current) return;
      const p = await doc.getPage(n);
      if (cancelled || !canvas.current) return;
      const viewport = p.getViewport({ scale: width / p.getViewport({ scale: 1 }).width });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const c = canvas.current;
      c.width = Math.floor(viewport.width * dpr);
      c.height = Math.floor(viewport.height * dpr);
      const task = p.render({ canvasContext: c.getContext("2d")!, viewport, transform: [dpr, 0, 0, dpr, 0, 0] });
      cancel = () => task.cancel();
      await task.promise;
      if (!cancelled) setDrawn(true);
    });
    running.current = run.catch(() => {});
    return () => { cancelled = true; cancel?.(); };
  }, [doc, n, near, width]);

  return (
    <div ref={box} className="sp-page" style={{ aspectRatio: `1 / ${ratio}` }}>
      <canvas ref={canvas} role="img" aria-label={`Proposal page ${n} of ${total}`} />
      {!drawn && <div className="ph">Page {n}</div>}
      <span className="sp-pno">{n} / {total}</span>
    </div>
  );
}

// ---------- signing ----------

function Signing({ session, pdf, refValue, onSigned, onProgress, first }: {
  session: Session; pdf: string; refValue: string; onSigned: () => void; onProgress: (n: number) => void; first: string;
}) {
  const inputs = session.fields.filter((f) => f.type === "input");
  const needsSignature = session.fields.some((f) => f.type === "signature");
  const firm = session.party === "firm";
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(inputs.map((f) => [f.key, /full_name$/.test(f.key) ? session.signerName : ""])),
  );
  const [mode, setMode] = useState<"draw" | "type">("type");
  const [typed, setTyped] = useState(session.signerName);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);
  const [readPages, setReadPages] = useState(0);
  const [started, setStarted] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const signRef = useRef<HTMLElement>(null);

  const missingFields = inputs.filter((f) => f.required && !(values[f.key] ?? "").trim());
  const sigDone = !needsSignature || (mode === "type" ? typed.trim().length >= 2 : !!drawn);
  const total = inputs.filter((f) => f.required).length + (needsSignature ? 1 : 0) + 1;
  const done = total - missingFields.length - (sigDone ? 0 : 1) - (consent ? 0 : 1);
  const ready = done === total;
  const reviewed = started || (pageCount > 0 && readPages >= pageCount);

  useEffect(() => { onProgress(started || tried ? Math.round((done / total) * 100) : 0); }, [done, total, started, tried, onProgress]);

  const flash = (el: Element | null) => {
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.remove("sp-flash");
    void (el as HTMLElement).offsetWidth;
    el.classList.add("sp-flash");
    const input = el.querySelector("input");
    if (input && input.type !== "checkbox") window.setTimeout(() => input.focus({ preventScroll: true }), 350);
  };

  const submit = async () => {
    setError("");
    setTried(true);
    const signature: SignatureInput | null = !needsSignature
      ? null
      : mode === "type"
        ? { kind: "typed", text: typed }
        : drawn
          ? { kind: "drawn", png: drawn }
          : null;
    if (!ready) return next();
    setBusy(true);
    try {
      await call({ ref: refValue, action: "sign", values, signature, consent });
      window.scrollTo({ top: 0, behavior: "smooth" });
      onSigned();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** DocuSign-style guide: jump to the next thing still to do. */
  const next = () => {
    setStarted(true);
    const root = signRef.current;
    if (!root) return;
    const field = missingFields[0];
    if (field) return flash(root.querySelector(`[data-key="${CSS.escape(field.key)}"]`));
    if (!sigDone) return flash(root.querySelector("[data-sig]"));
    if (!consent) return flash(root.querySelector("[data-consent]"));
  };

  const action = !started && !tried
    ? { label: "Start", sub: firm ? "Review, fill in your details, sign" : "Check it over, then countersign", run: next }
    : ready
      ? { label: busy ? "Signing…" : "Finish", sub: "Everything's filled in", run: submit }
      : { label: "Next", sub: `${total - done} step${total - done === 1 ? "" : "s"} left`, run: next };

  const topCta = useTopSlot();

  return (
    <>
      <section className="sp-card" aria-label="Introduction">
        <div className="sp-intro">
          <div className="sp-av">P</div>
          <div>
            <h1>{firm ? `Hi ${first}, Peter from BOLD sent you a proposal to sign` : `${session.firmName} has signed. Your turn.`}</h1>
            <p>
              {firm
                ? "Have a read through below. When you're ready, tap Start and we'll guide you through your details and signature. It takes about a minute."
                : "Check it over, then countersign at the bottom."}
            </p>
            {session.startDate && <div className="sp-start">Campaign start date <b>{session.startDate}</b></div>}
          </div>
        </div>
        <div className="sp-steps">
          <span className={`sp-step ${reviewed ? "done" : "on"}`}><i>{reviewed ? <Check size={11} strokeWidth={3} /> : 1}</i>Review</span>
          <span className={`sp-step ${missingFields.length === 0 && inputs.length > 0 ? "done" : started ? "on" : ""}`}><i>{missingFields.length === 0 && inputs.length > 0 ? <Check size={11} strokeWidth={3} /> : 2}</i>Your details</span>
          <span className={`sp-step ${sigDone && consent ? "done" : started && missingFields.length === 0 ? "on" : ""}`}><i>{sigDone && consent ? <Check size={11} strokeWidth={3} /> : 3}</i>Sign</span>
        </div>
      </section>

      {pdf ? <DocView url={pdf} title="Proposal" onPageSeen={(n, t) => { setPageCount(t); setReadPages((p) => Math.max(p, n)); }} /> : (
        <div className="sp-docwrap"><div className="sp-pages"><div className="sp-page" style={{ aspectRatio: "1 / 1.414" }}><div className="ph">Loading the proposal…</div></div></div></div>
      )}

      <section ref={signRef} className="sp-card sp-sign" aria-label={firm ? "Sign the agreement" : "Countersign"}>
        <div className="sp-sign-head">
          <span className="ic"><PenLine size={18} /></span>
          <div>
            <h2>{firm ? "Sign the agreement" : "Countersign"}</h2>
            <p>Signing as <b>{session.signerName}</b> · {session.signerEmail}. Today's date is added for you.</p>
          </div>
        </div>
        <div className="sp-body">
          {inputs.length > 0 && (
            <>
              <div className="sp-sec">Your details</div>
              <div className="sp-grid">
                {inputs.map((f) => {
                  const v = values[f.key] ?? "";
                  const miss = tried && f.required && !v.trim();
                  return (
                    <label key={f.key} data-key={f.key} className={`sp-field${miss ? " missing" : ""}${/address/i.test(f.label) ? " wide" : ""}`}>
                      <input
                        value={v}
                        placeholder=" "
                        maxLength={240}
                        autoComplete={/full_name$/.test(f.key) ? "name" : /address/i.test(f.label) ? "street-address" : /legal name/i.test(f.label) ? "organization" : /position/i.test(f.label) ? "organization-title" : "off"}
                        inputMode={/ABN|ACN/.test(f.label) ? "numeric" : undefined}
                        onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                      />
                      <span>{f.label}{!f.required && <em> (optional)</em>}</span>
                      {v.trim() && <Check className="tick" size={17} strokeWidth={2.6} />}
                    </label>
                  );
                })}
              </div>
            </>
          )}

          {needsSignature && (
            <div data-sig style={{ marginTop: 20, borderRadius: 14 }}>
              <div className="sp-sec">Your signature</div>
              <div className="sp-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={mode === "type"} className={mode === "type" ? "on" : ""} onClick={() => setMode("type")}><TypeIcon size={14} /> Type</button>
                <button type="button" role="tab" aria-selected={mode === "draw"} className={mode === "draw" ? "on" : ""} onClick={() => setMode("draw")}><PenLine size={14} /> Draw</button>
              </div>
              {mode === "draw" ? (
                <SignaturePad onChange={setDrawn} name={session.signerName} />
              ) : (
                <>
                  <label className="sp-field" style={{ marginBottom: 10 }}>
                    <input value={typed} placeholder=" " maxLength={80} autoComplete="name" onChange={(e) => setTyped(e.target.value)} />
                    <span>Type your full name</span>
                  </label>
                  <div className={`sp-pad${typed.trim() ? " inked" : ""}`}>
                    <div className="sp-typed">{typed || "\u00a0"}</div>
                    <div className="line" /><div className="x">×</div>
                    <div className="meta">{session.signerName} · {new Date().toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" })}</div>
                  </div>
                </>
              )}
            </div>
          )}

          <label data-consent className={`sp-consent${tried && !consent ? " missing" : ""}`}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span className={`sp-box${consent ? " on" : ""}`} aria-hidden>{consent && <Check size={14} strokeWidth={3} />}</span>
            <span>{session.consentText}</span>
          </label>

          {error && <div className="sp-err" role="alert">{error}</div>}

          <button type="button" className="sp-cta blue sp-finish" disabled={busy} onClick={submit}>
            {busy ? "Signing…" : ready ? (firm ? "Finish and sign" : "Finish and countersign") : `Finish (${total - done} step${total - done === 1 ? "" : "s"} left)`}
          </button>
          <div className="sp-legal">
            <ShieldCheck size={15} style={{ flex: "none", marginTop: 1 }} />
            <span>Your signature, the time and your device are recorded on a signing certificate. Signing electronically is valid under the Electronic Transactions Act 1999 (Cth).</span>
          </div>
        </div>
      </section>

      {topCta && createPortalSafe(<button type="button" className="sp-cta" disabled={busy} onClick={action.run}>{action.label}{action.label === "Start" && <ChevronDown size={16} />}</button>, topCta)}
      <div className="sp-dock">
        <div className="txt"><b>{!started && !tried ? "Takes about a minute" : ready ? "Ready to sign" : `${done} of ${total} done`}</b>{action.sub}</div>
        <button type="button" className={`sp-cta${ready ? " blue" : ""}`} disabled={busy} onClick={action.run}>{action.label}{action.label === "Start" && <ChevronDown size={16} />}</button>
      </div>
    </>
  );
}

function useTopSlot() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  useEffect(() => { setEl(document.getElementById("sp-top-cta")); }, []);
  return el;
}
const createPortalSafe = (node: ReactNode, el: HTMLElement) => createPortal(node, el);

/** Finger or mouse signature. Exports a trimmed PNG with a transparent background. */
function SignaturePad({ onChange, name }: { onChange: (png: string | null) => void; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [inked, setInked] = useState(false);
  const inkedRef = useRef(false);
  const ratio = useMemo(() => (typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2)), []);

  useEffect(() => {
    const c = canvas.current!;
    let lastWidth = 0;
    const size = () => {
      const w = c.clientWidth;
      // Phones fire resize when the address bar hides; only a real width change clears the pad.
      if (w === lastWidth) return;
      lastWidth = w;
      c.width = w * ratio;
      c.height = 170 * ratio;
      const ctx = c.getContext("2d")!;
      ctx.scale(ratio, ratio);
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#141a40";
      inkedRef.current = false;
      setInked(false);
      onChange(null);
    };
    size();
    window.addEventListener("resize", size);
    return () => window.removeEventListener("resize", size);
  }, [ratio, onChange]);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const exportPng = () => {
    const c = canvas.current!;
    const ctx = c.getContext("2d")!;
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (data[(y * width + x) * 4 + 3]! > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
    if (maxX < 0) return onChange(null);
    const pad = 4;
    const out = document.createElement("canvas");
    out.width = maxX - minX + pad * 2;
    out.height = maxY - minY + pad * 2;
    out.getContext("2d")!.drawImage(c, minX - pad, minY - pad, out.width, out.height, 0, 0, out.width, out.height);
    onChange(out.toDataURL("image/png"));
  };
  const clear = () => {
    const c = canvas.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    inkedRef.current = false;
    setInked(false);
    onChange(null);
  };

  return (
    <div className={`sp-pad${inked ? " inked" : ""}`}>
      <canvas
        ref={canvas}
        aria-label="Signature pad"
        onPointerDown={(e) => {
          drawing.current = true;
          canvas.current!.setPointerCapture(e.pointerId);
          const ctx = canvas.current!.getContext("2d")!;
          const [x, y] = point(e);
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 0.1, y + 0.1);
          ctx.stroke();
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = canvas.current!.getContext("2d")!;
          const [x, y] = point(e);
          ctx.lineTo(x, y);
          ctx.stroke();
          if (!inkedRef.current) { inkedRef.current = true; setInked(true); }
        }}
        onPointerUp={() => {
          drawing.current = false;
          if (inkedRef.current) exportPng();
        }}
      />
      <div className="line" /><div className="x">×</div>
      {!inked && <div className="hint">Sign here with your finger or mouse</div>}
      <div className="meta">{name}</div>
      {inked && <button type="button" className="sp-clear" onClick={clear}><Eraser size={13} /> Clear</button>}
    </div>
  );
}
