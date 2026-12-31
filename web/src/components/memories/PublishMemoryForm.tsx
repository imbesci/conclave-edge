import type { Space } from "@/lib/api";
import type { MemoryDetail, MemoryAuthority } from "@/lib/memories/memory-types";
import type { Dispatch, SetStateAction } from "react";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";
import { usePublishRequests } from "./hooks/usePublishRequests";

type PublishMemoryFormProps = {
  divisions: { division_id: string; display_name: string }[];
  detail: MemoryDetail;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  publishKind: "publish_division" | "publish_space" | "upgrade_room_directive";
  setPublishKind: Dispatch<SetStateAction<"publish_division" | "publish_space" | "upgrade_room_directive">>;
  publishTargetId: string;
  setPublishTargetId: Dispatch<SetStateAction<string>>;
  publishAuthority: MemoryAuthority;
  setPublishAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  publishRequests: ReturnType<typeof usePublishRequests>;
  nonPersonalSpaces: Space[];
};
export function PublishMemoryForm({
  divisions,
  detail,
  setPublishOpen,
  publishKind,
  setPublishKind,
  publishTargetId,
  setPublishTargetId,
  publishAuthority,
  setPublishAuthority,
  publishRequests,
  nonPersonalSpaces,
}: PublishMemoryFormProps) {
  const { publishRationale, setPublishRationale, publishing, handlePublishSubmit } = publishRequests;

  return (
    <form
      onSubmit={(e) => void handlePublishSubmit(e)}
      style={{
        padding: 12,
        borderRadius: 10,
        border: "1px solid var(--line)",
        background: "var(--surface-subtle)",
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <strong style={{ fontSize: 13 }}>Publish or upgrade scope (governed approval)</strong>
      <select
        className="version-select"
        value={publishKind}
        onChange={(e) => {
          const next = e.target.value as "publish_division" | "publish_space" | "upgrade_room_directive";
          setPublishKind(next);
          if (next === "publish_division") setPublishTargetId(divisions[0]?.division_id ?? "");
          else if (next === "publish_space") setPublishTargetId(nonPersonalSpaces[0]?.space_id ?? "");
        }}
      >
        <option value="publish_division">Publish to Division (requires memory.manage approval)</option>
        <option value="publish_space">Publish to a Room</option>
        {detail.scope === "space" && (
          <option value="upgrade_room_directive">Upgrade room note to team directive (4-eyes)</option>
        )}
      </select>
      {publishKind === "publish_division" && (
        <select
          className="version-select"
          value={publishTargetId}
          onChange={(e) => setPublishTargetId(e.target.value)}
        >
          <option value="">Select division…</option>
          {divisions.map((d) => (
            <option key={d.division_id} value={d.division_id}>
              {d.display_name}
            </option>
          ))}
        </select>
      )}
      {publishKind === "publish_space" && (
        <select
          className="version-select"
          value={publishTargetId}
          onChange={(e) => setPublishTargetId(e.target.value)}
        >
          <option value="">Select room…</option>
          {nonPersonalSpaces.map((s) => (
            <option key={s.space_id} value={s.space_id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {publishKind !== "upgrade_room_directive" && (
        <select
          className="version-select"
          value={publishAuthority}
          onChange={(e) => setPublishAuthority(e.target.value as MemoryAuthority)}
        >
          <option value="directive">Directive (team standard)</option>
          <option value="data">Data (reference note)</option>
        </select>
      )}
      <Input
        value={publishRationale}
        onChange={(e) => setPublishRationale(e.target.value)}
        placeholder="Rationale for approver…"
      />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6 }}>
        <Button size="sm" variant="ghost" onClick={() => setPublishOpen(false)}>
          Cancel
        </Button>
        <Button size="sm" variant="accent" type="submit" disabled={publishing}>
          {publishing ? "Submitting…" : "Submit"}
        </Button>
      </div>
    </form>
  );
}
