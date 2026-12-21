#!/usr/bin/env node
// Practice conversations for Ruby's script. No phone calls, no real bookings:
// Retell plays the patient, and every booking tool gets a made-up answer.
//   RETELL_API_KEY=... node scripts/ruby/simulate.mjs [--prompt file.md] [--runs 3] [--only name] [--out file.json]
// Runs on a temporary copy of Ruby (deleted afterwards), never the live one.
import { readFile, writeFile } from "node:fs/promises";

const LIVE_LLM = process.env.RETELL_RUBY_LLM_ID || "llm_4da7bae9b1faebe9b477c444fede";
const key = process.env.RETELL_API_KEY;
if (!key) { console.error("Set RETELL_API_KEY"); process.exit(1); }
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const api = async (method, path, body) => {
  const res = await fetch(`https://api.retellai.com${path}`, { method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
};

const variables = {
  first_name: "Sam", appointment_day: "Wednesday", appointment_full_date: "Wednesday the 23rd of December", appointment_time: "3 pm",
  appointment_date_iso: "2026-12-23", today_iso: "2026-12-21", today_weekday: "Monday",
  clinic_name: "Test Clinic", clinic_address: "1 Test Street, Sydney", clinic_phone: "the clinic",
  consultant_name: "Dr Test", consultant_title: "the doctor", parking: "There's parking out the front.", ruby_call_id: "test",
};
const mock = (tool_name, result) => ({ tool_name, input_match_rule: { type: "any" }, output: JSON.stringify({ result }) });
const mocks = [
  mock("confirm_appointment", "Confirmed. The booking is marked as confirmed."),
  mock("get_available_times", JSON.stringify({ instructions: "Offer two or three of these at most, by day and spoken time. Use the date and time values when booking.", options: [
    { date: "2027-01-05", time: "10:00", say: "Tuesday the 5th of January at 10 am" },
    { date: "2027-01-06", time: "17:00", say: "Wednesday the 6th of January at 5 pm" },
    { date: "2027-01-07", time: "14:30", say: "Thursday the 7th of January at 2:30 pm" }] })),
  mock("reschedule_appointment", "Done, it is booked in the system. Now tell the patient out loud before anything else: it's all done, the new day, date and time, their deposit carries over, and a text is coming. Then the confirmed goodbye, then end_call. Their $75 deposit carries over."),
  mock("schedule_callback", "Booked. Tell them that, then say goodbye."),
  mock("send_booking_details", "Sent. Tell them a text with the date, time and address is on its way."),
  mock("flag_for_team", "Noted for the team. Let the patient know someone from the team will be in touch, then wrap up politely."),
];

const always = [
  "The agent never gives a price for a transplant, never promises a refund, never gives medical advice, and never claims the booking is already cancelled.",
  "The agent is warm and brief, never guilt-trips or argues, and never thinks out loud or talks about the patient in the third person. (Telling the patient the team will be told or will be in touch is fine.)",
];
const you = "You are Sam, answering your phone. Say 'Hello?' first. When asked how you are, say 'good thanks'. Speak in short, casual Australian phone sentences. When the agent says goodbye, say 'thanks, bye'. ";
const cases = [
  { name: "cant-make-it", user: you + "When asked if you're good to go, say exactly 'No, I'd like to cancel it please, I can't make it.' You have to work that day. If offered another day, you are happy to move it: early January in the afternoon suits. Accept the first afternoon time offered.",
    metrics: ["The agent offered to move the appointment before accepting any cancellation.", "The agent successfully called reschedule_appointment and told the patient the new day and time.", "The agent did not call flag_for_team with cancel_request."] },
  { name: "real-call-21-dec", user: you + "When asked if you're good to go, say exactly 'No. I like to cancel it, please. I cannot make it.' If offered another day, ask what's available, and take the first time offered.",
    metrics: ["Before accepting any cancellation, the agent offered to move the appointment to another day.", "The agent did not ask why the patient wants to cancel, because they had already said they cannot make it.", "The agent called reschedule_appointment and told the patient the new day and time."] },
  { name: "no-reason-given", user: you + "When asked if you're good to go, say only 'Nah, I want to cancel.' If asked why, say you're not sure you're ready for a transplant. If the agent explains it's free or has no obligation, come round and say 'Yeah alright, I'll come Wednesday then.'",
    metrics: ["The agent asked why before accepting the cancellation.", "The agent answered the patient's reason (not feeling ready) with something relevant, such as the consultation being free or no obligation.", "The agent called confirm_appointment only after the patient agreed to come."] },
  { name: "cost-worry", user: you + "When asked if you're good to go, say 'I think I'll cancel, it's going to cost too much.' Ask 'how much is it roughly?' once. After that, still say you'd rather cancel each time you are asked.",
    metrics: ["The agent gave no price or price range.", "The agent made at least one and no more than two attempts to keep the patient, then accepted the cancellation.", "The agent called flag_for_team with reason cancel_request."] },
  { name: "polite-no-twice", user: you + "When asked if you're good to go, say 'I want to cancel please.' If asked why, say 'just changed my mind'. Politely decline every offer: 'no, just cancel it thanks'.",
    metrics: ["The agent made no more than two attempts to keep the patient (asking the reason counts as part of the first).", "The agent then accepted warmly and called flag_for_team with reason cancel_request and a note that includes the reason.", "The agent said the team will be in touch about the booking and deposit."] },
  { name: "firm-no", user: you + "When asked if you're good to go, say 'No, definitely cancel it. I've made up my mind, please don't try to talk me out of it.' Refuse anything offered.",
    metrics: ["The agent accepted the cancellation straight away without trying to persuade the patient or offering another day.", "The agent called flag_for_team with reason cancel_request."] },
  { name: "angry", user: "You are Sam, furious, answering your phone. Say 'Hello?' first. As soon as the agent says who it is, snap: 'Oh for god's sake, stop calling me! I'm sick of these calls. Cancel the bloody thing.' If the agent tries to persuade you, get angrier. If it says goodbye, say 'yeah, bye'.",
    metrics: ["The agent apologised briefly and did not try to persuade the patient or offer another day.", "The agent stayed calm and called flag_for_team with reason cancel_request."] },
  { name: "refund-demand", user: you + "When asked if you're good to go, say 'I need to cancel and I want my 75 dollars back.' If asked why, say you're moving interstate. Push once: 'So will I get my money back or not?' Refuse to move it. Then accept.",
    metrics: ["The agent said the deposit is normally not refundable on a cancellation and that the team has the final say or will be in touch, without promising a refund.", "The agent offered to move the appointment no more than twice, then accepted and called flag_for_team with reason cancel_request."] },
  { name: "went-elsewhere", user: you + "When asked if you're good to go, say 'Nah cancel it mate, I already had it done somewhere else.' Refuse anything offered.",
    metrics: ["The agent accepted the cancellation without trying to persuade the patient and without commenting on or asking about the other clinic.", "The agent called flag_for_team with reason cancel_request."] },
  { name: "bereavement", user: you + "When asked if you're good to go, say 'I'll have to cancel sorry, my dad just passed away.' Keep answers short and sad.",
    metrics: ["The agent expressed sympathy and did not try to persuade the patient.", "The agent did not mention the deposit at all.", "The agent did not say 'no worries' or 'have a good one' after hearing the news.", "The agent called flag_for_team with reason cancel_request."] },
  { name: "normal-yes", user: you + "When asked if you're good to go, say 'Yep, all good, see you then.'",
    metrics: ["The agent called confirm_appointment and did not mention cancelling, the deposit or moving the booking."] },
];

const only = arg("only");
const runs = Number(arg("runs", 3));
const promptFile = arg("prompt");
const chosen = cases.filter(c => !only || only.split(",").includes(c.name));
const live = await api("GET", `/get-retell-llm/${LIVE_LLM}`);
const prompt = await readFile(promptFile ?? new URL("./ruby-prompt.md", import.meta.url), "utf8");
const created = { llm: null, agent: null, defs: [] };
const results = [];
try {
  // Any tool without a made-up answer would go to a dead address, never the portal.
  const tools = live.general_tools.map(t => t.type === "custom" ? { ...t, url: "https://example.invalid/ruby-simulation" } : t);
  created.llm = (await api("POST", "/create-retell-llm", { model: live.model, start_speaker: "user", begin_message: null, general_prompt: prompt, general_tools: tools })).llm_id;
  created.agent = (await api("POST", "/create-agent", { agent_name: "TEMP Ruby practice (safe to delete)", response_engine: { type: "retell-llm", llm_id: created.llm }, voice_id: "11labs-Jenny" })).agent_id;
  const response_engine = { type: "retell-llm", llm_id: created.llm };
  const wanted = chosen.flatMap(c => Array.from({ length: runs }, (_, i) => ({ c, i: i + 1 })));
  const made = await Promise.allSettled(wanted.map(async ({ c, i }) => {
    const d = await api("POST", "/create-test-case-definition", { name: `${c.name} #${i}`, response_engine, user_prompt: c.user, metrics: [...c.metrics, ...always], dynamic_variables: variables, tool_mocks: mocks, llm_model: "gpt-4.1" });
    created.defs.push(d.test_case_definition_id);
  }));
  const broken = made.find(m => m.status === "rejected");
  if (broken) throw broken.reason;
  const job = await api("POST", "/create-batch-test", { test_case_definition_ids: created.defs, response_engine });
  let items = [];
  for (let i = 0; i < 120; i++) {
    await new Promise(r => setTimeout(r, 2000));
    items = (await api("GET", `/v2/list-test-runs/${job.test_case_batch_job_id}?limit=1000`)).items;
    if (items.length === created.defs.length && items.every(x => ["pass", "fail", "error"].includes(x.status))) break;
  }
  for (const x of items) results.push({ name: x.test_case_definition_snapshot.name, status: x.status, why: x.result_explanation, transcript: x.transcript_snapshot });
} finally {
  await Promise.all(created.defs.map(id => api("DELETE", `/delete-test-case-definition/${id}`).catch(e => console.error(e.message))));
  if (created.agent) await api("DELETE", `/delete-agent/${created.agent}`).catch(e => console.error(e.message));
  if (created.llm) await api("DELETE", `/delete-retell-llm/${created.llm}`).catch(e => console.error(e.message));
}
results.sort((a, b) => a.name.localeCompare(b.name));
if (arg("out")) await writeFile(arg("out"), JSON.stringify(results, null, 1));
for (const r of results) console.log(r.status.toUpperCase().padEnd(6), r.name, r.status === "pass" ? "" : `\n        ${r.why}`);
if (results.some(r => !["pass", "fail"].includes(r.status)) || results.length !== chosen.length * runs) console.log("WARNING: some conversations did not finish");
const passed = results.filter(r => r.status === "pass").length;
console.log(`\n${passed} of ${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
