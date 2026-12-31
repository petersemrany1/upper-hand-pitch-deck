import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { staffFor, deny, recording, audio, isTrainingRecording } from "../_shared/recording-access.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey, x-client-info, Range",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "GET") return deny(corsHeaders);
  const actor = await staffFor(req, "playback");
  if (!actor?.session) return deny(corsHeaders);
  const url = new URL(req.url);
  const media = recording(url.searchParams.get("url"));
  if (!media) return deny(corsHeaders);
  if (!(await isTrainingRecording(media.sid))) {
    // Honour the authenticated caller's team recording permissions.
    const { data, error } = await actor.session.from("call_records")
      .select("id,recording_sid").eq("recording_url", media.url).limit(1).maybeSingle();
    if (error || !data || (data.recording_sid && data.recording_sid !== media.sid)) return deny(corsHeaders);
  }

  // 2. Validate Twilio creds from secrets (no hard-coded values)
  const accountSid = Deno.env.get("TWILIO_ACCOUNT_SID") ?? "";
  const authToken = Deno.env.get("TWILIO_AUTH_TOKEN") ?? "";
  if (!accountSid || !authToken) {
    return new Response(
      JSON.stringify({ error: "Missing Twilio credentials" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  try {
    // Twilio's transcoded .mp3 endpoint does NOT return Content-Length or
    // honor Range reliably, which breaks <audio> seeking (duration shows as
    // a tiny number and the scrubber jumps to the wrong spot).
    // Fix: always download the full file server-side, then serve it with a
    // correct Content-Length and honor Range requests from the buffered bytes.
    const upstream = await audio(media.url, "Basic " + btoa(accountSid + ":" + authToken));

    if (!upstream.ok) {
      return new Response(
        JSON.stringify({ error: `Twilio returned ${upstream.status}` }),
        { status: upstream.status, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const fullBuffer = new Uint8Array(await upstream.arrayBuffer());
    const totalLength = fullBuffer.byteLength;

    const download = url.searchParams.get("download") === "1";
    const baseHeaders: Record<string, string> = {
      ...corsHeaders,
      "Content-Type": "audio/mpeg",
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
    };
    if (download) baseHeaders["Content-Disposition"] = "attachment; filename=recording.mp3";

    const rangeHeader = req.headers.get("Range") || req.headers.get("range");
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match) {
        let start = match[1] === "" ? 0 : parseInt(match[1], 10);
        let end = match[2] === "" ? totalLength - 1 : parseInt(match[2], 10);
        if (isNaN(start) || isNaN(end) || start > end || start >= totalLength) {
          return new Response(null, {
            status: 416,
            headers: { ...baseHeaders, "Content-Range": `bytes */${totalLength}` },
          });
        }
        if (end >= totalLength) end = totalLength - 1;
        const slice = fullBuffer.subarray(start, end + 1);
        return new Response(slice, {
          status: 206,
          headers: {
            ...baseHeaders,
            "Content-Range": `bytes ${start}-${end}/${totalLength}`,
            "Content-Length": String(slice.byteLength),
          },
        });
      }
    }

    return new Response(fullBuffer, {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(totalLength) },
    });
  } catch (error) {
    return new Response(
      JSON.stringify({ error: "Recording unavailable" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
