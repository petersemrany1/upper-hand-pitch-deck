import { getVisitDepositFn } from "@/legal/lib/firm-portal.functions";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FirmProfileTab } from "./FirmProfileTab";
import { isOwnerEmail } from "@/lib/owner-dashboard";
import { supabase as portal } from "@/integrations/supabase/client";

type Directory = { role: "owner"; firms: [{ id: string; name: string }] };
type Request = { op: string; [key: string]: unknown };
type Transport = (op: string, data?: string) => Promise<string | boolean>;
type Screen = Window & {
  leaveFirmWorkspace?: () => Promise<void>;
  prepareFirmInvitation?: (send: Transport, directory: Directory, firm: string,
    choice?: InviteChoice) => Promise<InviteChoice>;
  openFirmWorkspace?: (send: Transport, directory: Directory, initialFirm?: string, section?: string, profile?: boolean) => Promise<void>;
};
// These two RPCs validate the user and scope every operation to the selected
// workspace. They are outside the generated Legal schema and must not be prefixed.
type Server = {
  rpc: (fn: "prominent_owner_portals" | "prominent_firm_desk",
    args: { p_request: Request }) => Promise<{ data: unknown; status: number; error: unknown }>;
};
async function request(server: Server, q: Request) {
  const { data, status, error } = await server.rpc(
    q.op.startsWith("owner-") ? "prominent_owner_portals" : "prominent_firm_desk", { p_request: q },
  );
  if (status === 410) return { ended: true };
  if (status === 409) return { changed: true };
  if (error || !data) throw Error("Check your access and try again.");
  return data;
}

type Row = { id: string; name: string; active: boolean };
const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
type Section = "Prepare" | "Consults" | "Settings" | "Availability" | "Reports";
export type InviteChoice = {
  firm: string; revision: number; completed: boolean;
  topics: {id: number; name: string}[]; supplied: number[];
};
export type OwnerTools = {
  testId: string; open: (id: string, view?: Section) => void; list: () => Promise<Row[]>;
  onboarding: (firm: string, signal: AbortSignal, choice?: InviteChoice) => Promise<InviteChoice>;
};

// Keep the setup model in the existing workspace, including its field defaults,
// first-login rules and migrations. Do not load the dashboard's full-page UI.
async function inviteAdapter(directory: Directory, firm: string, send: Transport, signal: AbortSignal, choice?: InviteChoice) {
  const entry = await import("./OwnerPortalScreens.jsx?worker&url");
  const url = new URL(entry.default, window.location.origin);
  if (url.origin !== window.location.origin || signal.aborted) throw Error();
  const adapter = document.createElement("iframe");
  adapter.hidden = true;
  adapter.title = "Firm invitation settings";
  adapter.srcdoc = `<!doctype html><html data-workspace="${directory.firms[0].id}"><head>
    <meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    </head><body><script type="module" src="${url.href}"></script></body></html>`;
  let timer = 0;
  try {
    const child = await new Promise<Screen>((resolve, reject) => {
      timer = window.setTimeout(() => reject(Error()), 15000);
      adapter.onload = () => {
        const frame = adapter.contentWindow as Screen | null;
        if (!frame || frame.location.href !== "about:srcdoc" || !frame.prepareFirmInvitation) reject(Error());
        else resolve(frame);
      };
      adapter.onerror = () => reject(Error());
      document.body.appendChild(adapter);
    });
    if (signal.aborted) throw Error();
    const result = await child.prepareFirmInvitation!(send, directory, firm, choice);
    if (result.firm !== firm || signal.aborted) throw Error();
    return result;
  } finally {
    window.clearTimeout(timer);
    adapter.remove();
  }
}
type WorkspaceProps = {
  directoryOnly?: boolean;
  children: (tools?: OwnerTools) => ReactNode;
  direct?: { firmId: string; navigation: ReactNode; back: () => void };
};

