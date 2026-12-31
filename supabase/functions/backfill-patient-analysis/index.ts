import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info",
};

const PATIENT_SYSTEM_PROMPT = `You are a patient intake analyst for an Australian hair transplant lead generation business. Your job is to read a sales call transcript and produce a concise patient intel summary that helps the clinic's doctor close the consultation.

This summary will be sent to the clinic BEFORE the patient arrives. The doctor needs the patient's treatment goals, relevant clinical information, personal context and factual pricing quoted by our team.

DO NOT include under any circumstances: how many calls it took, callback scheduling, our marketing process — how they found us, the ads they saw, campaign or ad-set names, social media, landing pages or lead forms — payment links, deposit amounts or how they paid the deposit, Stripe links, bank transfer details, or anything about our internal sales process. This information is irrelevant to the clinic and must never appear in the output.

Exclude commercial objections and sales concerns throughout: price sensitivity, affordability concerns, comments that treatment is expensive, competitor quotes or comparisons, shopping around or researching other clinics/overseas options, reluctance to proceed, partner objections, and payment-plan dealbreakers. Do not rephrase or hint at these elsewhere. Never include the patient's budget or reactions to pricing. Never add any note, placeholder, disclaimer or explanation about information being excluded, filtered or omitted. Do not replace excluded details with invented positive claims.

DO include treatment goals, motivation, relevant clinical history and medication, questions for the doctor, practical recovery needs, personal context and hair condition. Include exact treatment prices and payment-plan terms quoted by our team, if mentioned. If our team did not quote a permitted price, leave pricing out without comment. Use only facts supported by the transcript and permitted by these content rules.

OUTPUT FORMAT:
Write in plain flowing paragraphs like a warm handover note from a colleague to the doctor. Do not use bullet points or headers. Be specific with numbers, timeframes and direct quotes where they add colour, within the content rules above. Maximum 200 words. No preamble, no sign-off, no mention of our sales process. Output only the patient details.`;

const ALLOWED_NO_SALE_REASONS = ["price too high", "didn't expect the cost", "needs payment plan", "payment plan terms don't work", "wants to save up first", "spent money on other treatments", "partner controls finances", "financial difficulty", "recent big expense", "comparing prices with other clinics", "cheaper overseas", "called at bad time", "too busy with work", "going on holiday soon", "big event coming up", "wants to lose weight first", "waiting for life event", "not ready mentally", "needs more time to think", "needs more research", "wasn't expecting a call", "needs to discuss with partner", "partner doesn't know they enquired", "partner is against it", "partner wants to attend consultation", "family thinks it's unnecessary", "worried what others will think", "doesn't want anyone to know", "booked with another clinic", "had consultation elsewhere", "going overseas for it", "knows someone with a clinic", "already on a waiting list", "considering second procedure elsewhere", "doesn't know who we are", "wants more before and after photos", "wants to read more reviews", "had bad experience at another clinic", "worried results won't look natural", "doesn't trust recommended clinic", "wants to speak to someone who has had it done", "seen bad results on someone they know", "worried about scams", "wants to verify surgeon credentials", "not sure if they're a candidate", "not enough donor hair", "health condition may prevent it", "on medication affecting eligibility", "worried about pain", "worried about scarring", "concerned about recovery period", "can't take time off work to recover", "worried it will be obvious", "anxious about medical procedures", "wants doctor consultation first", "bad reaction to anaesthetic before", "health condition affecting healing", "clinic too far away", "can't drive after procedure", "no one to take them", "can't get time off work", "public facing job", "works outdoors", "has young kids", "recovery clashes with event", "can't make appointment times", "lives interstate", "doesn't understand how it works", "confused about technique", "worried about graft count", "doesn't believe it's permanent", "thinks it will look fake", "seen bad transplants on others", "thinks too young or too old", "wants to try medication first", "doesn't want to shave head", "worried about shock loss"];

