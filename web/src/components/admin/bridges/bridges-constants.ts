let lastKey = 1;
export const nextUserKey = () => lastKey++;
export const EMPTY_FORM = {
  space_id: "",
  external_channel_id: "",
  external_channel_name: "",
  webhook_url: "",
  users: [] as { key: number; account: string; person: string }[],
  post_agent_answers: true,
  post_approvals: true,
};
