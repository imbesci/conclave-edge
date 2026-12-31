export type SearchFilters = {
  query: string;
  kind: string;
  spaceId: string;
  personId: string;
  after: string;
  before: string;
  sort: "best" | "newest";
};
