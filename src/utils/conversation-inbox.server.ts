import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Conversation } from "@/components/ConversationPicker";
import { inboxLeadSet } from "@/legal/lib/inbox.functions";
import { normalizeAUPhone } from "./phone";
import { readAllPages } from "@/lib/parallel-reads";

type Db = SupabaseClient<Database>;
type Filter = {
  mine: boolean;
  search: string;
  offset: number;
  source?: Conversation["source"];
  id?: string;
};
type Page<T> = PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}>;
async function all<T>(read: (start: number, end: number) => Page<T>) {
  try {
    return await readAllPages(read, 500);
  } catch (error) {
    throw new Error((error as { message?: string }).message);
  }
}
function person(first: string | null, last: string | null) {
  return [first, last].filter(Boolean).join(" ").trim();
}
function answered(direction: string | null, seconds: number | null) {
  return (
    direction === "outbound" || (direction === "inbound" && (seconds ?? 0) > 0)
  );
}
/**
 * Hair conversations. "Mine" is what this person texted or spoke on. Admins'
 * "All" is every conversation; everyone else's "All" is only clients they're
 * involved with: texted, called, assigned to them, or booked by them.
 */
async function hairInbox(
  db: Db,
  user: string,
  rep: string,
  admin: boolean,
  filter: Filter,
): Promise<Conversation[]> {
  const scoped = filter.mine || !admin;
  const wide = !filter.mine && !admin;
  const [threads, sent, calls, leads, booked] = await Promise.all([
    all((a, b) => {
      let q = db
        .from("sms_threads")
        .select(
          "id,phone,display_name,last_message_at,last_message_preview,unread_count,clinics(clinic_name)",
        )
        .order("id");
      if (filter.id) q = q.eq("id", filter.id);
      return q.range(a, b);
    }),
    scoped
      ? all((a, b) =>
          db
            .from("sms_messages")
            .select("id,thread_id")
            .eq("direction", "outbound")
            .eq("sender_user_id", user)
            .order("id")
            .range(a, b),
        )
      : [],
    scoped
      ? all((a, b) =>
          db
            .from("call_records")
            .select("id,phone,direction,duration_seconds,duration,status")
            .eq("rep_id", rep)
            .order("id")
            .range(a, b),
        )
      : [],
    all((a, b) =>
      db
        .from("meta_leads")
        .select("id,phone,first_name,last_name,rep_id")
        .order("created_at", { ascending: false })
        .order("id")
        .range(a, b),
    ),
    wide
      ? all((a, b) =>
          db
            .from("clinic_appointments")
            .select("id,lead_id,patient_phone")
            .eq("booking_rep_id", rep)
            .order("id")
            .range(a, b),
        )
      : [],
  ]);
  const ids = new Set(sent.map((m) => m.thread_id));
  const spoke = (c: (typeof calls)[number]) =>
    c.status !== "blocked" && answered(c.direction, c.duration_seconds ?? c.duration);
  const phones = new Set(
    calls
      .filter((c) => wide || spoke(c))
      .map((c) => normalizeAUPhone(c.phone ?? ""))
      .filter(Boolean),
  );
  if (wide) {
    const leadPhone = new Map(leads.map((l) => [l.id, l.phone]));
    const add = (phone: string | null | undefined) => {
      const key = normalizeAUPhone(phone ?? "");
      if (key) phones.add(key);
    };
    for (const l of leads) if (l.rep_id === rep) add(l.phone);
    for (const b of booked) {
      add(b.patient_phone);
      if (b.lead_id) add(leadPhone.get(b.lead_id));
    }
  }
  const visible = threads.filter(
    (t) => !scoped || ids.has(t.id) || phones.has(normalizeAUPhone(t.phone)),
  );
  if (!visible.length) return [];
  const names = new Map<string, string>();
  for (const l of leads) {
    const key = normalizeAUPhone(l.phone ?? "");
    const name = person(l.first_name, l.last_name);
    if (key && name && !names.has(key)) names.set(key, name);
  }
  return visible.map((t) => ({
    source: "hair",
    id: t.id,
    lead_id: null,
    name:
      t.clinics?.clinic_name ||
      names.get(normalizeAUPhone(t.phone) ?? "") ||
      t.display_name ||
      t.phone,
    phone: t.phone,
    organisation: t.clinics?.clinic_name ?? null,
    first_name: null,
    preview: t.last_message_preview,
    activity_at: t.last_message_at,
    unread: t.unread_count,
  }));
}

