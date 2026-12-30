import type { Artifact } from "@/lib/api";
import { FeatureGate } from "@/lib/feature-flags";
import { ArtifactPageAction } from "../pages/ArtifactPageAction";
import { ArtifactReviewAction } from "../review/ArtifactReviewAction";
import { ArtifactScenarioAction } from "../scenarios/ArtifactScenarioAction";
import { ArtifactDeskApproval } from "../verification/ArtifactDeskApproval";

/** Extra buttons in the artifact drawer's toolbar. Use `useSpace()` for the room. */
export function ArtifactActionSlots({ artifact }: { artifact: Artifact }) {
  return (
    <>
      <FeatureGate flag="desk_signoff">
        <ArtifactDeskApproval artifact={artifact} />
      </FeatureGate>
      <FeatureGate flag="document_review">
        <ArtifactReviewAction artifact={artifact} />
      </FeatureGate>
      <FeatureGate flag="pages">
        <ArtifactPageAction artifact={artifact} />
      </FeatureGate>
      <FeatureGate flag="calculators">
        <ArtifactScenarioAction artifact={artifact} />
      </FeatureGate>
    </>
  );
}
