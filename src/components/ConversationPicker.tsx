import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Phone, Search, UserPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { conversationMatches, leadSearchFilter, rankLeadHits, type LeadHit, type LeadRow } from "@/lib/lead-search";
import { useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { readConversationInbox } from "@/utils/conversation-inbox.functions";

export type Conversation = {
  source: "hair" | "client" | "firm";
  id: string;
  lead_id: string | null;
  name: string;
  phone: string | null;
  organisation: string | null;
  first_name: string | null;
  preview: string | null;
  activity_at: string | null;
  unread: number;
  personal_event_ids?: string[];
};

const labels = {
  hair: "Hair Transplants",
  client: "Legal client",
  firm: "Law firm",
};
const pageSize = 50;

export async function findConversations(
  mine: boolean,
  search: string,
  offset = 0,
  source?: Conversation["source"],
  id?: string,
) {
  return readConversationInbox({ data: { mine, search, offset, source, id } });
}

// Detail and list use the same ownership rules. An unresolved personal lookup
// exposes no events, including during a contact, account or filter change.
export function usePersonalEvents(source: Conversation["source"], id: string | null | undefined, mine: boolean) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["personal-inbox", "events", user?.id, source, id],
    queryFn: () => findConversations(true, "", 0, source, id!),
    enabled: !!user && !!id && mine,
    refetchInterval: 15000,
  });
  const ids = useMemo(() => new Set(query.data?.[0]?.personal_event_ids ?? []), [query.data]);
  return { ids, pending: mine && !!id && query.isLoading, error: mine && query.isError };
}

export function useOpenConversation() {
  const navigate = useNavigate();
  return (c: Conversation, mine: boolean) => {
    const params =
      c.source === "hair"
        ? new URLSearchParams({ biz: "hair", thread: c.id })
        : new URLSearchParams({
            biz: "legal",
            contact: c.id,
            source: c.source,
          });
    if (!mine) params.set("scope", "all");
    void navigate({ href: "/inbox?" + params.toString() });
  };
}

