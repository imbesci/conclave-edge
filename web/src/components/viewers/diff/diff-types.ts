import type { DiffResult } from "@/lib/api";

export type DiffRequest =
  | { kind: "files"; spaceId: string; leftId: string; rightId: string }
  | { kind: "artifacts"; spaceId: string; leftId: string; rightId: string }
  | { kind: "playbook_runs"; playbookId: string; leftRunId: string; rightRunId: string }
  | { kind: "inline"; result: DiffResult };

export type DiffFileJump = {
  artifactId: string;
  page?: number | null;
};