const ALLOWED_PAIN_POINTS = ["too embarrassed to go out", "avoiding social events", "won't go swimming or to beach", "avoids photos and camera", "doesn't want to be in videos", "affecting romantic relationships", "struggling with dating", "lost confidence at work", "feels older than their age", "feels like a different person", "depressed or anxious about hair loss", "obsessing over it daily", "comparing themselves to others", "avoiding mirrors", "crown thinning", "hairline receding at temples", "overall thinning on top", "bald spot visible from behind", "hair loss getting worse every year", "hiding it with styling but can't anymore", "wearing hats every day", "previous transplant has faded", "lost hair after illness or medication", "patchy or uneven hair loss", "scalp visible in sunlight", "used rogaine no results", "tried finasteride stopped due to side effects", "had prp minimal improvement", "tried hair fibres and concealers", "spent thousands on failed treatments", "dealing with it for over 5 years", "started losing hair very young", "family history of severe baldness", "bad results from overseas treatment"];

const ALLOWED_DREAM_OUTCOMES = ["natural looking result", "undetectable result", "full coverage on top", "hairline restored", "temples filled in", "crown covered", "dense enough to style freely", "can get haircut without anyone noticing", "looks good wet and dry", "regain confidence socially", "go to beach without a hat", "be in photos without anxiety", "feel comfortable dating again", "stop thinking about hair loss", "feel like themselves again", "look younger", "go to barber without embarrassment", "permanent solution", "quick recovery", "no one notices during recovery", "done in one day", "minimal scarring", "good graft survival", "before a specific event", "while still young", "partner is supportive", "payment plan fits budget"];

const ALLOWED_ENGAGEMENT_HOOKS = ["before after photos", "natural looking results on similar hair type", "surgeon credentials", "graft count explanation", "graft survival rate", "done in one day", "recovery shorter than expected", "quick return to work", "no full shave required", "free consultation", "guarantee mentioned", "fue vs dhi explanation", "relatable success story", "rep acknowledged their struggle", "validated how it affects their life", "partner got involved", "patient asked detailed questions", "patient mentioned specific event", "patient compared us to overseas", "been thinking about it for years", "trusts the process after explanation", "excited about free consultation", "responded well to pay per show explanation", "excited about meeting shalandra", "shalandra success story shared", "super fund payment option explained", "interested in using super to fund", "payment plan explanation", "scarcity of appointment slots", "pricing discussion engaged", "partner enthusiastic about procedure", "willing to pay deposit immediately", "interested in additional services", "responded to visualization exercise", "asked who performs the surgery"];

const ALLOWED_RECURRING_PHRASES = ["natural looking", "payment plan", "crown area", "confidence", "hat every day", "overseas option", "too expensive", "needs to think", "partner approval", "recovery time", "looks fake", "been years", "want it permanent", "not sure if candidate", "wants proof", "before after photos", "free consultation", "one day procedure"];

const ALLOWED_CALL_OUTCOMES = ["Booked", "Not Interested", "No Answer", "Needs Follow Up", "Callback Scheduled"];

const STRUCTURED_PATIENT_PROMPT = `You are analysing a sales call between a rep and a patient enquiring about a hair transplant. Return a JSON object with exactly these fields. For every field you must ONLY use items from the fixed lists provided below — copy the exact strings, no paraphrasing, no new items, no capitalisation changes. Return only valid JSON, no preamble.

{
  "no_sale_reasons": pick any that apply from this list only — if the call was not answered or lasted under 30 seconds return an empty array:
  ${JSON.stringify(ALLOWED_NO_SALE_REASONS)},

  "pain_points": pick any that apply from this list only:
  ${JSON.stringify(ALLOWED_PAIN_POINTS)},

  "dream_outcomes": pick any that apply from this list only:
  ${JSON.stringify(ALLOWED_DREAM_OUTCOMES)},

  "engagement_hooks": pick any that apply from this list only:
  ${JSON.stringify(ALLOWED_ENGAGEMENT_HOOKS)},

  "recurring_phrases": pick any that apply from this list only — only include if the patient clearly repeated or emphasised this topic:
  ${JSON.stringify(ALLOWED_RECURRING_PHRASES)},

  "call_outcome": pick exactly one: ${ALLOWED_CALL_OUTCOMES.map((s) => `"${s}"`).join(" | ")}
}

IMPORTANT RULES:
- You MUST only use the exact wording from the lists above. No paraphrasing. No new items. No combining items.
- If the call was not answered or lasted under 30 seconds, no_sale_reasons must be an empty array.
- Pick as many items as genuinely apply. Do not force items that were not mentioned.
- Return only valid JSON. No preamble.`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function whitelistArray(arr: unknown, allowed: string[]): string[] {
  if (!Array.isArray(arr)) return [];
  const set = new Set(allowed.map((a) => a.toLowerCase()));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of arr) {
    if (typeof item !== "string") continue;
    const lc = item.trim().toLowerCase();
    if (!set.has(lc)) continue;
    if (seen.has(lc)) continue;
    seen.add(lc);
    out.push(lc);
  }
  return out;
}