// Reuse the dashboard session. A matching email can explain a stale session,
// but only the two server checks can enable the owner's directory or actions.
export function OwnerFirmWorkspace({ children, direct, directoryOnly = false }: WorkspaceProps) {
  const server = portal as unknown as Server;
  const [selected, choose] = useState(direct?.firmId ?? "");
  const [section, setSection] = useState<Section>("Consults");
  const [profileSlot, setProfileSlot] = useState<HTMLElement | null>(null);
  const [screen, setScreen] = useState<Directory | "loading" | "admin" | "renew" | "failed">("loading");
  const [retry, attempt] = useState(0);
  const [html, setHtml] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const generation = useRef(0);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    const rev = ++generation.current;
    let principal: string | undefined;
    const { data } = portal.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (principal && session?.user?.id !== principal)) {
        ++generation.current;
        setHtml("");
        setScreen("failed");
      }
      principal = session?.user?.id;
    });
    async function load() {
      const { data, error, status } = await server.rpc("prominent_firm_desk", {p_request:{op:"directory"}});
      if (rev !== generation.current) return;
      const d = data as Directory | null;
      if (status === 403 || (!error && d?.role && d.role !== "owner")) {
        const {data: identity} = await portal.auth.getUser();
        if (rev === generation.current) {
          setScreen(isOwnerEmail(identity.user?.email) ? "renew" : "admin");
        }
        return;
      }
      if (error || d?.role !== "owner" || d.firms?.length !== 1 || !validId(d.firms[0].id)) throw Error();
      setScreen(d);
    }
    void load().catch(() => { if (rev === generation.current) setScreen("failed"); });
    return () => { ++generation.current; data.subscription.unsubscribe(); };
  }, [retry, server]);

  // Mount the isolated data adapter only for an explicitly selected firm.
  // The native desktop directory stays mounted so its filters survive Back.
  useEffect(() => {
    if (typeof screen === "string" || !selected) return;
    let current = true;
    const d = screen;
    async function loadDetail() {
      // Let Vite build an isolated browser entry from our own JSX. A separate
      // document keeps portal styles and dialogs out of the outer dashboard.
      const [entry, base, css] = await Promise.all([
        import("./OwnerPortalScreens.jsx?worker&url"),
        import("@/styles.css?inline"),
        import("./OwnerPortalScreens.css?inline"),
      ]);
      const url = new URL(entry.default, window.location.origin);
      if (url.origin !== window.location.origin) throw Error();
      const html = `<!doctype html><html lang="en-AU" data-workspace="${d.firms[0].id}"><head>
        <meta charset="utf-8">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; base-uri 'none'; form-action 'none'">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Family Law Portal</title>
        <style>${base.default}\n${css.default}</style></head>
        <body><div id="root"></div><script type="module" src="${url.href}"></script></body></html>`;

      if (current) setHtml(html);
    }
    void loadDetail().catch(() => { if (current) setScreen("failed"); });
    return () => { current = false; };
  }, [screen, selected]);

  async function renew() {
    setClosing(true);
    try {
      const {error} = await portal.auth.signOut({scope:"local"});
      if (error) throw error;
      const here = window.location.pathname + window.location.search;
      window.location.assign("/login?redirect=" + encodeURIComponent(here));
    } catch { setClosing(false); setScreen("failed"); }
  }
  if (screen === "admin") return <>{children()}</>;
  if (screen === "renew") return <div className="mx-auto my-6 max-w-6xl rounded-xl border bg-card p-6">
    <h2 className="text-lg font-semibold">Refresh your BOLD sign-in</h2>
    <p className="my-3 text-sm text-muted-foreground">Your current sign-in doesn’t include owner access. Sign in to BOLD again to open your firms.</p>
    <button type="button" disabled={closing} onClick={() => void renew()} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
      Sign in to BOLD</button>
  </div>;
  if (screen === "loading") return <p className="p-6" role="status">Loading partner firms…</p>;
  if (screen === "failed") return <div className="p-6" role="alert">
    Couldn’t verify access. <button className="underline" onClick={() => {
      setHtml(""); setClosing(false); setScreen("loading"); attempt(x => x + 1);
    }}>Try again</button> {direct?.navigation}
  </div>;
  const testId = screen.firms[0].id;
  async function list() {
    const rev = generation.current;
    const res = await request(server, {op:"owner-list"}) as {role?:string; firms?:Row[]};
    const rows = res.firms;
    if (rev !== generation.current || res.role!=="owner" || !Array.isArray(rows) ||
        !rows.some(f => f.id === testId) || new Set(rows.map(f=>f.id)).size !== rows.length ||
        rows.some(f=>!validId(f.id) || typeof f.name!=="string" || !f.name.trim() || typeof f.active!=="boolean"))
      throw Error("Couldn’t verify the firm directory.");
    return rows;
  }
  async function onboarding(firm: string, signal: AbortSignal, choice?: InviteChoice) {
    const rev = generation.current;
    if (typeof screen === "string" || !validId(firm) || selected || signal.aborted ||
        (choice && choice.firm !== firm)) throw Error();
    const send: Transport = async (op, payload = "") => {
      const q: Request = JSON.parse(payload);
      const prefix = firm === testId ? "" : "owner-";
      const allowed = ["view", "manage", "read", "close", ...(choice ? ["setup"] : [])];
      const closing = q.op === prefix + "close";
      if (op !== "desk" || rev !== generation.current || (signal.aborted && !closing) ||
          (q.op !== "owner-list" && (q.firm !== firm || !allowed.some(name => prefix + name === q.op)))) throw Error();
      // A preference write must never complete a profile or change the calendar.
      if (q.op === prefix + "setup") {
        const setup = (firm === testId ? (q.details as Request)?.setup : q.setup) as Request;
        if (q.command || setup?.completed !== false || setup.revision !== (choice?.revision ?? -1) + 1) throw Error();
      }
      const response = await request(server, q);
      if (rev !== generation.current) throw Error();
      return JSON.stringify(response);
    };
    return inviteAdapter(screen, firm, send, signal, choice);
  }
  function back() {
    setProfileSlot(null); setSection("Consults"); setHtml(""); choose(""); setClosing(false);
    direct?.back();
  }
  async function leave() {
    const child = frame.current?.contentWindow as Screen | null;
    if (!child?.leaveFirmWorkspace) { back(); return; }
    setClosing(true);
    try { await child.leaveFirmWorkspace(); }
    finally { if (frame.current?.contentWindow === child) back(); }
  }
  async function launch(directory: Directory) {
    const rev = generation.current;
    const child = frame.current?.contentWindow as Screen | null;
    if (!child || child.location.href !== "about:srcdoc" || !child.openFirmWorkspace) throw Error();
    const send: Transport = async (op, payload = "") => {
      if (generation.current !== rev || frame.current?.contentWindow !== child) throw Error("Workspace closed.");
      if (op === "profile" && !directoryOnly && validId(selected)) {
        const slot = child.document.getElementById("desktop-firm-profile");
        setProfileSlot(slot);
        return !!slot;
      }
      if (op === "role") return "desk";
      if (op === "ready") return true;
      if (op === "attendancePermission") return "browser";
      if (op === "depositStatus") {
        const data = JSON.parse(payload) as {firmId:string;appointmentId:string};
        if (directoryOnly || !validId(selected) || data.firmId !== selected) throw Error("Check firm access.");
        const receipt = await getVisitDepositFn({data});
        if (generation.current !== rev || frame.current?.contentWindow !== child) throw Error("Workspace closed.");
        return JSON.stringify(receipt);
      }
      if (op === "desk") {
        const result = await request(server, JSON.parse(payload));
        if (generation.current !== rev || frame.current?.contentWindow !== child) throw Error("Workspace closed.");
        return JSON.stringify(result);
      }
      if (op === "failed") { setScreen("failed"); return false; }
      if (op === "directory" || op === "signOut") {
        back();
        return true;
      }
      if (op === "privacy") { window.open("/privacy", "_blank", "noopener,noreferrer"); return true; }
      if (op === "help") { window.location.assign("mailto:peter@gobold.com.au?subject=Family%20Law%20Portal%20support"); return true; }
      throw Error("This action isn’t available here.");
    };

    await child.openFirmWorkspace(send, directory, selected, section, !directoryOnly);
  }
  return <>
    {!direct && <div hidden={!!selected}>
      {children({testId, list, onboarding, open(id, view = "Consults") {
        if (!validId(id)) return;
        setSection(view); choose(id);
      }})}
    </div>}
    {direct ? direct.navigation : selected && <div className="mx-auto flex max-w-7xl items-center px-6 py-3">
      <button type="button" className="rounded-md px-3 py-2 text-sm font-semibold text-primary hover:bg-muted"
        disabled={closing} onClick={() => void leave()}>← All firms</button>
    </div>}
    {!directoryOnly && selected && profileSlot?.isConnected && createPortal(<FirmProfileTab key={selected} firmId={selected} />, profileSlot)}
    {selected && (!html ? <p className="p-6" role="status">Opening firm…</p> :
      <iframe key={selected} title="Partner firm details" ref={frame} srcDoc={html}
        className="block w-full border-0" style={{height:"max(640px, calc(100dvh - 10rem))"}}
        onLoad={e => {
          const target = e.currentTarget;
          void launch(screen).catch(() => { if (frame.current===target) setScreen("failed"); });
        }} />)}
  </>;
}