async function legalInbox(
  db: Db,
  user: string,
  filter: Filter,
): Promise<Conversation[]> {
  // All the access checks at once (they're independent reads).
  const [staff, accessRead, firmRead, repRead, ...pages] = await Promise.all([
    db.rpc("legal_has_sales_role"),
    db.rpc("legal_inbox_scope"),
    db.rpc("legal_can_manage_firm_pipeline"),
    db.rpc("legal_current_sales_rep_id"),
    ...["/inbox", "/sales-call", "/booked-appointments"].map((p_page) =>
      db.rpc("legal_can_access_portal_page", { p_page }),
    ),
  ]);
  if ([staff, ...pages].some((r) => r.error))
    throw new Error("Could not verify Legal inbox access.");
  if (!staff.data || !pages.some((x) => x.data === true)) return [];
  const [access, firm, rep] = [accessRead, firmRead, repRead];
  if (access.error || firm.error || rep.error)
    throw new Error("Could not verify Legal contact access.");
  const permitted = inboxLeadSet(access.data);
  // Client texts and calls don't depend on the firm part: start reading them now.
  const needClients = !(filter.source === "firm" || (permitted && !permitted.size));
  const clientReads = needClients ? Promise.all([
    all((a, b) =>
      db
        .from("legal_sms_threads")
        .select("id,phone,lead_id")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("legal_client_leads")
        .select("id,phone,first_name,last_name")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("legal_call_records")
        .select("id,lead_id,rep_id,direction,created_at,duration_seconds")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("legal_sms_messages")
        .select(
          "id,lead_id,thread_id,twilio_sid,direction,body,created_at,sender_user_id",
        )
        .order("id")
        .range(a, b),
    ),
  ]) : null;
  // Avoid an unhandled rejection while the firm reads run; it is awaited below.
  clientReads?.catch(() => {});
  const rows: Conversation[] = [];
  const mirrored = new Set<string>();
  if (firm.data) {
    const messages = await all((a, b) =>
      db
        .from("legal_firm_application_messages")
        .select(
          "id,application_id,direction,created_by,source_sms_id,twilio_sid",
        )
        .order("id")
        .range(a, b),
    );
    for (const m of messages) {
      if (m.source_sms_id) mirrored.add(m.source_sms_id);
      if (m.twilio_sid) mirrored.add(m.twilio_sid);
    }
    if (!filter.source || filter.source === "firm") {
      const [views, apps, calls] = await Promise.all([
        all((a, b) =>
          db
            .from("legal_firm_conversation_overview")
            .select("*")
            .order("application_id")
            .range(a, b),
        ),
        all((a, b) =>
          db
            .from("legal_firm_applications")
            .select("id,first_name,last_name,firm_name,phone")
            .order("id")
            .range(a, b),
        ),
        filter.mine
          ? all((a, b) =>
              db
                .from("legal_firm_application_calls")
                .select(
                  "id,application_id,rep_id,callback_owner_id,status,direction",
                )
                .order("id")
                .range(a, b),
            )
          : [],
      ]);
      const mine = new Set(
        messages
          .filter((m) => m.direction === "outbound" && m.created_by === user)
          .map((m) => m.application_id),
      );
      for (const c of calls)
        if (
          (c.direction === "outbound" && rep.data && c.rep_id === rep.data) ||
          (c.direction === "inbound" &&
            c.status === "completed" &&
            c.callback_owner_id === user)
        )
          mine.add(c.application_id);
      const contacts = new Map(apps.map((a) => [a.id, a]));
      for (const v of views) {
        const app = contacts.get(v.application_id ?? "");
        if (!app || (filter.mine && !mine.has(app.id))) continue;
        rows.push({
          source: "firm",
          id: app.id,
          lead_id: null,
          name:
            person(app.first_name, app.last_name) ||
            app.firm_name ||
            app.phone ||
            "Firm",
          phone: app.phone,
          organisation: app.firm_name,
          first_name: app.first_name,
          preview: v.preview,
          activity_at: v.last_activity_at,
          unread: v.unread_count ?? 0,
        });
      }
    }
  }
  if (filter.source === "firm" || (permitted && !permitted.size)) return rows;
  const allowed = (id: string | null) =>
    permitted === null || (!!id && permitted.has(id));
  const [threads, contacts, calls, messages] = await clientReads!;
  const byThread = new Map(threads.map((t) => [t.id, t]));
  const byLead = new Map(contacts.map((l) => [l.id, l]));
  const latest = new Map<string, Conversation>();
  const engaged = new Set<string>();
  function event(
    id: string,
    leadId: string | null,
    phone: string | null,
    at: string,
    preview: string | null,
    mine: boolean,
  ) {
    if (!allowed(leadId) || (filter.id && filter.id !== id)) return;
    if (mine) engaged.add(id);
    if ((latest.get(id)?.activity_at ?? "") >= at) return;
    const lead = leadId ? byLead.get(leadId) : null;
    latest.set(id, {
      source: "client",
      id,
      lead_id: leadId,
      phone: lead?.phone || phone,
      name:
        person(lead?.first_name ?? null, lead?.last_name ?? null) ||
        phone ||
        "Legal client",
      organisation: null,
      first_name: lead?.first_name ?? null,
      preview,
      activity_at: at,
      unread: 0,
    });
  }
  for (const m of messages) {
    if (mirrored.has(m.id) || mirrored.has(m.twilio_sid ?? "")) continue;
    const t = byThread.get(m.thread_id ?? "");
    const lead = m.lead_id ?? t?.lead_id ?? null;
    const id = lead ?? t?.id;
    if (id && (lead || firm.data))
      event(
        id,
        lead,
        t?.phone ?? null,
        m.created_at,
        m.body,
        m.direction === "outbound" && m.sender_user_id === user,
      );
  }
  for (const c of calls)
    if (c.lead_id)
      event(
        c.lead_id,
        c.lead_id,
        byLead.get(c.lead_id)?.phone ?? null,
        c.created_at,
        c.direction === "inbound" ? "Incoming call" : "Outgoing call",
        !!rep.data &&
          c.rep_id === rep.data &&
          answered(c.direction, c.duration_seconds),
      );
  return rows.concat(
    [...latest.values()].filter((c) => !filter.mine || engaged.has(c.id)),
  );
}