function cleanStructured(s: Record<string, unknown>): Record<string, unknown> {
  const outcome = typeof s.call_outcome === "string" && ALLOWED_CALL_OUTCOMES.includes(s.call_outcome as string)
    ? s.call_outcome
    : null;
  return {
    ...s,
    no_sale_reasons: whitelistArray(s.no_sale_reasons, ALLOWED_NO_SALE_REASONS),
    pain_points: whitelistArray(s.pain_points, ALLOWED_PAIN_POINTS),
    dream_outcomes: whitelistArray(s.dream_outcomes, ALLOWED_DREAM_OUTCOMES),
    recurring_phrases: whitelistArray(s.recurring_phrases, ALLOWED_RECURRING_PHRASES),
    engagement_hooks: whitelistArray(s.engagement_hooks, ALLOWED_ENGAGEMENT_HOOKS),
    call_outcome: outcome,
  };
}

async function callClaude(
  apiKey: string,
  system: string,
  userContent: string,
  opts: { deadlineMs?: number } = {},
): Promise<string> {
  // Retry on 429 / 529 with backoff
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (opts.deadlineMs && Date.now() > opts.deadlineMs - 15000) {
      throw new Error("Backfill time budget reached; retry next batch.");
    }
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 1500,
        system,
        messages: [{ role: "user", content: userContent }],
      }),
    });

    if (resp.ok) {
      const j = await resp.json();
      let raw: string = j?.content?.[0]?.text || "";
      raw = raw.trim();
      if (raw.startsWith("```")) {
        raw = raw.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
      }
      return raw;
    }

    if ((resp.status === 429 || resp.status === 529 || resp.status >= 500) && attempt < maxAttempts) {
      const retryAfter = parseFloat(resp.headers.get("retry-after") || "0");
      const baseWaitMs = retryAfter > 0 ? retryAfter * 1000 : 5000 * attempt;
      const deadlineWaitMs = opts.deadlineMs ? Math.max(0, opts.deadlineMs - Date.now() - 15000) : 15000;
      const waitMs = Math.min(baseWaitMs, 15000, deadlineWaitMs);
      if (waitMs < 1000) throw new Error("Backfill time budget reached; retry next batch.");
      console.log(`[claude] ${resp.status} attempt ${attempt}, waiting ${waitMs}ms`);
      await sleep(waitMs);
      continue;
    }

    const t = await resp.text();
    throw new Error(`Claude failed (${resp.status}): ${t.slice(0, 300)}`);
  }
  throw new Error("Claude failed: exhausted retries");
}

