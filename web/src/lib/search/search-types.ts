import type { Message } from "@/lib/api";

export type SearchKind =
  | "room"
  | "person"
  | "file"
  | "grid"
  | "monitor"
  | "scenario"
  | "diagram"
  | "answer"
  | "message"
  | "note"
  | "skill"
  | (string & {});
export type SearchSpace = {
  space_id: string;
  name: string;
  kind: "personal" | "private" | "division" | string;
  archived: boolean;
};
export type SearchAuthor = { id: string; name: string | null; agent: boolean };
export type SearchHit = {
  kind: SearchKind;
  id: string;
  title: string;
  title_ranges: [number, number][];
  snippet: string;
  ranges: [number, number][];
  link: string;
  mark: string;
  space: SearchSpace | null;
  author: SearchAuthor | null;
  created_at: string | null;
  reply?: boolean;
  to_agent?: boolean;
  series_id?: string;
  version?: number;
  file_kind?: string;
  page?: number | null;
  heading?: string;
  pages?: number[];
  older_version?: boolean;
  slug?: string;
  scope?: string;
};
export type SearchGroup = {
  kind: SearchKind;
  label: string;
  items: SearchHit[];
  next: string | null;
  more_by_date?: boolean;
};
export type SearchFilterApplied = { op: string; value: string; label: string };
export type SearchResponse = {
  groups: SearchGroup[];
  filters: SearchFilterApplied[];
  problems: string[];
  incomplete: boolean;
};
export type SearchRequest = {
  q?: string;
  kinds?: string[];
  space_id?: string | null;
  person_id?: string | null;
  after?: string | null;
  before?: string | null;
  sort?: "best" | "newest";
  limit?: number;
  cursor?: string | null;
  tz?: string | null;
};
export type SearchPersonSuggestion = { principal_id: string; display_name: string };
export type MessagePage = {
  messages: Message[];
  older: string | null;
  newer: string | null;
  focus_id: string | null;
  thread_root_id: string | null;
};
