import { useEffect, useRef, useState } from "react";
import { ArrowUp, Headphones, RotateCcw } from "lucide-react";
import {
  teams,
  teamName,
  type Team,
  type Card,
  type ChatTurn,
  type EvidenceCall,
  type Message,
  type Sound,
} from "../lib/sales-manager/model";

export type Ask = (
  card: Card,
  text: string,
  asOf: number,
  rep?: string,
  thread?: ChatTurn[],
) => Promise<Message>;
type AudioLoader = (biz: Team, sound: Sound) => Promise<Blob>;
type Props = {
  cards: Record<Team, Card> & { asOf: number };
  repName: string;
  ask: Ask;
  audio?: AudioLoader;
};
function Recording({
  call,
  biz,
  load,
}: {
  call: EvidenceCall;
  biz: Team;
  load: AudioLoader;
}) {
  const [url, set] = useState(""),
    [status, statusText] = useState("");
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);
  async function play() {
    statusText("Loading…");
    try {
      const blob = await load(biz, {
        callId: call.callId,
        rep: call.rep,
        start: null,
        end: null,
        topic: "Sales call",
      });
      if (live.current) set(URL.createObjectURL(blob));
    } catch {
      statusText("Recording unavailable");
    }
  }
  return url ? (
    <audio controls autoPlay controlsList="nodownload" src={url} />
  ) : (
    <button disabled={!!status} onClick={() => void play()}>
      <Headphones size={14} />
      {status || "Listen"}
    </button>
  );
}
function Reply({
  m,
  biz,
  audio,
}: {
  m: Message;
  biz: Team;
  audio?: AudioLoader;
}) {
  const [show, set] = useState(
    /\b(show|pull|proof|examples?|evidence|transcripts?|which calls|listen)\b/i.test(
      m.text,
    ),
  );
  return (
    <div className="sm-turn">
      <p className="sm-question">{m.text}</p>
      <p className="sm-answer">{m.answer}</p>
      <div className="sm-sources">
        {m.evidence?.length ? (
          <button aria-expanded={show} onClick={() => set(!show)}>
            {show ? "Hide" : "Show"} {m.evidence.length}{" "}
            {m.evidence.length === 1 ? "call" : "calls"}
          </button>
        ) : null}
        {m.math?.length ? (
          <details>
            <summary>How it adds up</summary>
            {m.math.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </details>
        ) : null}
        {m.model && (
          <small>
            {m.model === "data"
              ? "Data only · AI unavailable"
              : m.model.startsWith("gpt-6.3-astra")
                ? "GPT-6.3 Astra"
                : m.model}
          </small>
        )}
      </div>
      {show &&
        m.evidence?.map((e, i) => (
          <div className="sm-proof" key={e.callId}>
            <strong>
              Call {i + 1} · {e.rep} · {e.outcome}
            </strong>
            <span>
              {e.date} · {Math.floor(e.seconds / 60)}m{" "}
              {Math.floor(e.seconds % 60)}s · Lead age {e.age}
            </span>
            {e.previousDials != null && (
              <span>
                {e.ad || "Ad unverified"} · Previous 30 days · {e.previousDials}{" "}
                earlier dials · {e.previousAnswers} earlier answers
              </span>
            )}
            <p>
              {e.excerpt
                ? "Transcript excerpt · " + e.excerpt
                : "No verified transcript excerpt"}
            </p>
            {audio && e.audio && <Recording call={e} biz={biz} load={audio} />}
          </div>
        ))}
    </div>
  );
}
function Chat({ biz, cards, repName, ask, audio }: { biz: Team } & Props) {
  const [log, append] = useState<Message[]>([]),
    [draft, edit] = useState(""),
    [pending, send] = useState(""),
    [error, fail] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null),
    pane = useRef<HTMLDivElement>(null);
  const name = teamName(biz);
  useEffect(() => {
    const p = pane.current;
    if (p)
      p.scrollTop = pending
        ? p.scrollHeight
        : ((p.lastElementChild as HTMLElement | null)?.offsetTop ?? 0);
  }, [log, pending]);
  async function submit(input: string) {
    const q = input.trim();
    if (!q || pending) return;
    send(q);
    fail(false);
    edit("");
    const history = log.slice(-6).map((m) => ({
      text: m.text.slice(0, 1800),
      answer: m.answer.slice(0, 3600),
      refs: m.evidence?.map((e) => e.callId) ?? [],
    }));
    try {
      const result = await ask(
        cards[biz],
        q,
        cards.asOf,
        repName || undefined,
        history,
      );
      append((prev) => [...prev.slice(-19), { ...result, text: q }]);
    } catch {
      fail(true);
      edit(q);
    } finally {
      send("");
    }
  }
  const who = repName || "Nina";
  return (
    <>
      {log.length > 0 && (
        <button
          className="sm-reset"
          disabled={!!pending}
          onClick={() => {
            append([]);
            edit("");
            fail(false);
            box.current?.focus();
          }}
        >
          <RotateCcw size={13} />
          New chat
        </button>
      )}
      <div
        className="sm-thread"
        ref={pane}
        role="log"
        aria-label={name + " conversation"}
      >
        {log.map((m) => (
          <Reply key={m.at} m={m} biz={biz} audio={audio} />
        ))}
        {pending && (
          <div className="sm-turn">
            <p className="sm-question">{pending}</p>
            <p role="status">Checking {name} calls and bookings…</p>
          </div>
        )}
      </div>
      {error && (
        <p role="alert">
          I couldn’t check that report. Refresh Sales Manager and try again.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(draft);
        }}
      >
        <textarea
          ref={box}
          rows={2}
          maxLength={1800}
          aria-label={"Ask about " + name}
          placeholder={
            log.length
              ? "Ask a follow-up…"
              : `Why is ${who} converting less than last week? Was she calling older leads?`
          }
          value={draft}
          onChange={(e) => edit(e.target.value)}
          readOnly={!!pending}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void submit(draft);
            }
          }}
        />
        <button
          aria-label={"Send " + name + " reply"}
          disabled={!!pending || !draft.trim()}
        >
          <ArrowUp size={19} />
        </button>
      </form>
      {!pending && !log.length && (
        <div className="sm-prompts">
          <button
            onClick={() =>
              void submit(
                `How did ${who} convert this week compared with last week? Check the lead ages.`,
              )
            }
          >
            Compare weeks
          </button>
          <button
            onClick={() =>
              void submit(
                `Show me ${repName || "the team"}’s winning and losing calls. What stands out?`,
              )
            }
          >
            Wins vs losses
          </button>
          <button
            onClick={() =>
              void submit(
                repName
                  ? `Where is ${who} losing bookings and what is working?`
                  : "Compare Nina and Bec. What’s working for each rep and where are they losing bookings?",
              )
            }
          >
            {repName ? "What’s working?" : "Nina vs Bec"}
          </button>
        </div>
      )}
    </>
  );
}
export function ManagerChat(props: Props) {
  const [biz, choose] = useState<Team>("hair");
  return (
    <section className={"sm-analyst sm-" + biz} aria-label="Ask Sales Manager">
      <div className="sm-switch">
        {teams.map((b) => (
          <button key={b} aria-pressed={b === biz} onClick={() => choose(b)}>
            {teamName(b)}
          </button>
        ))}
      </div>
      <Chat key={biz} biz={biz} {...props} />
    </section>
  );
}