export async function readInbox(
  db: Db,
  user: string,
  email: string,
  filter: Filter,
) {
  // Legal doesn't need the Hair rep row: start it straight away.
  const legal = filter.source !== "hair" ? legalInbox(db, user, filter) : Promise.resolve([]);
  legal.catch(() => {});
  const { data: rep, error } = await db
    .from("sales_reps")
    .select("id,role,allowed_tabs")
    .eq("is_active", true)
    .ilike("email", email.replace(/[%_\\]/g, "\\$&"))
    .maybeSingle();
  if (error) throw new Error("Could not verify inbox access.");
  const hairAllowed =
    rep &&
    (rep.role === "admin" ||
      !rep.allowed_tabs?.length ||
      rep.allowed_tabs.includes("phone"));
  const batches = await Promise.all([
    hairAllowed && (!filter.source || filter.source === "hair")
      ? hairInbox(db, user, rep.id, rep.role === "admin", filter)
      : [],
    legal,
  ]);
  const q = filter.search.trim().toLowerCase();
  return batches
    .flat()
    .filter(
      (c) =>
        (!filter.id || c.id === filter.id) &&
        (!q ||
          [c.name, c.phone, c.organisation, c.preview].some((v) =>
            v?.toLowerCase().includes(q),
          )),
    )
    .sort(
      (a, b) =>
        (b.activity_at ?? "").localeCompare(a.activity_at ?? "") ||
        a.source.localeCompare(b.source) ||
        a.id.localeCompare(b.id),
    )
    .slice(filter.offset, filter.offset + 50);
}
