import { inContext } from "./context.server";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { repNames, type Rep } from "./evidence";
import { redact } from "./redact.server";
import { assess, reason } from "./assess.server";
import type { ReviewState } from "./diagnosis";
const reviews = () =>
  (supabaseAdmin as unknown as SupabaseClient).from(
    "sales_director_hair_reviews",
  );
const fingerprint = (source: string) =>
  createHash("sha256").update(source).digest("hex");
const version = 2;
const stale = (stamp: string) => Date.parse(stamp) < Date.now() - 180000;
export async function readReviews(
  repId: string,
  snippets: Map<string, { text: string }>,
) {
  const out = new Map<string, ReviewState>();
  const ids = Array.from(snippets.keys());
  for (let i = 0; i < ids.length; i += 70) {
    const { data, error } = await reviews()
      .select("call_id,lead_id,source_hash,state,updated_at,result")
      .eq("rep_id", repId)
      .eq("version", version)
      .in("call_id", ids.slice(i, i + 70));
    if (error) throw Error("Review history unavailable");
    for (const row of data ?? []) {
      const source = snippets.get(row.call_id)?.text;
      if (
        !source ||
        (row.source_hash && row.source_hash !== fingerprint(source))
      )
        continue;
      const state =
        ["queued", "running"].includes(row.state) && stale(row.updated_at)
          ? "error"
          : row.state;
      out.set(row.call_id, {
        state,
        result: state === "ready" ? inContext(row.result, source) : null,
      });
    }
  }
  return out;
}
const pending: ReviewState = { state: "running", result: null };
const failed: ReviewState = { state: "error", result: null };
type Claim = {
  call_id: string;
  rep_id: string;
  lead_id: string;
  updated_at: string;
};
async function finish(
  job: Claim,
  values: Record<string, unknown>,
): Promise<ReviewState> {
  const { data, error } = await reviews()
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("call_id", job.call_id)
    .eq("rep_id", job.rep_id)
    .eq("lead_id", job.lead_id)
    .eq("state", "running")
    .eq("updated_at", job.updated_at)
    .select("state,result")
    .maybeSingle();
  if (error || !data) return failed;
  return data as ReviewState;
}
async function run(job: Claim, rep?: Rep): Promise<ReviewState> {
  const { detail, fetchCall, repId } = await import("./review.server");
  let stage = "rep";
  try {
    if (!rep) {
      const { data, error } = await supabaseAdmin
        .from("sales_reps")
        .select("name")
        .eq("id", job.rep_id)
        .single();
      if (error) throw Error();
      rep = (Object.keys(repNames) as Rep[]).find(
        (r) => repNames[r] === data.name,
      );
    }
    if (!rep || (await repId("hair", rep)) !== job.rep_id)
      return finish(job, { state: "skipped" });
    stage = "eligibility";
    const d = await detail({ biz: "hair", rep, callId: job.call_id });
    if (d.call.lead !== job.lead_id || d.call.secs <= 120)
      return finish(job, { state: "skipped" });
    stage = "source";
    const [call, person] = await Promise.all([
      fetchCall("hair", rep, job.call_id),
      supabaseAdmin
        .from("meta_leads")
        .select("first_name,last_name")
        .eq("id", job.lead_id)
        .single(),
    ]);
    if (call.lead !== job.lead_id || person.error) throw Error();
    stage = "fingerprint";
    const source_hash = fingerprint(call.transcript);
    stage = "redaction";
    const text = redact(call.transcript, [
      person.data.first_name ?? "",
      person.data.last_name ?? "",
      ...Object.values(repNames),
    ]);
    if (
      text.length > 90000 ||
      text.replaceAll("[private]", "").trim().length < 65
    )
      return finish(job, { state: "skipped", source_hash });
    stage = "analysis";
    const review = await assess(
      text,
      process.env.ANTHROPIC_API_KEY ? undefined : process.env.OPENAI_API_KEY,
      process.env.ANTHROPIC_API_KEY,
    );
    return finish(job, {
      state: "ready",
      version,
      source_hash,
      ...review,
      result: inContext(review.result, call.transcript),
    });
  } catch (e) {
    return finish(job, {
      result: { failure: reason(e, stage) },
      state:
        e instanceof Error &&
        ["Not an eligible sales call", "Excluded service call"].includes(
          e.message,
        )
          ? "skipped"
          : "error",
    });
  }
}
const columns = "call_id,rep_id,lead_id,updated_at";
// The scheduler supplies a short-lived single-use opaque ticket, never a
// user-selected call ID. Do not return any metadata on the public route.
export async function consume(ticket: string) {
  const row = await reviews()
    .select("call_id,attempts")
    .eq("state", "queued")
    .eq("ticket", ticket)
    .gt("updated_at", new Date(Date.now() - 120000).toISOString())
    .maybeSingle();
  if (row.error || !row.data) return;
  const { data, error } = await reviews()
    .update({
      ticket: null,
      state: "running",
      attempts: row.data.attempts + 1,
      updated_at: new Date().toISOString(),
    })
    .eq("ticket", ticket)
    .eq("state", "queued")
    .eq("call_id", row.data.call_id)
    .select(columns)
    .maybeSingle();
  if (!error && data) await run(data);
}
export async function diagnose(rep: Rep, callId: string): Promise<ReviewState> {
  const { fetchCall, detail } = await import("./review.server");
  const d = await detail({ biz: "hair", rep, callId });
  if (d.call.secs <= 120 || !d.hasText)
    return { state: "skipped", result: null };
  const call = await fetchCall("hair", rep, callId);
  const old = await reviews()
    .select("state,result,source_hash,updated_at,version,attempts")
    .eq("call_id", callId)
    .eq("rep_id", call.id)
    .eq("lead_id", call.lead)
    .maybeSingle();
  if (old.error) return failed;
  const row = old.data;
  if (
    row?.state === "ready" &&
    row.version === version &&
    row.source_hash === fingerprint(call.transcript)
  )
    return { state: "ready", result: inContext(row.result, call.transcript) };
  if (row?.state === "running" && !stale(row.updated_at)) return pending;
  const record = {
    call_id: callId,
    lead_id: call.lead,
    rep_id: call.id,
    state: "running",
    ticket: null,
    attempts: (row?.attempts ?? 0) + 1,
    updated_at: new Date().toISOString(),
    version,
    result: null,
    source_hash: null,
  };
  const claim = row
    ? reviews()
        .update(record)
        .eq("call_id", callId)
        .eq("rep_id", call.id)
        .eq("lead_id", call.lead)
        .eq("updated_at", row.updated_at)
    : reviews().insert(record);
  const { data, error } = await claim.select(columns).maybeSingle();
  if (error && error.code !== "23505") return failed;
  if (!data) return pending;
  return run(data, rep);
}
