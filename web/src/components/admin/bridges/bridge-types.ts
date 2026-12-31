export type ChannelBindingForm = {
  space_id: string;
  external_channel_id: string;
  external_channel_name: string;
  webhook_url: string;
  users: { key: number; account: string; person: string }[];
  post_agent_answers: boolean;
  post_approvals: boolean;
};
