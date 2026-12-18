import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { collectPages as pages } from "@/legal/lib/collect-pages";
import { addDays } from "@/legal/lib/reporting-period";
import { sydneyTodayISO } from "@/legal/lib/timezone";
import { anthropic } from "@/legal/lib/ai-analysis.server";
import { callInfo } from "./evidence";
import {
  checkVisit,
  coachFacts,
  issues,
  type Miss,
  type Reason,
} from "./attendance";
import { z } from "zod";

type Sector = "hair" | "legal";
export async function visits(b: Sector, days: number): Promise<Miss[]> {
  const hair = b === "hair",
    today = sydneyTodayISO(),
    start = days ? addDays(today, 1 - days) : "2000-01-01";
  const missed = hair
    ? await pages((a, z) =>
        db
          .from("clinic_appointments")
          .select(
            "id,lead_id,appointment_date,patient_name,expectations_set,outcome,created_at",
          )
          .in("outcome", ["noshow", "no_show"])
          .is("disqualified_at", null)
          .gte("appointment_date", start)
          .lte("appointment_date", today)
          .order("id")
          .range(a, z),
      )
    : (
        await pages((a, z) =>
          db
            .from("legal_firm_appointments")
            .select(
              "id,lead_id,appointment_date,client_name,status,outcome,created_at",
            )
            .is("disqualified_at", null)
            .gte("appointment_date", start)
            .lte("appointment_date", today)
            .order("id")
            .range(a, z),
        )
      )
        .filter(
          (v) =>
            v.status !== "cancelled" &&
            v.outcome !== "disqualified" &&
            (v.status === "no_show" || v.outcome === "noshow"),
        )
        .map((v) => ({
          ...v,
          patient_name: v.client_name,
          expectations_set: null,
        }));
  const ids = [
    ...new Set(missed.map((v) => v.lead_id).filter((id): id is string => !!id)),
  ];
  const result: Miss[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const calls = hair
      ? (
          await pages(
            (a, z) =>
              db
                .from("call_records")
                .select(
                  "id,lead_id,called_at,duration_seconds,duration,recording_url,recording_sid,call_analysis",
                )
                .in("lead_id", batch)
                .order("id")
                .range(a, z),
            100,
          )
        ).map((c) => ({
          ...c,
          created_at: c.called_at,
          duration_seconds: c.duration_seconds ?? c.duration,
          transcript: (c.call_analysis as { transcript?: string } | null)
            ?.transcript,
        }))
      : await pages(
          (a, z) =>
            db
              .from("legal_call_records")
              .select(
                "id,lead_id,created_at,duration_seconds,recording_url,recording_sid,transcript",
              )
              .in("lead_id", batch)
              .order("id")
              .range(a, z),
          100,
        );
    const other = hair
      ? await pages((a, z) =>
          db
            .from("clinic_appointments")
            .select("lead_id,appointment_date,outcome")
            .in("lead_id", batch)
            .is("disqualified_at", null)
            .in("outcome", ["show", "proceeded"])
            .order("id")
            .range(a, z),
        )
      : (
          await pages((a, z) =>
            db
              .from("legal_firm_appointments")
              .select("lead_id,appointment_date,outcome,status")
              .in("lead_id", batch)
              .is("disqualified_at", null)
              .order("id")
              .range(a, z),
          )
        ).filter(
          (x) =>
            x.status !== "cancelled" &&
            (x.status === "showed" ||
              x.outcome === "show" ||
              x.outcome === "signed"),
        );
    for (const v of missed) {
      const lead = v.lead_id,
        day = v.appointment_date;
      if (!lead || !day || !batch.includes(lead)) continue;
      const trail = calls
        .filter((c) => c.lead_id === lead)
        .map((c) => ({
          call: callInfo(c),
          text: typeof c.transcript === "string" ? c.transcript : "",
        }))
        .filter((c) => c.call.date < day);
      const finding = checkVisit(
        day,
        trail.map((c) => ({ ...c.call, text: c.text })),
        v.expectations_set,
      );
      result.push({
        id: v.id,
        day,
        lead,
        name: v.patient_name?.trim() || "Name unavailable",
        finding,
        recovered: other.some(
          (o) =>
            o.lead_id === lead &&
            !!o.appointment_date &&
            o.appointment_date > day,
        ),
        calls: trail
          .map((c) => c.call)
          .filter((c) => c.recorded)
          .sort((a, b) => b.seconds - a.seconds),
      });
    }
  }
  return result.sort(
    (a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name),
  );
}
const advice = z
  .array(
    z.object({
      index: z.number().int(),
      signal: z.string(),
      hypothesis: z.string().trim().min(1).max(240),
      check: z.string().trim().min(1).max(240),
    }),
  )
  .max(30);
export async function askManager(b: Sector, days: number, ids: string[]) {
  const visitList = await visits(b, days);
  const selected = visitList.filter(
    (v) => ids.includes(v.id) && v.finding.reviewed > 0,
  );
  if (!selected.length) return [];
  const cases = selected.map((v, index) => ({
    index,
    ...coachFacts(v.finding),
  }));
  const reply = await anthropic(
    "You are BOLD’s private sales director. Each item is a separate missed consultation. Only anonymised process cues are available, never the recording or full transcript. Review each independently. The sales process is discovery, fit, reason for the consultation, time and location, refundable $75 hold and attendance confirmation. Signals are things to investigate, not proof of failure. Never claim to know why a person missed a visit, who spoke, what a rep failed to do or that a payment was missed. Travel, schedule, doubt or cost mean a possible concern was mentioned. Confirmation or deposit means the transcript did not verify that step. Expectations means the appointment was not marked explained. When nothing supports a reason, state that clearly. No diagnosis, identifying details, legal or medical advice. Return only a JSON array of objects with index (integer), signal (one supplied signal or unclear), hypothesis (one short tentative explanation or unknown), check (one practical question the rep could ask to check that step). Plain Australian English. Each sentence under 18 words.",
    JSON.stringify({ business: b, cases }),
    Math.min(6700, 300 + selected.length * 180),
  );
  const values = advice.parse(
    JSON.parse(reply.replace(/^```(?:json)?\s*|\s*```$/g, "")),
  );
  const seen = new Set<number>();
  return values.flatMap((x) => {
    const item = selected[x.index];
    if (
      !item ||
      seen.has(x.index) ||
      !(x.signal in issues) ||
      !(
        x.signal === "unclear" ||
        item.finding.signals.includes(x.signal as Reason)
      )
    )
      return [];
    seen.add(x.index);
    return [{ id: item.id, hypothesis: x.hypothesis, check: x.check }];
  });
}
