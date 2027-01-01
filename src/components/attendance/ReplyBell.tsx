import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Bell, Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { DeviceAlerts } from "@/components/business/CrmCallAlerts";
import { readAttendanceReplies } from "@/lib/attendance/desk.functions";
import type { Desk, DeskRow } from "@/lib/attendance/desk.server";
import { BizChip, stamp, whenWords } from "./bits";

type Notice = {
  id: string;
  booking_keys: string[];
  message_id: string;
  created_at: string;
  read_at: string | null;
};
export type ReplyTarget = { key: string; message: string };
const uuid = (id: unknown): id is string =>
  typeof id === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
const db = supabase as SupabaseClient;

function candidates(rows: DeskRow[], alert: Notice) {
  return rows.filter((r) =>
    alert.booking_keys.includes(r.business + ":" + r.appointmentId),
  );
}

export function ReplyBell({
  desk,
  onOpen,
}: {
  desk: Desk;
  onOpen: (target: ReplyTarget) => void;
}) {
  const { user } = useAuth();
  const uid = user?.id;
  const queries = useQueryClient();
  const read = useServerFn(readAttendanceReplies);
  const [screen, setScreen] = useState<"replies" | "device" | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [notice, setNotice] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const inbox = useQuery({
    queryKey: ["attendance-replies", uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await db
        .from("attendance_reply_alerts")
        .select("id,booking_keys,message_id,created_at,read_at")
        .eq("user_id", uid!)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw new Error("Could not update replies.");
      return data as Notice[];
    },
    refetchInterval: connected ? 120_000 : 20_000,
  });
  useEffect(() => {
    if (!uid) return;
    const refreshInbox = () =>
      void queries.invalidateQueries({ queryKey: ["attendance-replies", uid] });
    const refreshBookings = () =>
      void queries.invalidateQueries({ queryKey: ["attendance"] });
    const openAlert = (id: unknown) => {
      if (!uuid(id)) return;
      setPending(id);
      setNotice("");
      refreshInbox();
      refreshBookings();
    };
    const id = new URLSearchParams(location.search).get("reply");
    if (uuid(id)) {
      openAlert(id);
      const url = new URL(location.href);
      url.searchParams.delete("reply");
      history.replaceState(history.state, "", url);
    }
    const listener = (e: MessageEvent) => {
      if (e.origin === location.origin && e.data?.type === "attendance-reply")
        openAlert(e.data.reply);
    };
    navigator.serviceWorker?.addEventListener("message", listener);
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const channel = db
      .channel("attendance-replies-" + uid)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "attendance_reply_alerts",
          filter: "user_id=eq." + uid,
        },
        (e) => {
          if (!active || e.eventType === "DELETE") return;
          refreshInbox();
          if (e.eventType === "INSERT") {
            clearTimeout(timer);
            timer = setTimeout(refreshBookings, 350);
            if (document.visibilityState === "visible") {
              toast("New appointment reply", {
                id: "appointment-reply",
                action: {
                  label: "View",
                  onClick: () => {
                    if (active) openAlert(e.new.id);
                  },
                },
              });
            }
          }
        },
      )
      .subscribe((status) => {
        if (!active) return;
        setConnected(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") refreshInbox();
      });
    return () => {
      active = false;
      clearTimeout(timer);
      navigator.serviceWorker?.removeEventListener("message", listener);
      void db.removeChannel(channel);
      toast.dismiss("appointment-reply");
    };
  }, [uid, queries]);

  // Never route a notification by a name or phone number. Only open the signed-in
  // user's own alert and let them choose if the number matches multiple visits.
  useEffect(() => {
    if (!pending || !inbox.data || inbox.isFetching) return;
    const a = inbox.data.find((n) => n.id === pending);
    const rows = a && candidates(desk.rows, a);
    if (
      !rows?.length &&
      queries.isFetching({ queryKey: ["attendance", "desk"] })
    )
      return;
    setPending(null);
    if (a && rows?.length === 1 && a.booking_keys.length === 1) {
      setScreen(null);
      onOpen({ key: rows[0]!.key, message: a.message_id });
    } else {
      setScreen("replies");
      setNotice(
        rows?.length
          ? "Shared number. Choose the right appointment."
          : "This reply is no longer on your active list.",
      );
    }
  }, [pending, inbox.data, inbox.isFetching, desk, onOpen, queries]);

  // Opening the bell is not an acknowledgement. Wait for the actual inbound
  // message to be visible, including when a chat is already open on a phone.
  useEffect(() => {
    if (!uid || !inbox.data || !window.IntersectionObserver || screen) return;
    const unread = inbox.data.filter((a) => !a.read_at);
    if (!unread.length) return;
    const saving = new Set<string>();
    const visible = new IntersectionObserver((entries) => {
      if (document.visibilityState !== "visible") return;
      const ids = unread
        .filter(
          (a) =>
            !saving.has(a.id) &&
            entries.some(
              (e) =>
                e.isIntersecting &&
                e.target.getAttribute("data-at-message") === a.message_id &&
                a.booking_keys.includes(
                  e.target.closest(".at-chat")?.getAttribute("data-booking") ??
                    "",
                ),
            ),
        )
        .map((a) => a.id);
      if (!ids.length) return;
      ids.forEach((id) => saving.add(id));
      void read({ data: { ids } })
        .then(() => {
          void queries.invalidateQueries({
            queryKey: ["attendance-replies", uid],
          });
        })
        .catch(() => {
          ids.forEach((id) => saving.delete(id));
          toast.error("Could not mark replies as read.");
        });
    });
    const observe = () => {
      visible.disconnect();
      document
        .querySelectorAll(".at-chat [data-at-message]")
        .forEach((el) => visible.observe(el));
    };
    const changes = new MutationObserver(observe);
    const main = document.querySelector(".at-main");
    if (main) changes.observe(main, { childList: true, subtree: true });
    document.addEventListener("visibilitychange", observe);
    observe();
    return () => {
      changes.disconnect();
      visible.disconnect();
      document.removeEventListener("visibilitychange", observe);
    };
  }, [uid, inbox.data, screen, read, queries]);

  useEffect(() => {
    if (screen) panel.current?.scrollIntoView({ block: "nearest" });
  }, [screen]);
  const items = (inbox.data ?? [])
    .map((alert) => ({ alert, rows: candidates(desk.rows, alert) }))
    .filter((i) => i.rows.length);
  const unread = items.filter((i) => !i.alert.read_at).length;
  return (
    <div className="at-replies" ref={panel}>
      <div className="at-reply-tools">
        <button
          type="button"
          aria-expanded={screen === "replies"}
          onClick={() => {
            setNotice("");
            setScreen(screen === "replies" ? null : "replies");
            void inbox.refetch();
          }}
        >
          <Bell size={17} /> Replies{" "}
          {unread > 0 && <b aria-live="polite">{unread}</b>}
        </button>
        <button
          type="button"
          aria-expanded={screen === "device"}
          onClick={() => setScreen(screen === "device" ? null : "device")}
        >
          <Smartphone size={17} /> Phone alerts
        </button>
      </div>
      {screen && (
        <div className="at-reply-panel">
          <button
            type="button"
            className="at-reply-close"
            aria-label="Close alerts"
            onClick={() => setScreen(null)}
          >
            <X size={18} />
          </button>
          {screen === "device" ? (
            <DeviceAlerts attendance />
          ) : (
            <>
              <h2>Appointment replies</h2>
              {notice && <p role="status">{notice}</p>}
              {inbox.isError ? (
                <p role="alert">
                  Replies couldn’t refresh.{" "}
                  <button
                    className="at-link"
                    onClick={() => void inbox.refetch()}
                  >
                    Try again
                  </button>
                </p>
              ) : inbox.isPending ? (
                <p>Checking replies…</p>
              ) : !items.length ? (
                <p>New Hair and Legal replies will appear here.</p>
              ) : (
                <div className="at-reply-list">
                  {items.map(({ alert: a, rows }) => (
                    <div key={a.id}>
                      {rows.length > 1 && (
                        <small>Shared number · choose the booking</small>
                      )}
                      {rows.map((r) => (
                        <button
                          type="button"
                          key={r.key}
                          data-unread={!a.read_at}
                          onClick={() => {
                            setScreen(null);
                            onOpen({ key: r.key, message: a.message_id });
                          }}
                        >
                          <BizChip business={r.business} />
                          <strong>{r.name}</strong>
                          {!a.read_at && <b>New</b>}
                          <small>
                            {whenWords(r, desk.today)} · {r.place}
                          </small>
                          <small>Reply received {stamp(a.created_at)}</small>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
