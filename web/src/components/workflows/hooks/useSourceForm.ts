import type { Space } from "@/lib/api";
import { useMemo, useState } from "react";
import { EMPTY_SOURCE } from "../workflows-types";

export function useSourceForm(spaces: Space[], isPlatformAdmin: boolean, adminDivisions: Set<string>) {
  const defaultAdminDiv = useMemo(() => [...adminDivisions][0] ?? "", [adminDivisions]);
  const [srcForm, setSrcForm] = useState(EMPTY_SOURCE);

  const [srcModalOpen, setSrcModalOpen] = useState(false);
  const openNewSourceModal = () => {
    setSrcForm((f) => ({
      ...f,
      division_id: isPlatformAdmin ? f.division_id : defaultAdminDiv,
      allowed_spaces: [],
    }));
    setSrcModalOpen(true);
  };
  const selectableSourceDivisions = useMemo(() => {
    const ids = new Set<string>();
    for (const s of spaces) {
      if (s.division_id && (isPlatformAdmin || adminDivisions.has(s.division_id))) {
        ids.add(s.division_id);
      }
    }
    for (const d of adminDivisions) ids.add(d);
    return [...ids].sort();
  }, [spaces, isPlatformAdmin, adminDivisions]);
  const selectableSourceSpaces = useMemo(() => {
    const div = srcForm.division_id || (!isPlatformAdmin ? defaultAdminDiv : "");
    return spaces.filter((s) => !s.archived_at && s.kind !== "personal" && (!div || s.division_id === div));
  }, [spaces, srcForm.division_id, isPlatformAdmin, defaultAdminDiv]);
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const divisionSpaces = useMemo(
    () =>
      spaces.filter(
        (s) =>
          s.kind === "division" &&
          !s.archived_at &&
          (isPlatformAdmin || (s.division_id && adminDivisions.has(s.division_id))),
      ),
    [spaces, isPlatformAdmin, adminDivisions],
  );
  return {
    defaultAdminDiv,
    srcForm,
    setSrcForm,
    srcModalOpen,
    setSrcModalOpen,
    openNewSourceModal,
    selectableSourceDivisions,
    selectableSourceSpaces,
    memberSpaces,
    divisionSpaces,
  };
}
