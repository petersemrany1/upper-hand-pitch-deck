import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { DeskRow } from "@/lib/attendance/desk.server";
import { confirmCancel, getCancelPreview, getLegalDays, saveLegalTime } from "@/lib/attendance/desk.functions";
import { dayWords, timeWords } from "@/lib/attendance/messages";
import { addDay } from "@/lib/attendance/model";
import { BizChip, errorText, whenWords } from "./bits";

type Props = { row: DeskRow; today: string; onClose(): void; onSaved(notice: Notice): void };
type Notice = { ok: boolean; message: string };
const tell = (n: Notice) => (n.ok ? toast.success(n.message) : toast.warning(n.message, { duration: 15_000 }));

export function LegalTimeDialog({ row, today, rebook, onClose, onSaved }: Omit<Props, "onSaved"> & { rebook: boolean; onSaved(notice: Notice, date: string, time: string): void }) {
  const load = useServerFn(getLegalDays), save = useServerFn(saveLegalTime);
  const [from, setFrom] = useState(today);
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const days = useQuery({ queryKey: ["attendance", "legal-days", row.appointmentId, from], queryFn: () => load({ data: { id: row.appointmentId, from } }) });
  const usable = days.data?.filter((d) => d.slots.length) ?? [];
  const day = date === null ? usable[0] : usable.find((d) => d.date === date);
  const selected = day?.slots.find((s) => s.time === time);
  const confirm = async () => {
    if (!day || !time || !selected || saving || days.isError) return;
    setSaving(true); setError("");
    try {
      const notice = await save({ data: { id: row.appointmentId, date: day.date, time, rebook, previousDate: row.date, previousTime: row.time } });
      tell(notice);
      onSaved(notice, day.date, time);
    } catch (e) { setError(errorText(e)); setSaving(false); setTime(null); void days.refetch(); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="at-dialog max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><BizChip business={row.business} full /><DialogTitle>{rebook ? "Book a new time" : "Move to a new time"}</DialogTitle><DialogDescription>{row.name} with {row.place}. {rebook ? "Missed" : "Now"}: {whenWords(row, today)}. Confirming a new time will text the client and email the firm.</DialogDescription></DialogHeader>
        <div className="at-actions"><button type="button" className="at-btn" disabled={saving || from <= today} onClick={() => { setFrom(addDay(from, -14)); setDate(null); setTime(null); }}>Earlier</button><button type="button" className="at-btn" disabled={saving} onClick={() => { setFrom(addDay(from, 14)); setDate(null); setTime(null); }}>Later dates</button></div>
        {days.isError ? <p role="alert" className="at-warn">{errorText(days.error)}</p> : days.isLoading ? <p role="status">Checking the firm&apos;s free times…</p> : !usable.length ? <p>No free times in these two weeks. Try later dates.</p> : <>
          <div className="at-days">{usable.map((d) => <button type="button" key={d.date} aria-pressed={d.date === day?.date} disabled={saving} onClick={() => { setDate(d.date); setTime(null); }}>{dayWords(d.date)}</button>)}</div>
          <div className="at-times">{day?.slots.map((s) => <button type="button" key={s.time} aria-pressed={s.time === time} disabled={saving} onClick={() => { setDate(day.date); setTime(s.time); setError(""); }}>{s.label}</button>)}</div>
        </>}
        {day && time && selected && <p>{rebook ? "Book" : "Move"} {row.name} to <b>{dayWords(day.date)} at {timeWords(time)}</b>. Read the new time back and wait for agreement.</p>}
        {error && <p role="alert" className="at-warn">{error}</p>}
        <div className="at-actions end"><button type="button" className="at-btn" disabled={saving} onClick={onClose}>Close</button><button type="button" className="at-btn primary" disabled={saving || !selected || days.isError} onClick={() => void confirm()}>{saving ? "Saving…" : rebook ? "Book it and send" : "Move it and send"}</button></div>
      </DialogContent>
    </Dialog>
  );
}

export function CancelDialog({ row, today, onClose, onSaved }: Props) {
  const load = useServerFn(getCancelPreview), save = useServerFn(confirmCancel);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const plan = useQuery({ queryKey: ["attendance", "cancel", row.key], queryFn: () => load({ data: { business: row.business, id: row.appointmentId } }), gcTime: 0 });
  const p = plan.data;
  const confirm = async () => {
    if (!p || saving) return;
    setSaving(true); setError("");
    try { const notice = await save({ data: { business: row.business, id: row.appointmentId, date: p.date, time: p.time, reason } }); tell(notice); onSaved(notice); }
    catch (e) { setError(errorText(e)); setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="at-dialog max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><BizChip business={row.business} full /><DialogTitle>Cancel this appointment?</DialogTitle><DialogDescription>{row.name}, {whenWords(row, today)} with {row.place}. This counts against the monthly score. Moving it to a new time doesn&apos;t.</DialogDescription></DialogHeader>
        {plan.isError ? <p role="alert" className="at-warn">{errorText(plan.error)}</p> : !p ? <p role="status">Loading…</p> : <>
          <div className="at-preview"><b>Text to {row.name.split(/\s+/)[0]}</b><p>{p.text}</p></div>
          <div className="at-preview"><b>Email to {p.to || `${row.place} (no email address saved)`}</b>{!!p.cc.length && <small>Copy to {p.cc.join(", ")}</small>}<p className="at-pre">{p.body}</p></div>
          <label className="at-field">Why are they cancelling? (optional, only we see this)<textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        </>}
        {error && <p role="alert" className="at-warn">{error}</p>}
        <div className="at-actions end"><button type="button" className="at-btn" disabled={saving} onClick={onClose}>Keep the appointment</button><button type="button" className="at-btn hang" disabled={saving || !p} onClick={() => void confirm()}>{saving ? "Cancelling…" : "Cancel it and send"}</button></div>
      </DialogContent>
    </Dialog>
  );
}
