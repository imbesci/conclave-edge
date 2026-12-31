import { approvalsCalls } from "./calls/approvals";
import { artifactsCalls } from "./calls/artifacts";
import { complianceCalls } from "./calls/compliance";
import { connectorsCalls } from "./calls/connectors";
import { divisionsCalls } from "./calls/divisions";
import { platformCalls } from "./calls/platform";
import { playbooksCalls } from "./calls/playbooks";
import { runsCalls } from "./calls/runs";
import { sessionCalls } from "./calls/session";
import { skillsCalls } from "./calls/skills";
import { spacesCalls } from "./calls/spaces";
import { workflowsCalls } from "./calls/workflows";

export const api = {
  ...sessionCalls,
  ...spacesCalls,
  ...runsCalls,
  ...artifactsCalls,
  ...approvalsCalls,
  ...complianceCalls,
  ...platformCalls,
  ...connectorsCalls,
  ...workflowsCalls,
  ...divisionsCalls,
  ...playbooksCalls,
  ...skillsCalls,
};
