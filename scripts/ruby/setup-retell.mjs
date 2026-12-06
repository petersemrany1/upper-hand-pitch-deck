#!/usr/bin/env node
// Creates or updates Ruby (the AI confirmation caller) in Retell.
//   RETELL_API_KEY=... APP_URL=https://<portal domain> node scripts/ruby/setup-retell.mjs
// Optional: RETELL_RUBY_LLM_ID / RETELL_RUBY_AGENT_ID to update in place,
// RETELL_VOICE_ID to pick a voice, RUBY_MODEL (default claude-5.5-sonnet).
// Prints the ids to save as RETELL_RUBY_AGENT_ID in the app's secrets.
import { readFile } from "node:fs/promises";

const key = process.env.RETELL_API_KEY;
const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");
if (!key || !appUrl) { console.error("Set RETELL_API_KEY and APP_URL"); process.exit(1); }
const api = async (method, path, body) => {
  const res = await fetch(`https://api.retellai.com${path}`, { method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
};

const prompt = await readFile(new URL("./ruby-prompt.md", import.meta.url), "utf8");
const toolUrl = `${appUrl}/api/public/hooks/retell-tools`;
const tool = (name, description, parameters, extra = {}) => ({ type: "custom", name, description, url: toolUrl, parameters, timeout_ms: 20000, speak_after_execution: true, ...extra });
const llmBody = {
  model: process.env.RUBY_MODEL || "claude-5.5-sonnet",
  // The patient says hello first; Ruby's opening lines are in the prompt.
  start_speaker: "user",
  begin_message: null,
  general_prompt: prompt,
  general_tools: [
    {
      type: "end_call", name: "end_call",
      description: "Hang up the call. Whatever you pass as the spoken message is said out loud right before hanging up, so it must be the WHOLE closing, never just \"Bye!\".",
      // Peter (2026-12-06): she kept ending on "Locking that in now. Bye!". The hang-up line itself now carries the full goodbye.
      speak_during_execution: true,
      execution_message_description: "The complete closing, said in full. If the booking was confirmed or moved: say the outcome then the goodbye, e.g. \"All done, you're booked in for Thursday the 10th of December at 11 am, your deposit carries over and a text is on its way. Okay great, thanks for that. We look forward to seeing you on Thursday. Have a good one. Bye!\" (for a plain confirm: \"Okay great, thanks for that. We look forward to seeing you on Tuesday. Have a good one. Bye!\"). Any other ending: \"Okay, thanks for taking my call. Have a good one. Bye!\" Never just \"Bye!\".",
    },

    tool("confirm_appointment", "Mark the booking as confirmed. Call this as soon as the patient clearly says they're coming.", { type: "object", properties: {} }),
    tool("get_available_times", "Look up open consultation times at the patient's clinic. Optionally limit to a date range.", {
      type: "object",
      properties: {
        from_date: { type: "string", description: "First date to search, YYYY-MM-DD. Defaults to tomorrow." },
        to_date: { type: "string", description: "Last date to search, YYYY-MM-DD. Defaults to two weeks after from_date." },
      },
    }, { speak_during_execution: true, execution_message_description: "Say you're just checking the calendar, in a few words." }),
    tool("reschedule_appointment", "Move the booking to a time the patient agreed to. Only use a date and time returned by get_available_times.", {
      type: "object",
      properties: {
        date: { type: "string", description: "YYYY-MM-DD from get_available_times" },
        time: { type: "string", description: "HH:MM (24 hour) from get_available_times" },
      },
      required: ["date", "time"],
    }, { speak_during_execution: true, execution_message_description: "Say you're locking that in now, in a few words." }),
    tool("schedule_callback", "Book a call back at the time the patient asked for (they're busy now). Times are the clinic's local time.", {
      type: "object",
      properties: {
        date: { type: "string", description: "YYYY-MM-DD (work it out from today's date)" },
        time: { type: "string", description: "HH:MM, 24 hour, e.g. 17:00 for 5pm" },
        note: { type: "string", description: "Optional short note, e.g. 'at work until 5'" },
      },
      required: ["date", "time"],
    }),
    tool("send_booking_details", "Re-send the patient a text with their booking date, time, who they're seeing and the clinic address. Only when they ask for the details or address by text.", { type: "object", properties: {} }),
    tool("flag_for_team", "Hand the booking to a human team member (cancel request, wants a person, wrong number, or anything unresolved).", {
      type: "object",
      properties: {
        reason: { type: "string", enum: ["cancel_request", "wants_person", "wrong_number", "follow_up"] },
        note: { type: "string", description: "One short sentence for the team: what the patient said or needs." },
      },
      required: ["reason", "note"],
    }),
  ],
};

let llmId = process.env.RETELL_RUBY_LLM_ID;
if (llmId) await api("PATCH", `/update-retell-llm/${llmId}`, llmBody);
else llmId = (await api("POST", "/create-retell-llm", llmBody)).llm_id;
console.log("LLM:", llmId);

let voiceId = process.env.RETELL_VOICE_ID;
if (!voiceId) {
  const voices = await api("GET", "/list-voices");
  const aussie = voices.filter(v => v.provider === "elevenlabs" && /austral/i.test(v.accent || "") && /female/i.test(v.gender || ""));
  console.log("Australian female ElevenLabs voices:", aussie.map(v => `${v.voice_id} (${v.voice_name})`).join(", ") || "none found");
  voiceId = aussie[0]?.voice_id;
  if (!voiceId) throw new Error("No Australian female voice found; set RETELL_VOICE_ID");
}

const agentBody = {
  agent_name: "Ruby – Hair confirmation calls",
  response_engine: { type: "retell-llm", llm_id: llmId },
  voice_id: voiceId,
  // Keep the Australian accent steady: ElevenLabs' highest-stability model, low variation.
  voice_model: "eleven_multilingual_v2",
  voice_temperature: 0.4,
  language: "en-AU",
  webhook_url: `${appUrl}/api/public/hooks/retell-events`,
  webhook_events: ["call_started", "call_ended", "call_analyzed"],
  max_call_duration_ms: 6 * 60 * 1000,
  end_call_after_silence_ms: 20000,
  // Peter (2026-12-06): the automatic "uh-huh" sounded the same each time and came across condescending.
  enable_backchannel: false,
  // Line noise right after "hello" was cutting off her first words and restarting them.
  // Peter (2026-12-06): still too jumpy on the third test (stray noise got "what did you say?").
  interruption_sensitivity: 0.4,
  denoising_mode: "noise-and-background-speech-cancellation",
  // Phones that screen unknown callers get a clear who-and-why.
  call_screening_option: { agent_identity: "Ruby, an AI assistant calling on behalf of the hair transplant clinic", call_purpose: "about your upcoming hair transplant consultation" },
  // Peter (2026-12-06): no voicemail message; just try again at the next call time.
  voicemail_option: { action: { type: "hangup" } },
};
let agentId = process.env.RETELL_RUBY_AGENT_ID;
if (agentId) await api("PATCH", `/update-agent/${agentId}`, agentBody);
else agentId = (await api("POST", "/create-agent", agentBody)).agent_id;
console.log("Agent:", agentId, "voice:", voiceId);
console.log(`\nSave in the app's secrets: RETELL_RUBY_AGENT_ID=${agentId}`);
