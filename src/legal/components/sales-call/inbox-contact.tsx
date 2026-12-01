import { usePersonalEvents } from "@/components/ConversationPicker";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useDialler } from "@/legal/hooks/use-dialler";
import {
  getFirmCallWorkspace,
  prepareFirmCall,
  failPreparedFirmCall,
} from "@/legal/lib/firm-calling.functions";
import {
  FirmConversation,
  useFirmConversationHistory,
} from "@/legal/components/firms/FirmConversation";

export type InboxContact = {
  leadId: string | null;
  phone: string | null;
  name: string;
  firmId?: string;
  firmName?: string | null;
  firstName?: string | null;
  threadId?: string;
};
export function inboxContact(
  c: import("@/components/ConversationPicker").Conversation,
): InboxContact {
  return {
    leadId: c.lead_id,
    phone: c.phone,
    name: c.name,
    ...(c.source === "firm"
      ? { firmId: c.id, firstName: c.first_name, firmName: c.organisation }
      : { threadId: c.id }),
  };
}
export function useInboxCalling() {
  const dialler = useDialler();
  const prepare = useServerFn(prepareFirmCall);
  const fail = useServerFn(failPreparedFirmCall);
  const lock = useRef(false);
  const [preparing, setPreparing] = useState(false);
  const [label, setLabel] = useState("");
  async function call(contact: InboxContact) {
    if (!contact.phone || lock.current || dialler.status !== "idle") return;
    lock.current = true;
    setPreparing(true);
    setLabel(contact.name || contact.phone);
    try {
      if (contact.firmId) {
        const ready = await prepare({
          data: { applicationId: contact.firmId },
        });
        const started = await dialler.startCall({
          to: ready.phone,
          leadId: "",
          repId: ready.repId,
          extraParams: { FirmApplicationCallId: ready.callId },
        });
        if (!started) await fail({ data: { callId: ready.callId } });
      } else {
        await dialler.startCall({
          to: contact.phone,
          leadId: contact.leadId ?? "",
          repId: null,
        });
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not start the call.",
      );
    } finally {
      lock.current = false;
      setPreparing(false);
    }
  }
  return { dialler, call, label, busy: preparing || dialler.status !== "idle" };
}

export function FirmInboxThread({
  contact, mine,
}: {
  contact: InboxContact & { firmId: string };
  mine: boolean;
}) {
  const { user } = useAuth();
  const personal = usePersonalEvents("firm", contact.firmId, mine);
  const history = useFirmConversationHistory(contact.firmId);
  const getCalls = useServerFn(getFirmCallWorkspace);
  const calls = useQuery({
    queryKey: ["firm-call-workspace", contact.firmId],
    queryFn: () => getCalls({ data: { applicationId: contact.firmId } }),
    refetchInterval: 10000,
  });
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      {personal.error && <p role="alert">Couldn’t load your messages.</p>}
      <FirmConversation
        app={{
          id: contact.firmId,
          phone: contact.phone,
          first_name: contact.firstName ?? contact.name,
          firm_name: contact.firmName ?? null,
        }}
        personal={mine}
        history={{ ...history, messages: history.messages.filter(m => !mine || personal.ids.has(m.id)) }}
        calls={(calls.data?.calls ?? []).filter(c => !mine || personal.ids.has(c.id))}
        callsError={calls.error?.message}
        userId={user?.id}
      />
    </div>
  );
}
