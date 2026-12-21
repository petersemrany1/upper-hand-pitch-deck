import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ProposalPdfViewer } from "@/legal/components/firm-offers/ProposalPdfViewer";
// The viewer's toolbar and page sizing live in offer.css under .bold-offer.
import "@/legal/components/firm-offers/offer.css";
import type { PortalField, SignatureInput } from "@/legal/lib/firm-offers/portal-signing";

// The page a law firm opens from Peter's proposal email to read and sign it,
// and where Peter countersigns. Replaces Annature (Peter, 2026-12-17).
export const Route = createFileRoute("/sign-proposal")({
  head: () => ({
    meta: [
      { title: "Review and sign — BOLD" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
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

function SignProposalPage() {
  const [ref, setRef] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [pdf, setPdf] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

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

  return (
    <div className="min-h-screen bg-[#f6f7fb] text-[#1a1a1a]">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3">
          <img src="/media/bold-logo.png" alt="BOLD" className="h-8 w-8 rounded-full" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{session ? `${session.firmName} — Family Law Marketing Proposal` : "BOLD"}</p>
            {session?.startDate && <p className="text-xs text-black/60">Start date: {session.startDate}</p>}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-4 px-4 py-6">
        {loading && <p className="text-sm text-black/60">Loading your proposal…</p>}
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error} If you need help, reply to Peter's email.
          </div>
        )}
        {session && !error && <Body session={session} pdf={pdf} refValue={ref} onSigned={() => load(ref)} />}
      </main>
    </div>
  );
}

function Body({ session, pdf, refValue, onSigned }: { session: Session; pdf: string; refValue: string; onSigned: () => void }) {
  const first = session.signerName.split(" ")[0] || "there";
  if (session.state === "closed")
    return <Notice title="This proposal is no longer open for signing">Peter may have sent you a newer version. Check your email, or reply to Peter.</Notice>;
  if (session.state === "waiting")
    return <Notice title="Not ready to countersign yet">The firm hasn't signed yet. You'll get an email as soon as they do.</Notice>;
  if (session.state === "signed")
    return (
      <>
        <Notice title={session.completed ? "All signed" : `Thanks, ${first}. You've signed.`}>
          {session.completed
            ? "Both signatures are in. A signed copy and its signing certificate have been emailed to you."
            : "Peter will countersign, then you'll both get the fully signed copy by email."}
        </Notice>
        {session.completed && <Downloads refValue={refValue} firmName={session.firmName} />}
        {pdf && <PdfBox url={pdf} signer={session.signerName} />}
      </>
    );
  return (
    <>
      <div className="rounded-lg border border-black/10 bg-white p-4 text-sm">
        <p className="font-semibold">Hi {first},</p>
        <p className="mt-1 text-black/70">
          {session.party === "firm"
            ? "Please read the proposal below. When you're ready, fill in your details and sign at the bottom. It takes about a minute."
            : "The firm has signed. Check it over, then countersign at the bottom."}
        </p>
      </div>
      {pdf ? <PdfBox url={pdf} signer={session.signerName} /> : <p className="text-sm text-black/60">Loading the PDF…</p>}
      <SignForm session={session} refValue={refValue} onSigned={onSigned} />
    </>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-black/10 bg-white p-5">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-black/70">{children}</p>
    </div>
  );
}

function Downloads({ refValue, firmName }: { refValue: string; firmName: string }) {
  const [busy, setBusy] = useState("");
  const get = async (kind: "signed" | "certificate") => {
    setBusy(kind);
    try {
      const d = await call<{ pdf: string }>({ ref: refValue, action: kind });
      download(d.pdf, `${firmName} - ${kind === "signed" ? "signed agreement" : "signing certificate"}.pdf`);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      <button className="rounded-md bg-[#1d33ff] px-4 py-2 text-sm font-semibold text-white" disabled={!!busy} onClick={() => get("signed")}>
        {busy === "signed" ? "Preparing…" : "Download signed agreement"}
      </button>
      <button className="rounded-md border border-black/20 bg-white px-4 py-2 text-sm" disabled={!!busy} onClick={() => get("certificate")}>
        {busy === "certificate" ? "Preparing…" : "Download signing certificate"}
      </button>
    </div>
  );
}

function SignForm({ session, refValue, onSigned }: { session: Session; refValue: string; onSigned: () => void }) {
  const inputs = session.fields.filter((f) => f.type === "input");
  const needsSignature = session.fields.some((f) => f.type === "signature");
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(inputs.map((f) => [f.key, /full_name$/.test(f.key) ? session.signerName : ""])),
  );
  const [mode, setMode] = useState<"draw" | "type">("draw");
  const [typed, setTyped] = useState(session.signerName);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setError("");
    const signature: SignatureInput | null = !needsSignature
      ? null
      : mode === "type"
        ? { kind: "typed", text: typed }
        : drawn
          ? { kind: "drawn", png: drawn }
          : null;
    if (needsSignature && !signature) return setError("Draw your signature in the box, or switch to typing it.");
    setBusy(true);
    try {
      await call({ ref: refValue, action: "sign", values, signature, consent });
      onSigned();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-4 rounded-lg border border-black/10 bg-white p-5">
      <h2 className="text-base font-semibold">{session.party === "firm" ? "Sign the agreement" : "Countersign"}</h2>
      <p className="text-sm text-black/60">
        Signing as {session.signerName} ({session.signerEmail}). Today's date is added automatically.
      </p>
      {inputs.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {inputs.map((f) => (
            <label key={f.key} className="block text-sm">
              <span className="font-medium">
                {f.label}
                {!f.required && <span className="font-normal text-black/50"> (optional)</span>}
              </span>
              <input
                className="mt-1 w-full rounded-md border border-black/20 px-3 py-2"
                value={values[f.key] ?? ""}
                maxLength={240}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
      {needsSignature && (
        <div className="space-y-2">
          <div className="flex gap-2 text-sm">
            {(["draw", "type"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-md px-3 py-1.5 ${mode === m ? "bg-black text-white" : "border border-black/20"}`}
              >
                {m === "draw" ? "Draw signature" : "Type signature"}
              </button>
            ))}
          </div>
          {mode === "draw" ? (
            <SignaturePad onChange={setDrawn} />
          ) : (
            <div>
              <input
                className="w-full rounded-md border border-black/20 px-3 py-2"
                value={typed}
                maxLength={80}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="Type your full name"
              />
              <p className="mt-2 rounded-md border border-dashed border-black/20 px-3 py-3 text-2xl italic">{typed || " "}</p>
            </div>
          )}
        </div>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>{session.consentText}</span>
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={submit}
        className="w-full rounded-md bg-[#1d33ff] px-4 py-3 text-base font-semibold text-white disabled:opacity-60 sm:w-auto"
      >
        {busy ? "Signing…" : session.party === "firm" ? "Sign agreement" : "Countersign"}
      </button>
    </section>
  );
}

/** Finger or mouse signature. Exports a trimmed PNG with a transparent background. */
function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const inked = useRef(false);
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
      c.height = 160 * ratio;
      const ctx = c.getContext("2d")!;
      ctx.scale(ratio, ratio);
      ctx.lineWidth = 2.4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#141a40";
      inked.current = false;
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
    let minX = width,
      minY = height,
      maxX = -1,
      maxY = -1;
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

  return (
    <div>
      <canvas
        ref={canvas}
        className="h-40 w-full touch-none rounded-md border border-dashed border-black/30 bg-white"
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
          inked.current = true;
        }}
        onPointerUp={() => {
          drawing.current = false;
          if (inked.current) exportPng();
        }}
      />
      <div className="mt-1 flex justify-between text-xs text-black/50">
        <span>Sign with your finger or mouse</span>
        <button
          type="button"
          className="underline"
          onClick={() => {
            const c = canvas.current!;
            c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
            inked.current = false;
            onChange(null);
          }}
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/** The proposal PDF, styled the same as on Peter's proposal screen. */
function PdfBox({ url, signer }: { url: string; signer: string }) {
  return (
    <div className="bold-offer">
      <ProposalPdfViewer url={url} signer={signer} />
    </div>
  );
}
