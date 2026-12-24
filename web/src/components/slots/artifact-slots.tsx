import type { Artifact } from "@/lib/api";
import { ArtifactReviewAction } from "../review/ArtifactReviewAction";
import { ArtifactScenarioAction } from "../scenarios/ArtifactScenarioAction";

/** Extra buttons in the artifact drawer's toolbar. Use `useSpace()` for the room. */
export function ArtifactActionSlots({ artifact }: { artifact: Artifact }) {
  return (
    <>
      <ArtifactReviewAction artifact={artifact} />
      <ArtifactScenarioAction artifact={artifact} />
    </>
  );
}
