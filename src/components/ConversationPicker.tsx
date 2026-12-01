import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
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
}: {
  onSelect: (c: Conversation) => void;
  activeId?: string | null;
  mine: boolean;
  onChangeScope: (mine: boolean) => void;
}) {
  const { user } = useAuth();
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input.trim()), 180);
    return () => clearTimeout(timer);
  }, [input]);
  const list = useInfiniteQuery({
    queryKey: ["personal-inbox", user?.id, mine, search],
    enabled: !!user,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => findConversations(mine, search, pageParam),
    getNextPageParam: (last, pages) =>
      last.length === pageSize ? pages.length * pageSize : undefined,
    refetchInterval: 15000,
  });
  const rows = list.data?.pages.flat() ?? [];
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
        {list.isPending ? (
          <p role="status" className="p-4">
            Loading conversations…
          </p>
        ) : list.isError ? (
          <p role="alert" className="p-4">
            Couldn’t load conversations.{" "}
            <button className="underline" onClick={() => void list.refetch()}>
              Try again
            </button>
          </p>
        ) : !rows.length ? (
          <p className="p-4 text-muted-foreground">
            {search
              ? "No matching conversations."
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
        {list.hasNextPage && (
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
