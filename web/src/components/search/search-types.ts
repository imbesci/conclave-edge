export type SearchFilters = {
  query: string;
  kind: string;
  spaceId: string;
  personId: string;
  after: string;
  before: string;
  sort: "best" | "newest";
};

export type SearchRequest = {
  kinds?: string[];
  limit: number;
  cursor?: string;
  q: string;
  space_id: string | null;
  person_id: string | null;
  after: string | null;
  before: string | null;
  sort: "best" | "newest";
};