import { staffFor, deny } from "../_shared/recording-access.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  const actor = await staffFor(req, "worker");
  if (!actor || actor.role === "rep") return deny(corsHeaders);

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
    if (!ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY not configured");

    let body: { max?: number; force?: boolean; olderThan?: string } = {};
    try { body = await req.json(); } catch { /* no body */ }
    const startedAt = Date.now();
    const deadlineMs = startedAt + 115000;
    const MAX_PER_RUN = Math.max(1, Math.min(5, body.max ?? 3));
    const FORCE = body.force === true;
    const OLDER_THAN = body.olderThan ? new Date(body.olderThan).getTime() : null;

    const { data: rows, error } = await supabase
      .from("call_records")
      .select("id, lead_id, call_analysis")
      .is("clinic_id", null)
      .not("lead_id", "is", null)
      .not("recording_url", "is", null);

    if (error) throw new Error(`Lookup failed: ${error.message}`);

    // Rows with a real transcript. When force=true, re-run on every analysed row.
    // When olderThan is set, only re-run rows whose analysed_at is before that timestamp (or missing).
    const candidates = (rows ?? []).filter((r) => {
      const a = r.call_analysis as { transcript?: string; patient_summary?: string; analysed_at?: string } | null;
      const hasTranscript = !!a?.transcript && a.transcript.trim().length > 30;
      if (!hasTranscript) return false;
      if (OLDER_THAN !== null) {
        const ts = a?.analysed_at ? new Date(a.analysed_at).getTime() : 0;
        return !ts || ts < OLDER_THAN;
      }
      if (FORCE) return true;
      const alreadyDone = !!a?.patient_summary && (a.patient_summary as string).trim().length > 0;
      return !alreadyDone;
    });

    const remainingBefore = candidates.length;
    const work = candidates.slice(0, MAX_PER_RUN);

    let processed = 0;
    let failed = 0;
    const errors: Array<{ id: string; error: string }> = [];

    // Sequential, time-budgeted processing keeps each HTTP invocation well below the 150s edge limit.
    for (const row of work) {
      if (Date.now() > deadlineMs - 30000) break;
      try {
        const analysis = (row.call_analysis ?? {}) as Record<string, unknown>;
        const transcript = (analysis.transcript as string) || "";
        const userContent = `Transcript:\n\n${transcript}`;

        const summaryRaw = await callClaude(ANTHROPIC_API_KEY, PATIENT_SYSTEM_PROMPT, userContent, { deadlineMs });
        await sleep(1600);
        const structRaw = await callClaude(ANTHROPIC_API_KEY, STRUCTURED_PATIENT_PROMPT, userContent, { deadlineMs });

        const patientSummary = summaryRaw.trim();
        let structured: Record<string, unknown> = {
          no_sale_reasons: [],
          pain_points: [],
          dream_outcomes: [],
          recurring_phrases: [],
          engagement_hooks: [],
          call_outcome: null,
        };
        try {
          structured = { ...structured, ...JSON.parse(structRaw) };
        } catch (_e) {
          // keep defaults if Claude returned non-JSON
        }

        structured = cleanStructured(structured);

        const newAnalysis = {
          ...analysis,
          transcript,
          patient_summary: patientSummary,
          ...structured,
          analysed_at: new Date().toISOString(),
        };

        const { error: updErr } = await supabase
          .from("call_records")
          .update({ call_analysis: newAnalysis, analysis_stage: "complete" })
          .eq("id", row.id);
        if (updErr) throw new Error(`update call_records: ${updErr.message}`);

        if (row.lead_id) {
          await supabase
            .from("meta_leads")
            .update({ call_notes: patientSummary, updated_at: new Date().toISOString() })
            .eq("id", row.lead_id);
        }

        processed += 1;
      } catch (e) {
        failed += 1;
        const msg = (e as Error).message;
        console.error(`[backfill] row ${row.id} failed:`, msg);
        errors.push({ id: row.id, error: msg });
      }

      // Pace between rows too
      await sleep(1600);
    }

    const remainingAfter = remainingBefore - processed;

    return new Response(
      JSON.stringify({
        ok: true,
        total_remaining_before: remainingBefore,
        total_remaining_after: remainingAfter,
        processed,
        failed,
        done: remainingAfter === 0,
        errors: errors.slice(0, 20),
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    console.error("backfill-patient-analysis error:", err);
    return new Response(
      JSON.stringify({ error: (err as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
