// Portal-owned (not from the Legal app). On the firm drawer: the automatic texts
// for the Calendly setter call — the 5-minute "book a time" text + email after an
// enquiry, the last text + email 2 business days later, and the reminder texts before a booked setter call.
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { dealTime } from "@/legal/lib/firm-deal";
import { listSetterTexts } from "@/legal/lib/firm-meetings.functions";
import { isEnquiryKey, setterTextLabel } from "@/legal/lib/firm-setter-texts";

export function FirmSetterTexts({ applicationId }: { applicationId: string }) {
  const list = useServerFn(listSetterTexts);
  const texts = useQuery({
    queryKey: ["firm-setter-texts", applicationId],
    queryFn: () => list({ data: { applicationId } }),
    refetchInterval: 60_000,
  });
  const rows = texts.data ?? [];
  if (!rows.length) return null;
  // The latest booking's run (moved bookings leave their old run behind), plus the enquiry messages.
  const latestKey = [...rows].reverse().find((r) => !isEnquiryKey(r.event_key))?.event_key;
  const shown = rows.filter((r) => isEnquiryKey(r.event_key) || r.event_key === latestKey);
  return (
    <div className="my-2 rounded-md border border-border p-2">
      <p className="text-xs font-semibold">Setter call texts</p>
      <ol className="mt-1.5 space-y-1">
        {shown.map((r) => (
          <li key={r.id} className="flex items-start gap-2 text-xs" title={r.body ?? undefined}>
            <span
              className={
                "mt-1 h-2 w-2 shrink-0 rounded-full " +
                (r.state === "sent"
                  ? "bg-emerald-500"
                  : r.state === "pending" || r.state === "sending"
                    ? "border border-muted-foreground"
                    : r.state === "failed"
                      ? "bg-destructive"
                      : "bg-muted-foreground/40")
              }
            />
            <span className="w-44 shrink-0">{setterTextLabel(r.kind, r.event_key)}</span>
            <span className="text-muted-foreground">
              {r.state === "sent"
                ? `Sent ${dealTime(r.sent_at ?? r.due_at, r.zone)}`
                : r.state === "pending" || r.state === "sending"
                  ? dealTime(r.due_at, r.zone)
                  : `${r.state === "failed" ? "Failed" : "Not sent"}${r.error ? ` — ${r.error}` : ""}`}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
