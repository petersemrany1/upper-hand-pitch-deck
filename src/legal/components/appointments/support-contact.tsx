import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/legal/components/ui/button";
import { Input } from "@/legal/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/legal/components/ui/dialog";
import {
  getSupportContactFn,
  saveSupportContactFn,
  sendSupportConfirmationFn,
} from "@/legal/lib/booking.functions";

type Props = { leadId: string; clientName: string; appointmentId?: string };

export function SupportContactButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
      >
        Support contact
      </Button>
      {open && <SupportContactDialog {...props} close={() => setOpen(false)} />}
    </>
  );
}

export function SupportContactDialog({
  leadId,
  clientName,
  appointmentId,
  close,
}: Props & { close: () => void }) {
  const queryKey = ["legal-support-contact", leadId];
  const cache = useQueryClient();
  const query = useQuery({
    queryKey,
    queryFn: () => getSupportContactFn({ data: { leadId } }),
    staleTime: 0,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edits, setEdits] = useState<{ name: string; phone: string } | null>(
    null,
  );
  const [consent, setConsent] = useState(false);
  const uid = useId();
  const fields = edits || query.data || { name: "", phone: "" };
  async function save(remove = false) {
    if (busy || query.isError || query.data === undefined) return;
    setBusy(true);
    setError("");
    try {
      await saveSupportContactFn({
        data: {
          leadId,
          revision: query.data?.revision ?? null,
          contact: remove
            ? null
            : { name: fields.name, phone: fields.phone, consent: true },
        },
      });
      await cache.invalidateQueries({ queryKey });
      toast.success(
        remove ? "Support contact removed" : "Support contact saved",
      );
      close();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Couldn’t save the contact. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] max-w-md">
        <DialogHeader>
          <DialogTitle>Appointment support contact</DialogTitle>
          <DialogDescription>
            {clientName} and their support contact each receive a separate
            booking text and reminders. Either can reply YES to confirm.
          </DialogDescription>
        </DialogHeader>
        {query.isPending ? (
          <p>Loading contact…</p>
        ) : query.isError ? (
          <div role="alert">
            Couldn’t load this contact.{" "}
            <Button onClick={() => void query.refetch()} variant="outline">
              Try again
            </Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (consent) void save();
            }}
          >
            <div>
              <label htmlFor={uid + "-name"}>Support contact name</label>
              <Input
                id={uid + "-name"}
                value={fields.name}
                required
                maxLength={100}
                onChange={(e) => {
                  setEdits({ ...fields, name: e.target.value });
                  setConsent(false);
                }}
              />
            </div>
            <div>
              <label htmlFor={uid + "-phone"}>Mobile number</label>
              <Input
                id={uid + "-phone"}
                type="tel"
                value={fields.phone}
                required
                placeholder="04xx xxx xxx"
                onChange={(e) => {
                  setEdits({ ...fields, phone: e.target.value });
                  setConsent(false);
                }}
              />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                className="mt-1 size-4 shrink-0"
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              {clientName} has agreed to share appointment details with this
              person and let them confirm attendance.
            </label>
            {query.data && appointmentId && !edits && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  if (!query.data) return;
                  setBusy(true);
                  setError("");
                  try {
                    const result = await sendSupportConfirmationFn({
                      data: {
                        leadId,
                        appointmentId,
                        revision: query.data.revision,
                      },
                    });
                    toast.success(
                      result.sent
                        ? "Booking confirmation sent to the support contact"
                        : "Booking confirmation is being sent",
                    );
                    close();
                  } catch (e) {
                    setError(
                      e instanceof Error
                        ? e.message
                        : "Couldn’t send the confirmation.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Send booking details to {query.data.name.split(" ")[0]}
              </Button>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {query.data && (
                <Button
                  type="button"
                  variant="ghost"
                  className="mr-auto"
                  disabled={busy}
                  onClick={() => void save(true)}
                >
                  Remove contact
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={close}
              >
                Close
              </Button>
              <Button
                type="submit"
                disabled={
                  busy ||
                  !consent ||
                  !edits ||
                  !fields.name.trim() ||
                  !fields.phone.trim()
                }
              >
                {busy ? "Saving…" : "Save contact"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
