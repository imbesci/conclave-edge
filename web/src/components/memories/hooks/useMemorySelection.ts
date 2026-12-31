import { type Person, api } from "@/lib/api";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { type MemoriesTab, VALID_TABS } from "../memories-types";

export function useMemorySelection(
  initialTab: string | undefined,
  focusMemoryId: string | undefined,
  setTab: Dispatch<SetStateAction<MemoriesTab>>,
) {
  useEffect(() => {
    if (initialTab && VALID_TABS.has(initialTab as MemoriesTab)) {
      setTab(initialTab as MemoriesTab);
    }
  }, [initialTab]);
  const [selectedId, setSelectedId] = useState<string | null>(focusMemoryId ?? null);
  useEffect(() => {
    if (focusMemoryId) setSelectedId(focusMemoryId);
  }, [focusMemoryId]);
  const [divisions, setDivisions] = useState<Array<{ division_id: string; display_name: string }>>([]);
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    void api
      .divisions?.()
      .then((d) => setDivisions(d ?? []))
      .catch(() => undefined);
    void api
      .people?.()
      .then((p) => setPeople(p ?? []))
      .catch(() => undefined);
  }, []);
  return { selectedId, setSelectedId, divisions, people };
}
