import { useEffect, useRef, useState, type ReactNode } from "react";
import { supabase as portal } from "@/integrations/supabase/client";

type Directory = { role: "owner"; firms: [{ id: string; name: string }] };
type Request = { op: string; [key: string]: unknown };
type Transport = (op: string, data?: string) => Promise<string | boolean>;
type Screen = Window & {
  openFirmWorkspace?: (send: Transport, directory: Directory, initialFirm?: string) => Promise<void>;
};
// These two RPCs validate the user and scope every operation to the selected
// workspace. They are outside the generated Legal schema and must not be prefixed.
const server = portal as unknown as {
  rpc: (fn: "prominent_owner_portals" | "prominent_firm_desk",
    args: { p_request: Request }) => Promise<{ data: unknown; status: number; error: unknown }>;
};
async function request(q: Request) {
  const { data, status, error } = await server.rpc(
    q.op.startsWith("owner-") ? "prominent_owner_portals" : "prominent_firm_desk", { p_request: q },
  );
  if (status === 410) return { ended: true };
  if (status === 409) return { changed: true };
  if (error || !data) throw Error("Check your access and try again.");
  return data;
}
type Loaded = { html: string; directory: Directory };

type OwnerTools = { testId: string; open: (id: string) => void };
type WorkspaceProps = {
  children: (tools?: OwnerTools) => ReactNode;
  // A bookmark is only a suggestion. The embedded app checks it against the
  // signed-in owner's current directory before opening a calendar.
  direct?: { firmId: string; navigation: ReactNode };
};
export function OwnerFirmWorkspace({ children, direct }: WorkspaceProps) {
  const [selection, choose] = useState({ revision: 0, id: direct?.firmId ?? "" });
  const [screen, setScreen] = useState<Loaded | "loading" | "admin" | "failed">("loading");
  const [management, manage] = useState(false);
  const [retry, attempt] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    let current = true;
    let principal: string | undefined;
    const { data } = portal.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (principal && session?.user?.id !== principal)) {
        current = false;
        setScreen("failed");
      }
      principal = session?.user?.id;
    });
    async function load() {
      const { data, error, status } = await server.rpc("prominent_firm_desk", { p_request: { op: "directory" } });
      if (!current) return;
      const d = data as Directory | null;
      // Unchanged staff tools for accounts that have no owner grant.
      if (status === 403 || (!error && d?.role && d.role !== "owner")) { setScreen("admin"); return; }
      if (error || d?.role !== "owner" || d.firms?.length !== 1 ||
          !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(d.firms[0].id)) throw Error();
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
      if (current) setScreen({ html, directory: d });
    }
    void load().catch(() => { if (current) setScreen("failed"); });
    return () => { current = false; data.subscription.unsubscribe(); };
  }, [retry]);
  if (screen === "admin") return <>{children()}</>;
  if (screen === "loading") return <p className="p-6" role="status">Opening firms…</p>;
  if (screen === "failed") return <div className="p-6" role="alert">
    Couldn’t open the firm list. <button className="underline" onClick={() => {
      setScreen("loading"); attempt(x => x + 1);
    }}>Retry</button>
    {direct?.navigation}
  </div>;
  async function launch(loaded: Loaded) {
    const child = frame.current?.contentWindow as Screen | null;
    if (!child || child.location.href !== "about:srcdoc" || !child.openFirmWorkspace) throw Error();
    const send: Transport = async (op, payload = "") => {
      if (frame.current?.contentWindow !== child) throw Error("Workspace closed.");
      if (op === "role") return "desk";
      if (op === "ready") return true;
      if (op === "attendancePermission") return "browser";
      if (op === "desk") {
        const result = await request(JSON.parse(payload));
        if (frame.current?.contentWindow !== child) throw Error("Workspace closed.");
        return JSON.stringify(result);
      }
      if (op === "failed") { setScreen("failed"); return false; }
      if (op === "signOut") {
        const { error } = await portal.auth.signOut({ scope: "local" });
        if (error) setScreen("failed");
        else window.location.assign("/login");
        return !error;
      }
      if (op === "privacy") { window.open("/privacy", "_blank", "noopener,noreferrer"); return true; }
      if (op === "help") { window.location.assign("mailto:peter@gobold.com.au?subject=Family%20Law%20Portal%20support"); return true; }
      throw Error("This action isn’t available here.");
    };
    await child.openFirmWorkspace(send, loaded.directory, selection.id);
  }
  return <>
    {direct ? direct.navigation : <div className="mx-auto flex max-w-7xl justify-end px-4 py-2">
      <button className="rounded-lg border bg-card px-4 py-3 text-sm font-semibold"
        onClick={() => manage(!management)}>{management ? "Return to firm portal" : "Firm management"}</button>
    </div>}
    <div hidden={management}>
      <iframe key={selection.revision} title="Family Law Portal" ref={frame} srcDoc={screen.html}
        className="block w-full border-0" style={{height:"max(560px, calc(100dvh - 9rem))"}}
        onLoad={() => void launch(screen).catch(() => setScreen("failed"))} />
    </div>
    {management && children({
      testId:screen.directory.firms[0].id,
      open(id) {
        choose(s => ({ revision: s.revision + 1, id }));
        manage(false);
      },
    })}
  </>;
}