export function ConversationPicker({
  onSelect,
  activeId,
  mine,
  onChangeScope,
  onPickLead,
}: {
  onSelect: (c: Conversation) => void;
  activeId?: string | null;
  mine: boolean;
  onChangeScope: (mine: boolean) => void;
  /** When given, searches also list Hair leads with no conversation yet. */
  onPickLead?: (lead: LeadHit) => void;
}) {
  const { user } = useAuth();
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input.trim()), 300);
    return () => clearTimeout(timer);
  }, [input]);
  const pages = (term: string) => ({
    queryKey: ["personal-inbox", user?.id, mine, term],
    initialPageParam: 0,
    queryFn: ({ pageParam }: { pageParam: number }) => findConversations(mine, term, pageParam),
    getNextPageParam: (last: Conversation[], all: Conversation[][]) =>
      last.length === pageSize ? all.length * pageSize : undefined,
  });
  // The unsearched list stays loaded, so typing filters it instantly while the
  // full server search (older conversations) catches up.
  const base = useInfiniteQuery({ ...pages(""), enabled: !!user, refetchInterval: 15000 });
  const searched = useInfiniteQuery({
    ...pages(search),
    enabled: !!user && !!search,
    staleTime: 60000,
  });
  const list = search ? searched : base;
  const local = search
    ? (base.data?.pages.flat() ?? []).filter((c) => conversationMatches(c, search))
    : [];
  const rows = search && searched.isPending ? local : (list.data?.pages.flat() ?? []);
  const pendingFull = !!search && searched.isPending;
  const leadSearch = onPickLead ? leadSearchFilter(search) : null;
  const leads = useQuery({
    queryKey: ["lead-search", leadSearch],
    enabled: !!user && !!leadSearch,
    staleTime: 60000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("meta_leads")
        .select("id, first_name, last_name, phone")
        .not("phone", "is", null)
        .or(leadSearch!)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as LeadRow[];
    },
  });
  const leadHits =
    leadSearch && leads.data
      ? rankLeadHits(leads.data, search, rows.map((c) => c.phone))
      : [];
  const leadsLoading = !!leadSearch && leads.isPending;
  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      <div className="space-y-2 border-b p-3">
        <div
          className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
          aria-label="Conversation filter"
        >
          {[true, false].map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={mine === value}
              onClick={() => {
                if (mine !== value) {
                  onChangeScope(value);
                }
              }}
              className={
                "rounded-md px-2 py-2 font-medium " +
                (mine === value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground")
              }
            >
              {value ? "My conversations" : "All messages"}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 rounded-md border px-2">
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <input
            aria-label="Search conversations"
            placeholder="Search name, firm or number"
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className="h-10 min-w-0 flex-1 bg-transparent text-base md:text-sm"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {(search ? pendingFull && base.isPending : base.isPending) ? (
          <p role="status" className="p-4">
            {search ? "Searching…" : "Loading conversations…"}
          </p>
        ) : list.isError ? (
          <p role="alert" className="p-4">
            Couldn’t load conversations.{" "}
            <button className="underline" onClick={() => void list.refetch()}>
              Try again
            </button>
          </p>
        ) : !rows.length && !pendingFull ? (
          <p className="p-4 text-muted-foreground">
            {search
              ? onPickLead
                ? "No conversations with this person yet."
                : "No matching conversations."
              : mine
                ? "Conversations you’ve texted or called appear here."
                : "No conversations yet."}
          </p>
        ) : null}
        {rows.map((c) => (
          <button
            key={c.source + c.id}
            type="button"
            onClick={() => onSelect(c)}
            className={
              "block w-full border-b px-3 py-2.5 text-left hover:bg-muted " +
              (activeId === c.id ? "bg-muted" : "")
            }
          >
            <span className="flex items-center justify-between gap-2">
              <strong className="truncate">{c.name || c.phone}</strong>
              {c.activity_at && (
                <time
                  className="shrink-0 text-xs text-muted-foreground"
                  dateTime={c.activity_at}
                >
                  {new Date(c.activity_at).toLocaleDateString("en-AU", {
                    day: "numeric",
                    month: "short",
                  })}
                </time>
              )}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {labels[c.source]}
              {c.organisation && c.organisation !== c.name
                ? " · " + c.organisation
                : ""}
            </span>
            <span className="flex items-center gap-2">
              <span className="truncate text-xs">{c.preview || c.phone}</span>
              {c.unread > 0 && (
                <span
                  aria-label={c.unread + " unread"}
                  className="ml-auto rounded-full bg-emerald-700 px-1.5 text-xs text-white"
                >
                  {c.unread}
                </span>
              )}
            </span>
          </button>
        ))}
        {pendingFull && (
          <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
            Searching older conversations…
          </p>
        )}
        {onPickLead && leadSearch && (leadHits.length > 0 || leadsLoading || leads.isError) && (
          <div>
            <div className="border-b bg-muted/50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Leads — text or call
            </div>
            {leads.isError ? (
              <p role="alert" className="p-3 text-xs">
                Couldn’t search leads.{" "}
                <button className="underline" onClick={() => void leads.refetch()}>
                  Try again
                </button>
              </p>
            ) : leadsLoading && !leadHits.length ? (
              <p role="status" className="p-3 text-xs text-muted-foreground">
                Searching leads…
              </p>
            ) : (
              leadHits.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onPickLead(l)}
                  className="flex w-full items-center gap-2 border-b px-3 py-2.5 text-left hover:bg-muted"
                >
                  <UserPlus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate">{l.name}</strong>
                    <span className="block truncate text-xs text-muted-foreground">{l.phone}</span>
                  </span>
                  <Phone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              ))
            )}
          </div>
        )}
        {!pendingFull && list.hasNextPage && (
          <button
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
            className="w-full p-3 underline"
          >
            Load more
          </button>
        )}
      </div>
    </div>
  );
}
