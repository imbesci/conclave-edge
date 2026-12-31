import { req, enc, qs } from "../http/request";
import type {
  SearchRequest,
  SearchResponse,
  SearchPersonSuggestion,
  MessagePage,
} from "@/lib/search/search-types";

export const SEARCH_KIND_OPTIONS: { kind: string; label: string; token: string }[] = [
  { kind: "file", label: "Files", token: "file" },
  { kind: "grid", label: "Data rooms", token: "grid" },
  { kind: "monitor", label: "Monitors", token: "monitor" },
  { kind: "scenario", label: "Calculators", token: "scenario" },
  { kind: "diagram", label: "Diagrams", token: "diagram" },
  { kind: "answer", label: "Agent answers", token: "answer" },
  { kind: "message", label: "Messages", token: "message" },
  { kind: "note", label: "Pinned notes", token: "note" },
  { kind: "skill", label: "Skills", token: "skill" },
  { kind: "room", label: "Spaces", token: "room" },
  { kind: "person", label: "People", token: "person" },
];

export function localTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export const searchApi = {
  search(body: SearchRequest, signal?: AbortSignal): Promise<SearchResponse> {
    const payload: Record<string, unknown> = {
      q: body.q ?? "",
      sort: body.sort ?? "best",
      limit: body.limit ?? 6,
      tz: body.tz ?? localTimeZone(),
      ...(body.kinds?.length ? { kinds: body.kinds } : {}),
      ...(body.space_id ? { space_id: body.space_id } : {}),
      ...(body.person_id ? { person_id: body.person_id } : {}),
      ...(body.after ? { after: body.after } : {}),
      ...(body.before ? { before: body.before } : {}),
      ...(body.cursor ? { cursor: body.cursor } : {}),
    };
    return req<SearchResponse>("POST", "/api/search", payload, signal);
  },
  suggestPeople: (q = "", limit = 8, signal?: AbortSignal) =>
    req<SearchPersonSuggestion[]>("POST", "/api/search/people", { q: q.slice(0, 80), limit }, signal),
  messagesPage: (
    spaceId: string,
    params: {
      before?: string | null;
      after?: string | null;
      around?: string | null;
      threadRootId?: string | null;
      limit?: number;
    } = {},
    signal?: AbortSignal,
  ) =>
    req<MessagePage>(
      "GET",
      `/api/spaces/${enc(spaceId)}/messages/page${qs({
        before: params.before,
        after: params.after,
        around: params.around,
        thread_root_id: params.threadRootId,
        limit: params.limit || undefined,
      })}`,
      undefined,
      signal,
    ),
};
