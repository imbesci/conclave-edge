import { Calculator } from "lucide-react";

import type { Artifact } from "@/lib/api";
import { isScenarioArtifact, navigateToScenario } from "@/lib/calculators/scenarios-api";
import { Button } from "../../ui/Button";

export function ArtifactScenarioAction({ artifact }: { artifact: Artifact }) {
  if (!isScenarioArtifact(artifact)) return null;
  return (
    <Button size="sm" variant="accent" onClick={() => navigateToScenario(artifact.artifact_id)}>
      <Calculator size={13} />
      Open calculator
    </Button>
  );
}
