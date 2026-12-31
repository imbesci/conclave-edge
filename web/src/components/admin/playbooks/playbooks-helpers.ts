import type { Playbook } from "@/lib/api";

export const isPlaybookPaused = (pb: Playbook) => Boolean(pb.schedule_cron && !pb.schedule_enabled);
