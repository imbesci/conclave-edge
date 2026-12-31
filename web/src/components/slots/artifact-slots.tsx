import type { Artifact } from "@/lib/api";
import { FeatureGate } from "@/lib/account/feature-flags";
import { ArtifactPageAction } from "../pages/sharing/ArtifactPageAction";
import { ArtifactReviewAction } from "../review/ArtifactReviewAction";
import { ArtifactScenarioAction } from "../scenarios/scenario/ArtifactScenarioAction";
import { ArtifactDeskApproval } from "../verification/artifact/ArtifactDeskApproval";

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
