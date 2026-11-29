import { Outlet, Link, createRootRoute, HeadContent, Scripts, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { logFrontendError, extractErrorMessage } from "@/utils/log-frontend-error";
import { isDemoClinicPath } from "@/lib/demo-clinic";
import { AuthProvider, DemoAuthProvider } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { GlobalCallLayer } from "@/components/GlobalCallLayer";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { toast } from "sonner";

import appCss from "../styles.css?url";
import htgLogo from "@/assets/htg-logo.png?url";
import { isClientFacingPath, isLegalHost, LEGAL_BRAND, PORTAL_BRAND, portalRedirectUrl } from "@/lib/legal-host";

// Attach Supabase JWT to all server function calls so requireSupabaseAuth middleware passes.
if (typeof window !== "undefined" && !(window as unknown as { __serverFnAuthPatched?: boolean }).__serverFnAuthPatched) {
  (window as unknown as { __serverFnAuthPatched?: boolean }).__serverFnAuthPatched = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : (input as Request).url;
      if (url && url.includes("/_serverFn/")) {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (token) {
          const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
          if (!headers.has("authorization")) headers.set("authorization", `Bearer ${token}`);
          return origFetch(input, { ...init, headers });
        }
      }
    } catch {}
    return origFetch(input, init);
  };
}

function NotFoundComponent() {
  const location = useLocation();
  const navigate = useNavigate();

  if (typeof window !== "undefined" && window.location.pathname === "/_dashboard/sales-call") {
    window.location.replace(`/sales-call${window.location.search}${window.location.hash}`);
  }

  useEffect(() => {
    if (location.pathname !== "/_dashboard/sales-call") return;
    navigate({
      to: "/sales-call",
      search: location.search,
      replace: true,
    });
  }, [location.pathname, location.search, navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">
          Page not found
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "Bold Portal" },
      { name: "description", content: "Bold Portal: the Bold team and partner portal." },
      { name: "author", content: "Lovable" },
      { property: "og:title", content: "Bold Portal" },
      { property: "og:description", content: "Bold Portal: the Bold team and partner portal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:site", content: "@Lovable" },
      { name: "twitter:title", content: "Bold Portal" },
      { name: "twitter:description", content: "Bold Portal: the Bold team and partner portal." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/b3623e69-825b-4ea0-9f1e-954fb164b4b2/id-preview-d5f0506f--1d2b5d82-7b6e-4a9c-9899-a64f78717875.lovable.app-1776646147165.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/b3623e69-825b-4ea0-9f1e-954fb164b4b2/id-preview-d5f0506f--1d2b5d82-7b6e-4a9c-9899-a64f78717875.lovable.app-1776646147165.png" },
    ],
    links: [
      {
        rel: "preconnect",
        href: "https://fonts.googleapis.com",
      },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,500;0,8..60,600;1,8..60,400&display=swap",
      },
      {
        rel: "icon",
        href: PORTAL_BRAND.logo,
        type: "image/jpeg",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

// Staff and partner screens show the Bold Portal icon. Pages clients open from
// a text keep the white-label icon: Hair Transplant Group, or Legal Group on
// boldfamilylaw.com.au.
function useClientBranding() {
  const { pathname } = useLocation();
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) return;
    const client = isClientFacingPath(pathname);
    const want = client ? (isLegalHost() ? LEGAL_BRAND.logo : htgLogo) : PORTAL_BRAND.logo;
    const href = new URL(want, window.location.origin).href;
    if (icon.href !== href) {
      icon.href = want;
      icon.type = want.endsWith(".png") ? "image/png" : "image/jpeg";
    }
  }, [pathname]);
}

// Staff and partner pages on the old addresses move to theboldportal.com.
function usePortalAddress() {
  const { pathname } = useLocation();
  useEffect(() => {
    const target = portalRedirectUrl(window.location);
    if (target) window.location.replace(target);
  }, [pathname]);
}

function RootComponent() {
  useClientBranding();
  usePortalAddress();
  const demo = isDemoClinicPath(useLocation().pathname);
  useEffect(() => {
    // Demo text and actions must never enter the production error log.
    if (typeof window === "undefined" || demo) return;

    // Vite emits this even when an action catches its import error. Never
    // reload automatically: a clinic may have unsaved consultation notes.
    const onPreloadError = () => {
      toast.error("Part of the portal could not load. Reload to get the latest version.", {
        id: "portal-module-load-error",
        duration: Infinity,
        description: "Copy any unsaved notes before reloading, then try your action again.",
        action: { label: "Reload portal", onClick: () => window.location.reload() },
      });
    };

    const onError = (event: ErrorEvent) => {
      const msg = event.message || extractErrorMessage(event.error, "Uncaught error");
      // Filter noisy ResizeObserver / extension warnings
      if (/ResizeObserver loop/i.test(msg)) return;
      void logFrontendError("window.error", `Uncaught browser error: ${msg}`, {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
        stack: event.error instanceof Error ? event.error.stack : null,
      });
    };

    const onRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg = extractErrorMessage(reason, "Unhandled promise rejection");
      void logFrontendError("window.unhandledrejection", `Unhandled promise rejection: ${msg}`, {
        rawReason: reason instanceof Error
          ? { name: reason.name, message: reason.message, stack: reason.stack }
          : (() => { try { return JSON.parse(JSON.stringify(reason)); } catch { return String(reason); } })(),
      });
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("vite:preloadError", onPreloadError);
    };
  }, [demo]);

  if (demo) return <TooltipProvider delayDuration={200}><DemoAuthProvider><Outlet /><Toaster /></DemoAuthProvider></TooltipProvider>;

  return (
    <TooltipProvider delayDuration={200}>
      <AuthProvider>
        <Outlet />
        <GlobalCallLayer />
        <Toaster />
      </AuthProvider>
    </TooltipProvider>
  );
}
