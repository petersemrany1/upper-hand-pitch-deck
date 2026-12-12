import { useEffect, useRef, useState } from "react";
import { CheckCircle2, GraduationCap, Pause, Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SectionShell } from "@/components/settings/SectionShell";
import { listModelCalls, markModelCallListened, type LearnProgress } from "@/lib/learn-calls.functions";
import { MODEL_REP_NAME, isListened, type ModelCall } from "@/lib/learn-calls";

const SPEEDS = [1, 1.25, 1.5];

const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const fmtDay = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney", weekday: "short", day: "numeric", month: "short" }) : "—";

/** Nina's latest booking calls for the team to learn from, with a tick per call listened. */
export function LearnFromNina() {
  const [calls, setCalls] = useState<ModelCall[]>([]);
  const [listened, setListened] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<LearnProgress[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [token, setToken] = useState("");
  const played = useRef<{ id: string; seconds: number; last: number | null }>({ id: "", seconds: 0, last: null });

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setToken(data.session?.access_token ?? ""));
    (async () => {
      try {
        const res = await listModelCalls();
        setCalls(res.calls);
        setListened(new Set(res.listened));
        setProgress(res.progress);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load the calls");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const base = import.meta.env.VITE_SUPABASE_URL as string;
  const audioUrl = (url: string) =>
    `${base}/functions/v1/twilio-recording?url=${encodeURIComponent(url)}${token ? `&token=${encodeURIComponent(token)}` : ""}`;

  const start = (id: string) => {
    played.current = { id, seconds: 0, last: null };
    setPlaying(playing === id ? null : id);
  };

  // Count only time that actually played: a jump ahead is not listening.
  const onTime = (call: ModelCall, el: HTMLAudioElement) => {
    const p = played.current;
    if (p.id !== call.id) return;
    const t = el.currentTime;
    if (p.last !== null) {
      const step = t - p.last;
      if (step > 0 && step < 3) p.seconds += step;
    }
    p.last = t;
    const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : call.seconds;
    if (!listened.has(call.id) && isListened(p.seconds, total)) {
      setListened((s) => new Set(s).add(call.id));
      void markModelCallListened({ data: { callId: call.id } }).catch(() => {
        setListened((s) => { const n = new Set(s); n.delete(call.id); return n; });
      });
    }
  };

  const done = calls.filter((c) => listened.has(c.id)).length;
  const totalMins = Math.round(calls.reduce((a, c) => a + c.seconds, 0) / 60);

  return (
    <SectionShell
      icon={<GraduationCap className="w-5 h-5" />}
      title={`Learn from ${MODEL_REP_NAME}`}
      subtitle={`${MODEL_REP_NAME}'s last ${calls.length || 15} calls that ended in a booking. Listen all the way through — each one ticks off when you've heard it.`}
    >
      {progress && (
        <div className="mb-5 rounded-lg border border-border p-3">
          <div className="text-xs font-semibold text-muted-foreground mb-2">Team progress</div>
          {progress.length === 0 ? (
            <div className="text-xs text-muted-foreground">No reps to show.</div>
          ) : (
            <ul className="space-y-1">
              {progress.map((p) => (
                <li key={p.name} className="flex items-center gap-3 text-sm">
                  <span className="w-32 font-medium">{p.name}</span>
                  <span className={p.total && p.listened >= p.total ? "text-green-700 font-semibold" : ""}>
                    {p.listened} of {p.total} listened
                  </span>
                  <span className="text-xs text-muted-foreground">{p.lastAt ? `last ${fmtDay(p.lastAt)}` : "not started"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-muted-foreground py-6 text-center">Loading…</div>
      ) : error ? (
        <div className="text-sm py-6 text-center text-destructive">{error}</div>
      ) : calls.length === 0 ? (
        <div className="text-sm text-muted-foreground py-6 text-center">No booking calls with recordings yet.</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-3 text-sm">
            <span className="font-semibold">{done} of {calls.length} listened</span>
            <span className="text-muted-foreground">· about {totalMins} min in total</span>
            <span className="ml-auto flex items-center gap-1 text-xs">
              Speed
              {SPEEDS.map((s) => (
                <button key={s} onClick={() => setSpeed(s)} aria-pressed={speed === s}
                  className="rounded border px-2 py-0.5 aria-pressed:bg-slate-800 aria-pressed:text-white">{s}×</button>
              ))}
            </span>
          </div>
          <div className="h-1 bg-muted rounded mb-4 overflow-hidden">
            <div className="h-full bg-green-600" style={{ width: `${(done / calls.length) * 100}%` }} />
          </div>
          <ul className="divide-y divide-border border border-border rounded-md overflow-hidden">
            {calls.map((c, i) => {
              const isOn = playing === c.id;
              const heard = listened.has(c.id);
              return (
                <li key={c.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="w-6 text-xs text-muted-foreground">{i + 1}</span>
                    <button onClick={() => start(c.id)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline">
                      {isOn ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {isOn ? "Stop" : "Play"}
                    </button>
                    <span className="text-sm font-medium">{c.firstName}</span>
                    <span className="text-xs text-muted-foreground">booked {fmtDay(c.bookedAt)} · {fmtDur(c.seconds)}</span>
                    {heard && <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 className="w-3.5 h-3.5" /> Listened</span>}
                  </div>
                  {isOn && (
                    <audio
                      src={audioUrl(c.recordingUrl)}
                      controls
                      autoPlay
                      className="w-full mt-2"
                      onLoadedMetadata={(e) => { e.currentTarget.playbackRate = speed; }}
                      onPlay={(e) => { e.currentTarget.playbackRate = speed; played.current.last = e.currentTarget.currentTime; }}
                      onSeeking={(e) => { played.current.last = e.currentTarget.currentTime; }}
                      onTimeUpdate={(e) => onTime(c, e.currentTarget)}
                      onEnded={() => setPlaying(null)}
                      ref={(el) => { if (el) el.playbackRate = speed; }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </SectionShell>
  );
}
