import { useCallback, useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { useServerFn } from "@tanstack/react-start";
import { hairPassFn } from "@/lib/booking-pass/hair.functions";
import { legalPassFn } from "@/legal/lib/booking.functions";
import type { PassResponse } from "@/lib/booking-pass/request";

type Props = {
  service: "hair" | "legal";
  leadId: string;
  autoOpen?: boolean;
  onAutoOpened?: () => void;
};
export function BookingPassButton({
  service,
  leadId,
  autoOpen = false,
  onAutoOpened,
}: Props) {
  const hair = useServerFn(hairPassFn);
  const legal = useServerFn(legalPassFn);
  const call = service === "hair" ? hair : legal;
  const [view, setView] = useState<PassResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [sent, setSent] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);
  const lock = useRef(false);
  function close() {
    if (lock.current) return;
    generation.current++;
    modal.current?.close();
    setView(null);
    setLoaded(false);
  }
  const open = useCallback(async () => {
    if (modal.current?.open || lock.current) return;
    const id = ++generation.current;
    setView(null);
    setLoaded(false);
    modal.current?.showModal();
    try {
      const response = await call({ data: { action: "review", leadId } });
      if (id !== generation.current) return;
      setView(response);
      setSent(response.state === "review" && response.draft.sent);
    } catch {
      if (id === generation.current)
        setView({
          state: "error",
          error:
            "Unable to load this booking. Check your access and reopen it.",
        });
    }
  }, [call, leadId]);
  // Only the confirmation submit handler can request a popup. Opening an existing
  // booking or refetching its status must never send or restart the review.
  const opened = useRef(false);
  useEffect(() => {
    if (!autoOpen) {
      opened.current = false;
      return;
    }
    if (opened.current || !modal.current) return;
    opened.current = true;
    void open();
    onAutoOpened?.();
  }, [autoOpen, open, onAutoOpened]);
  async function send() {
    if (
      lock.current ||
      !loaded ||
      view?.state !== "review" ||
      view.draft.sent ||
      !view.draft.proof
    )
      return;
    lock.current = true;
    setSending(true);
    try {
      const response = await call({
        data: { action: "send", leadId, proof: view.draft.proof },
      });
      setView(response);
      if (response.state === "sent") setSent(true);
    } catch {
      setView({
        state: "error",
        error:
          "The send could not be verified. Check the inbox before trying again.",
      });
    } finally {
      lock.current = false;
      setSending(false);
    }
  }
  const action =
    "rounded-lg bg-[#102640] px-5 py-3 font-semibold text-white text-sm hover:bg-[#19395c] disabled:opacity-50 disabled:cursor-wait cursor-pointer";
  return (
    <>
      <button type="button" className={action + " w-full"} onClick={open}>
        {sent ? "View booking pass · Sent" : "Review booking pass"}
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <dialog
            ref={modal}
            aria-labelledby={"pass-heading-" + service + "-" + leadId}
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
            className="m-auto max-h-[96dvh] w-[min(94vw,410px)] overflow-y-auto rounded-2xl bg-white p-0 text-left text-slate-900 shadow-xl backdrop:bg-slate-950/65"
          >
            <section className="space-y-3 p-5 text-sm">
              <h2
                id={"pass-heading-" + service + "-" + leadId}
                className="text-lg font-semibold"
              >
                {view?.state === "sent"
                  ? "Booking pass submitted"
                  : "Review booking pass"}
              </h2>
              {!view && (
                <p role="status">Checking the booking and confirmation text…</p>
              )}
              {view?.state === "review" && (
                <>
                  {view.draft.sandbox && (
                    <p className="text-xs font-semibold text-amber-800">
                      Test booking · Sending will text the test mobile.
                    </p>
                  )}
                  <p className="text-sm">
                    To{" "}
                    <strong className="tabular-nums">{view.draft.phone}</strong>
                  </p>
                  <img
                    src={view.draft.image}
                    width="1080"
                    height="1500"
                    className="mx-auto block max-h-[52dvh] w-full object-contain"
                    alt={"Booking pass " + view.draft.number}
                    onLoad={() => setLoaded(true)}
                    onError={() =>
                      setView({
                        state: "error",
                        error:
                          "The picture could not be displayed. Close and review again.",
                      })
                    }
                  />
                  <p className="leading-5 text-slate-600">{view.draft.body}</p>
                  {view.draft.sent && (
                    <p role="status" className="font-semibold">
                      Already submitted for this appointment.
                    </p>
                  )}
                </>
              )}
              {view?.state === "sent" && (
                <p role="status">
                  {view.warning ||
                    "Picture message accepted for sending. Check the inbox for delivery status."}
                </p>
              )}
              {view?.state === "error" && (
                <p role="alert" className="text-red-800">
                  {view.error}
                </p>
              )}
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={sending}
                  className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium cursor-pointer"
                  onClick={close}
                >
                  {view?.state === "review" && !view.draft.sent
                    ? "Cancel"
                    : "Close"}
                </button>
                {view?.state === "review" && !view.draft.sent && (
                  <button
                    type="button"
                    disabled={sending || !loaded}
                    className={action}
                    onClick={send}
                  >
                    {sending ? "Sending…" : "Send booking pass"}
                  </button>
                )}
              </div>
            </section>
          </dialog>,
          document.body,
        )}
    </>
  );
}
