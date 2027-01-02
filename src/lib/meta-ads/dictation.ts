// One utterance, initiated by the operator. Only return editable text.
// Never give the recogniser a reference to draft or delivery actions.
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult:
    | ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
export type SpeechHost = {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
export function listen(
  host: SpeechHost,
  transcript: (text: string) => void,
  end: (error?: string) => void,
) {
  const C = host.SpeechRecognition || host.webkitSpeechRecognition;
  if (!C)
    throw Error(
      "Voice input is unavailable here. Type your instructions or use your keyboard’s dictation button.",
    );
  const r = new C();
  r.lang = "en-AU";
  r.continuous = false;
  r.interimResults = false;
  let active = true,
    heard = false;
  const finish = (error?: string) => {
    if (!active) return;
    active = false;
    r.onresult = r.onerror = r.onend = null;
    end(error);
  };
  r.onresult = (e) => {
    if (!active) return;
    const text = Array.from(e.results, (x) => x[0].transcript)
      .join(" ")
      .trim();
    if (text) {
      heard = true;
      transcript(text);
    }
  };
  r.onerror = (e) =>
    finish(
      e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "Microphone access was denied. Allow voice input or type below."
        : "Couldn’t hear a complete instruction. Try again or type below.",
    );
  r.onend = () =>
    finish(heard ? undefined : "No speech detected. Try again or type below.");
  r.start();
  return {
    stop: () => {
      if (active) r.stop();
    },
    cancel: () => {
      if (active) {
        active = false;
        r.onresult = r.onerror = r.onend = null;
        r.abort();
      }
    },
  };
}
