import { interruption } from "./recovery";
import { coachingRead } from "./moment.server";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import type { Script, ScriptBrief, Line } from "./script";
import { repNames, type Rep } from "./evidence";
import { hear, safeLines } from "./channel.server";
import { analyse } from "./script-coach.server";
const table = () =>
  (db as unknown as SupabaseClient).from("sales_director_scripts");
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export async function summaries(
  rep: string,
  snippets: Map<string, { text: string }>,
  names: Map<string, string>,
) {
  const out = new Map<string, ScriptBrief & { lead: string }>();
  const ids = [...snippets.keys()];
  for (let i = 0; i < ids.length; i += 30) {
    const { data, error } = await table()
      .select("call_id,lead_id,source_hash,state,result,turns")
      .eq("rep_id", rep)
      .in("call_id", ids.slice(i, i + 30));
    if (error) throw Error();
    for (const r of data ?? []) {
      if (
        r.source_hash &&
        r.source_hash !== hash(snippets.get(r.call_id)!.text)
      )
        continue;
      const read =
        r.state === "ready"
          ? coachingRead(r.result, r.turns ?? [], [
              names.get(r.lead_id) ?? "",
              ...Object.values(repNames),
            ])
          : null;
      out.set(r.call_id, {
        lead: r.lead_id,
        state: r.state,
        read,
        pause: interruption(read, r.turns ?? []),
      });
    }
  }
  return out;
}
export async function scriptFor(
  id: string,
  rep: string,
  lead: string,
  text: string,
  name: string,
): Promise<Script> {
  const { data: r, error } = await table()
    .select("source_hash,mode,state,result,turns")
    .eq("rep_id", rep)
    .eq("lead_id", lead)
    .eq("call_id", id)
    .maybeSingle();
  if (!r || r.source_hash !== hash(text))
    return {
      state: error ? "error" : "queued",
      read: null,
      lines: safeLines(text),
      dual: false,
    };
  return {
    state: r.state,
    read:
      r.state === "ready"
        ? coachingRead(r.result, r.turns ?? [], [
            name,
            ...Object.values(repNames),
          ])
        : null,
    lines: r.turns?.length ? r.turns : safeLines(text),
    dual: r.mode === "dual",
  };
}
// A practice-only ticket upgrades an existing redacted review in place.
// It must never start an audio request or hide an existing review on failure.
export async function consumeScript(ticket: string, upgrade = false) {
  const stamp = new Date().toISOString();
  const { data: job } = await table()
    .update({
      state: upgrade ? "ready" : "running",
      ticket: null,
      updated_at: stamp,
    })
    .eq("ticket", ticket)
    .eq("state", upgrade ? "ready" : "queued")
    .gt("updated_at", new Date(Date.now() - 120000).toISOString())
    .select(
      "call_id,rep_id,lead_id,mode,turns,source_hash,seconds,attempts,result,input_tokens,output_tokens",
    )
    .maybeSingle();
  if (
    !job ||
    (upgrade && (!job.result || job.result.practice || !job.turns?.length))
  )
    return;
  const save = async (values: Record<string, unknown>) => {
    if (upgrade && !values.result && !values.failure) return;
    if (upgrade && values.failure)
      values = { failure: "practice_" + values.failure };
    const { error } = await table()
      .update(values)
      .eq("call_id", job.call_id)
      .eq("state", upgrade ? "ready" : "running")
      .eq("updated_at", stamp);
    if (error) throw Error("store");
  };
  let phase = "eligibility";
  try {
    const { detail, fetchCall } = await import("./review.server");
    const { data: staff } = await db
      .from("sales_reps")
      .select("name")
      .eq("id", job.rep_id)
      .single();
    const rep = (Object.keys(repNames) as Rep[]).find(
      (k) => repNames[k] === staff?.name,
    );
    if (!rep) return await save({ state: "skipped" });
    const d = await detail({ biz: "hair", rep, callId: job.call_id }, true);
    if (
      d.call.lead !== job.lead_id ||
      d.call.secs <= 120 ||
      (d.paid && d.booked)
    )
      return await save({ state: "skipped" });
    const [call, person] = await Promise.all([
      fetchCall("hair", rep, job.call_id),
      db
        .from("meta_leads")
        .select("first_name,last_name")
        .eq("id", job.lead_id)
        .single(),
    ]);
    if (call.id !== job.rep_id || call.lead !== job.lead_id || person.error)
      throw Error();
    const source_hash = hash(call.transcript);
    if (upgrade && job.source_hash !== source_hash) return;
    phase = "speech";
    const audio =
      job.turns?.length && job.source_hash === source_hash
        ? { lines: job.turns as Line[], mode: job.mode, seconds: job.seconds }
        : job.attempts > 2 && call.transcript
          ? { lines: safeLines(call.transcript), mode: "saved", seconds: 0 }
          : await hear(call.transcript, call.sid, d.call.outbound);
    if (!upgrade)
      await save({
        source_hash,
        mode: audio.mode,
        seconds: audio.seconds,
        turns: audio.lines,
      });
    if (!audio.lines.length)
      return await save({ state: "error", failure: "no_transcript" });
    phase = "coach";
    const a = await analyse(
      audio.lines,
      [
        person.data.first_name ?? "",
        person.data.last_name ?? "",
        ...Object.values(repNames),
      ],
      !!d.booked,
      !!d.paid,
      d.trail.some((t) => t.at > d.call.at && t.answered && t.secs > 120),
      upgrade ? job.result : undefined,
    );
    if (upgrade) {
      if (!a.read.practice) return await save({ failure: "unverified" });
      const previous = { ...job.result };
      delete previous.daily;
      return await save({
        result: { ...previous, practice: a.read.practice },
        failure: null,
        input_tokens: (job.input_tokens ?? 0) + a.input_tokens,
        output_tokens: (job.output_tokens ?? 0) + a.output_tokens,
        updated_at: new Date().toISOString(),
      });
    }
    await save({
      state: "ready",
      result: a.read,
      turns: a.lines,
      input_tokens: a.input_tokens,
      output_tokens: a.output_tokens,
      failure: null,
      updated_at: new Date().toISOString(),
    });
  } catch (e) {
    const code =
      e instanceof Error &&
      /^(analysis_\d+|bad_anchor|unsafe_result|no_result|store|length)$/.test(
        e.message,
      )
        ? e.message
        : phase;
    await save({
      state: "error",
      failure: code,
      updated_at: new Date().toISOString(),
    });
  }
}
