import type { MemoryKind, MemoryAuthority } from "@/lib/memories/memory-types";
import type { Dispatch, SetStateAction } from "react";
import { Input } from "../ui/Input";
import { useNewMemoryForm } from "./hooks/useNewMemoryForm";

type NewMemoryDetailsProps = {
  newKind: MemoryKind;
  setNewKind: Dispatch<SetStateAction<MemoryKind>>;
  newAuthority: MemoryAuthority;
  setNewAuthority: Dispatch<SetStateAction<MemoryAuthority>>;
  newMemoryForm: ReturnType<typeof useNewMemoryForm>;
};

export function NewMemoryDetails({
  newKind,
  setNewKind,
  newAuthority,
  setNewAuthority,
  newMemoryForm,
}: NewMemoryDetailsProps) {
  const { newSubjectKey, setNewSubjectKey, newKeywords, setNewKeywords } = newMemoryForm;

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
        gap: 10,
      }}
    >
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl" style={{ fontWeight: 500 }}>
          Kind
        </span>
        <select
          className="version-select"
          value={newKind}
          onChange={(e) => setNewKind(e.target.value as MemoryKind)}
        >
          <option value="preference">Preference</option>
          <option value="correction">Correction</option>
          <option value="procedure">Procedure</option>
          <option value="decision">Decision</option>
          <option value="fact">Fact</option>
          <option value="reference">Reference</option>
        </select>
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl" style={{ fontWeight: 500 }}>
          Authority
        </span>
        <select
          className="version-select"
          value={newAuthority}
          onChange={(e) => setNewAuthority(e.target.value as MemoryAuthority)}
        >
          <option value="directive">Directive (instructs agent)</option>
          <option value="data">Data (reference only)</option>
        </select>
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl" style={{ fontWeight: 500 }}>
          Subject key
        </span>
        <Input
          value={newSubjectKey}
          onChange={(e) => setNewSubjectKey(e.target.value)}
          placeholder="e.g. output.currency"
        />
      </label>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span className="lbl" style={{ fontWeight: 500 }}>
          Keywords
        </span>
        <Input
          value={newKeywords}
          onChange={(e) => setNewKeywords(e.target.value)}
          placeholder="comma-separated"
        />
      </label>
    </div>
  );
}
