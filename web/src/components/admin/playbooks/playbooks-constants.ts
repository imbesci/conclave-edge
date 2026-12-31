export const PAGE_SIZE = 30;
export const EMPTY_PLAYBOOK = {
  name: "",
  slug: "",
  description: "",
  division_id: "",
  space_id: "",
  role: "researcher",
  prompt_template: "",
  allowed_tools: "store1.search, docs.search",
  schedule_cron: "30 7 * * 1-5",
  schedule_timezone: "America/New_York",
  schedule_enabled: true,
  diff_threshold_pct: 5,
};
