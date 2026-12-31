import type { Space } from "@/lib/api";
import type { MemoryDetail, GovernedMemory } from "@/lib/memories/memory-types";
import { ArrowUpRight, Check, Pencil, Share2, Trash2, Upload } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Button } from "../ui/Button";

type MemoryDetailBodyProps = {
  divisions: { division_id: string; display_name: string }[];
  detail: MemoryDetail;
  setEditing: Dispatch<SetStateAction<boolean>>;
  setShareOpen: Dispatch<SetStateAction<boolean>>;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  promotingPersonal: boolean;
  handlePromoteSessionToPersonal: (d: MemoryDetail) => Promise<void>;
  handleConfirmCandidate: (m: GovernedMemory) => Promise<void>;
  handleDelete: (m: GovernedMemory) => Promise<void>;
  setPublishKind: Dispatch<SetStateAction<"publish_division" | "publish_space" | "upgrade_room_directive">>;
  setPublishTargetId: Dispatch<SetStateAction<string>>;
  nonPersonalSpaces: Space[];
  detailDerived: boolean;
};
type MemoryDetailActionsProps = {
  divisions: { division_id: string; display_name: string }[];
  detail: MemoryDetail;
  setEditing: Dispatch<SetStateAction<boolean>>;
  setShareOpen: Dispatch<SetStateAction<boolean>>;
  setPublishOpen: Dispatch<SetStateAction<boolean>>;
  promotingPersonal: boolean;
  handlePromoteSessionToPersonal: (d: MemoryDetail) => Promise<void>;
  handleConfirmCandidate: (m: GovernedMemory) => Promise<void>;
  handleDelete: (m: GovernedMemory) => Promise<void>;
  setPublishKind: Dispatch<SetStateAction<"publish_division" | "publish_space" | "upgrade_room_directive">>;
  setPublishTargetId: Dispatch<SetStateAction<string>>;
  nonPersonalSpaces: Space[];
};

function MemoryDetailActions({
  divisions,
  detail,
  setEditing,
  setShareOpen,
  setPublishOpen,
  promotingPersonal,
  handlePromoteSessionToPersonal,
  handleConfirmCandidate,
  handleDelete,
  setPublishKind,
  setPublishTargetId,
  nonPersonalSpaces,
}: MemoryDetailActionsProps) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {detail.can_edit && (
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
          <Pencil size={12} /> Edit
        </Button>
      )}
      {detail.status === "candidate" && detail.can_edit && (
        <Button size="sm" variant="accent" onClick={() => void handleConfirmCandidate(detail)}>
          <Check size={12} /> Save across sessions
        </Button>
      )}
      {detail.scope === "session" &&
        detail.status === "active" &&
        detail.can_edit &&
        detail.label_ids.length === 0 &&
        !detail.untrusted && (
          <Button
            size="sm"
            variant="outline"
            disabled={promotingPersonal}
            onClick={() => void handlePromoteSessionToPersonal(detail)}
          >
            <ArrowUpRight size={12} /> {promotingPersonal ? "Saving…" : "Save to Personal"}
          </Button>
        )}
      {detail.scope === "personal" && detail.status === "active" && detail.can_edit && (
        <Button size="sm" variant="outline" onClick={() => setShareOpen((v) => !v)}>
          <Share2 size={12} /> Share
        </Button>
      )}
      {detail.status === "active" && detail.can_edit && detail.scope !== "division" && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setPublishKind(
              detail.scope === "space" && detail.authority === "data"
                ? "upgrade_room_directive"
                : "publish_division",
            );
            setPublishTargetId(divisions[0]?.division_id ?? nonPersonalSpaces[0]?.space_id ?? "");
            setPublishOpen((v) => !v);
          }}
        >
          <Upload size={12} />{" "}
          {detail.scope === "space" ? "Upgrade / Publish" : "Publish to Space / Division"}
        </Button>
      )}
      {detail.can_delete && (
        <Button size="sm" variant="destructive" onClick={() => void handleDelete(detail)}>
          <Trash2 size={12} /> Delete
        </Button>
      )}
    </div>
  );
}

export function MemoryDetailBody({
  divisions,
  detail,
  setEditing,
  setShareOpen,
  setPublishOpen,
  promotingPersonal,
  handlePromoteSessionToPersonal,
  handleConfirmCandidate,
  handleDelete,
  setPublishKind,
  setPublishTargetId,
  nonPersonalSpaces,
  detailDerived,
}: MemoryDetailBodyProps) {
  return (
    <>
      <div
        style={{
          fontSize: detailDerived ? 14.5 : 13.5,
          fontWeight: detailDerived ? 500 : 400,
          lineHeight: 1.55,
          color: "var(--text)",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
        }}
      >
        {detail.body}
      </div>

      {detail.keywords && detail.keywords.length > 0 && (
        <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
          <span className="lbl" style={{ marginRight: 2 }}>
            Keywords:
          </span>
          {detail.keywords.map((kw) => (
            <span
              key={kw}
              style={{
                fontSize: 11,
                padding: "1px 7px",
                borderRadius: 6,
                background: "var(--surface-subtle)",
                border: "1px solid var(--line)",
                color: "var(--soft)",
              }}
            >
              {kw}
            </span>
          ))}
        </div>
      )}

      <MemoryDetailActions
        divisions={divisions}
        detail={detail}
        setEditing={setEditing}
        setShareOpen={setShareOpen}
        setPublishOpen={setPublishOpen}
        promotingPersonal={promotingPersonal}
        handlePromoteSessionToPersonal={handlePromoteSessionToPersonal}
        handleConfirmCandidate={handleConfirmCandidate}
        handleDelete={handleDelete}
        setPublishKind={setPublishKind}
        setPublishTargetId={setPublishTargetId}
        nonPersonalSpaces={nonPersonalSpaces}
      />
    </>
  );
}
