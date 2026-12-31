import { Input } from "@/components/ui/Input";
import type { Space } from "@/lib/api";
import type { PromotionScope } from "@/lib/calculators/library-types";
import type { Dispatch, SetStateAction } from "react";
import { ScField } from "../shared/ScField";

type PromotionScopeFieldProps = {
  divisions: { division_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
  sharedSpaces: Space[];
  targetScope: PromotionScope;
  setTargetScope: Dispatch<SetStateAction<PromotionScope>>;
  targetDivisionId: string;
  setTargetDivisionId: Dispatch<SetStateAction<string>>;
  targetGroupId: string;
  setTargetGroupId: Dispatch<SetStateAction<string>>;
  targetSpaceId: string;
  setTargetSpaceId: Dispatch<SetStateAction<string>>;
  targetSlug: string;
  setTargetSlug: Dispatch<SetStateAction<string>>;
};
export function PromotionScopeField({
  divisions,
  groups,
  sharedSpaces,
  targetScope,
  setTargetScope,
  targetDivisionId,
  setTargetDivisionId,
  targetGroupId,
  setTargetGroupId,
  targetSpaceId,
  setTargetSpaceId,
  targetSlug,
  setTargetSlug,
}: PromotionScopeFieldProps) {
  return (
    <>
      <ScField label="Target audience" htmlFor="promo-scope">
        <select
          id="promo-scope"
          className="sc-select !w-full !max-w-none"
          value={targetScope}
          onChange={(e) => setTargetScope(e.target.value as PromotionScope)}
        >
          {divisions.length > 0 && <option value="division">Division</option>}
          {groups.length > 0 && <option value="group">Group (ACG)</option>}
          {sharedSpaces.length > 0 && <option value="space">Single shared space</option>}
          <option value="global">Firm-wide (Global)</option>
        </select>
      </ScField>

      {targetScope === "division" && (
        <ScField label="Division" htmlFor="promo-division">
          <select
            id="promo-division"
            className="sc-select !w-full !max-w-none"
            value={targetDivisionId}
            onChange={(e) => setTargetDivisionId(e.target.value)}
          >
            {divisions.map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.name}
              </option>
            ))}
          </select>
        </ScField>
      )}

      {targetScope === "group" && (
        <ScField label="Group" htmlFor="promo-group">
          <select
            id="promo-group"
            className="sc-select !w-full !max-w-none"
            value={targetGroupId}
            onChange={(e) => setTargetGroupId(e.target.value)}
          >
            {groups.map((g) => (
              <option key={g.group_id} value={g.group_id}>
                {g.display_name}
              </option>
            ))}
          </select>
        </ScField>
      )}

      {targetScope === "space" && (
        <ScField label="Shared space" htmlFor="promo-space">
          <select
            id="promo-space"
            className="sc-select !w-full !max-w-none"
            value={targetSpaceId}
            onChange={(e) => setTargetSpaceId(e.target.value)}
          >
            {sharedSpaces.map((sp) => (
              <option key={sp.space_id} value={sp.space_id}>
                {sp.name}
              </option>
            ))}
          </select>
        </ScField>
      )}

      <ScField
        label="Published slug (how agents & users reference it)"
        htmlFor="promo-slug"
        hint="If this slug already exists at the target scope, approval publishes a new version."
      >
        <Input
          id="promo-slug"
          value={targetSlug}
          onChange={(e) => setTargetSlug(e.target.value)}
          placeholder="e.g. fund-iv-carry-waterfall"
          maxLength={48}
        />
      </ScField>
    </>
  );
}
