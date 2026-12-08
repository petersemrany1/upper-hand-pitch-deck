// Portal-owned. One read for everything the Activity timeline shows besides
// texts, calls and notes. Each source is optional: if one fails, the rest still show.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/legal/integrations/supabase/auth-middleware";
import { assertFirmPipelineAccess } from "./firm-pipeline-access";
import {
  contractEventItem,
  offerActivityItem,
  offerReminderItem,
  waJobItems,
  watchItems,
  type TimelineItem,
  type WaJobRow,
} from "./firm-timeline";

export const getFirmTimeline = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { applicationId: string }) => z.object({ applicationId: z.string().uuid() }).parse(data))
  .handler(async ({ context, data }): Promise<TimelineItem[]> => {
    await assertFirmPipelineAccess(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const app = data.applicationId;
    const safe = async <T,>(fn: () => Promise<T[]>): Promise<T[]> => {
      try {
        return await fn();
      } catch (e) {
        console.warn("[firm-timeline]", (e as Error).message);
        return [];
      }
    };
    const rows = async <T,>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> => {
      const { data: d, error } = await q;
      if (error) throw new Error(error.message);
      return (d ?? []) as T[];
    };

    const [wa, offers, watch, follow, meetings, portals] = await Promise.all([
      safe(async () => {
        const jobs = await rows<WaJobRow & { sid: string | null }>(
          db
            .from("legal_firm_wa_jobs")
            .select("id,parent_id,phase,status,variant,reason,due_at,submitted_at,approved_at,updated_at,body,sid")
            .eq("application_id", app)
            .order("updated_at", { ascending: false })
            .limit(50),
        );
        // A "send now" WhatsApp is already in the messages; don't show it twice.
        const sids = jobs.map((j) => j.sid).filter(Boolean) as string[];
        const already = sids.length
          ? new Set(
              (
                await rows<{ twilio_sid: string }>(
                  db.from("legal_firm_application_messages").select("twilio_sid").eq("application_id", app).in("twilio_sid", sids),
                )
              ).map((m) => m.twilio_sid),
            )
          : new Set<string>();
        return waJobItems(jobs.filter((j) => !j.sid || !already.has(j.sid)));
      }),
      safe(async () => {
        const list = await rows<{ id: string; revision: number; emailed: string | null; to: string | null; activity: { at: string; kind: string }[] | null }>(
          db
            .from("legal_firm_offers")
            .select("id,revision,emailed:snapshot->>annatureEmailedAt,to:snapshot->details->>signatoryEmail,activity:snapshot->activity")
            .eq("application_id", app),
        );
        const items: TimelineItem[] = [];
        for (const o of list)
          if (o.emailed)
            items.push({ id: "offer-email-" + o.id, at: o.emailed, kind: "contract", title: `Contract emailed for signing${o.to ? " to " + o.to : ""}` });
        const versions = list.length > 1;
        for (const o of list) {
          let drafted = false;
          (o.activity ?? []).forEach((e, i) => {
            // Every edit logs "Draft saved"; only the first one is news.
            if (e?.kind === "Draft saved") {
              if (drafted) return;
              drafted = true;
            }
            const it = e?.at && e?.kind ? offerActivityItem(e, `${o.id}-${i}`) : null;
            if (!it) return;
            // A link made the same moment Annature emailed it is one step, not two.
            if (it.title === "Signing link created" && o.emailed && Math.abs(Date.parse(o.emailed) - Date.parse(it.at)) < 5 * 60_000) return;
            if (versions) it.title = it.title.replace(/^Proposal /, `Proposal v${o.revision} `);
            items.push(it);
          });
        }
        if (list.length) {
          const outbox = await rows<{ id: string; step: string; channel: string; state: string; updated_at: string }>(
            db
              .from("legal_firm_offer_outbox")
              .select("id,step,channel,state,updated_at")
              .in("offer_id", list.map((o) => o.id))
              .eq("state", "submitted"),
          );
          for (const r of outbox) {
            const it = offerReminderItem(r);
            if (it) items.push(it);
          }
        }
        return items;
      }),
      safe(async () =>
        watchItems(
          await rows(
            db.from("legal_firm_watch_links").select("token,label,opened_at,played_at,watched_ms").eq("application_id", app),
          ),
        ),
      ),
      safe(async () => {
        const list = await rows<{ id: string; step: number; status: string; due_at: string; sent_at: string | null }>(
          db.from("legal_firm_booking_follow_ups").select("id,step,status,due_at,sent_at").eq("application_id", app),
        );
        return list.flatMap((r): TimelineItem[] =>
          r.sent_at
            ? [{ id: "follow-" + r.id, at: r.sent_at, kind: "reminder", title: `Booking reminder texted (${r.step} of 2)` }]
            : r.status === "pending" && Date.parse(r.due_at) > Date.now()
              ? [{ id: "follow-" + r.id, at: r.due_at, kind: "scheduled", title: `Booking reminder text scheduled (${r.step} of 2)` }]
              : [],
        );
      }),
      safe(async () => {
        const list = await rows<{ id: string }>(db.from("legal_firm_meetings").select("id").eq("application_id", app));
        if (!list.length) return [];
        const emails = await rows<{ id: string; recipient: string | null; sent_at: string | null }>(
          db
            .from("legal_firm_meeting_emails")
            .select("id,recipient,sent_at")
            .in("meeting_id", list.map((m) => m.id))
            .not("sent_at", "is", null),
        );
        return emails.map((e): TimelineItem => ({
          id: "meet-email-" + e.id,
          at: e.sent_at!,
          kind: "meeting",
          title: `Closer call invite emailed${e.recipient ? " to " + e.recipient : ""}`,
        }));
      }),
      safe(async () => {
        const portal = await rows<{ firm_id: string }>(
          db.from("legal_firm_pipeline_portals").select("firm_id").eq("application_id", app),
        );
        if (!portal.length) return [];
        const contracts = await rows<{ id: string }>(
          db.from("legal_firm_contracts").select("id").in("firm_id", portal.map((p) => p.firm_id)),
        );
        if (!contracts.length) return [];
        const events = await rows<{ id: string; kind: string; detail: { kind?: string } | null; created_at: string }>(
          db
            .from("legal_firm_contract_events")
            .select("id,kind,detail,created_at")
            .in("contract_id", contracts.map((c) => c.id)),
        );
        return events.map(contractEventItem).filter((x): x is TimelineItem => !!x);
      }),
    ]);
    return [...wa, ...offers, ...watch, ...follow, ...meetings, ...portals].sort((a, b) => a.at.localeCompare(b.at));
  });
