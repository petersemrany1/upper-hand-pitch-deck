import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createServerFn } from "@tanstack/react-start";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabase } from "@/integrations/supabase/client";
import type { MediaLesson } from "@/lib/training-gate.server";

const openMedia = createServerFn({ method: "POST" })
  .middleware([attachSupabaseAuth, requireSupabaseAuth])
  .inputValidator((slug: MediaLesson) => {
    if (typeof slug !== "string") throw new Error("Invalid lesson.");
    return slug;
  })
  .handler(async ({ data, context }) => {
    const { grantMedia } = await import("@/lib/training-gate.server");
    return grantMedia(context.supabase, data);
  });

export function TrainingResource<T>({ load, children, renew = false }: {
  load: () => Promise<T>; children: (data: T) => ReactNode; renew?: boolean;
}) {
  const [payload, setPayload] = useState<{ data: T } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      if (!active || running) return;
      running = true;
      clearTimeout(timer);
      try {
        const data = await load();
        if (active) {
          setPayload({ data });
          setFailed(false);
          if (renew) timer = setTimeout(refresh, 180_000);
        }
      } catch {
        if (active) { setPayload(null); setFailed(true); }
      } finally { running = false; }
    };
    const focus = () => { if (renew && !document.hidden) void refresh(); };
    const subscription = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        active = false;
        clearTimeout(timer);
        setPayload(null);
        setFailed(true);
      }
    });
    void refresh();
    document.addEventListener("visibilitychange", focus);
    return () => {
      active = false;
      clearTimeout(timer);
      subscription.data.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", focus);
    };
  }, [attempt, load, renew]);
  if (failed) return <div role="alert" className="p-8">
    <p>We couldn’t open this lesson. Check your sign-in and training access.</p>
    <button type="button" className="mt-3 underline" onClick={() => { setFailed(false); retry(n => n + 1); }}>Try again</button>
  </div>;
  if (!payload) return <p role="status" className="p-8">Opening lesson…</p>;
  return <>{children(payload.data)}</>;
}

export function LessonVideo({ slug, children }: {
  slug: MediaLesson; children: (src: string) => ReactNode;
}) {
  const load = useCallback(() => openMedia({ data: slug }), [slug]);
  return <TrainingResource key={slug} load={load} renew>{list => children(list[0])}</TrainingResource>;
}
