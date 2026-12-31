import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";

const marker = "/storage/v1/object/authenticated/sms-media/";
const pathPattern = /^inbound\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\/(?:MM|SM)[a-f0-9]{32}_[0-9]\.(?:jpg|png|gif|webp)$/i;

// Previously sent attachments keep their existing HTTPS links. For inbound
// private references the current user's session and Storage policies decide
// access. The temporary object URL stays in this component's browser.
export function MmsAttachment({ url, children }: { url: string; children: (src: string) => ReactNode }) {
  const [loaded, setLoaded] = useState<{ url: string; src: string | null }>();
  const privateImage = url.includes(marker);
  const path = privateImage ? url.slice(url.indexOf(marker) + marker.length) : "";
  const valid = /^https:\/\//i.test(url) && (!privateImage || pathPattern.test(path));

  useEffect(() => {
    if (!valid || !privateImage) return;
    let disposed = false;
    let temporary: string | undefined;
    async function load() {
      try {
        const { data, error } = await supabase.storage.from("sms-media").download(path, {}, { cache: "no-store" });
        if (disposed) return;
        if (!error && data && data.size > 0 && data.size <= 5_000_000 &&
          /^image\/(jpeg|png|gif|webp)$/i.test(data.type)) temporary = URL.createObjectURL(data);
      } catch {
        // Render a closed state for expired sessions and denied reads.
      }
      if (!disposed) setLoaded({ url, src: temporary ?? null });
    }
    void load();
    return () => {
      disposed = true;
      if (temporary) URL.revokeObjectURL(temporary);
    };
  }, [url, valid, path, privateImage]);

  if (valid && !privateImage) return children(url);
  if (valid && loaded?.url !== url) return <span className="text-xs" role="status">Loading attachment…</span>;
  if (!valid || !loaded?.src) return <span className="text-xs">Attachment unavailable</span>;
  return children(loaded.src);
}
