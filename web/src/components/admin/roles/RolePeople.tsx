import { type AccessRole, rolesApi } from "@/lib/account/access";
import { type Division, type Person, api } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { RolePeopleSection } from "./RolePeopleSection";
import { FIRM } from "./roles-constants";

export function RolePeople({
  me,
  role,
  divisions,
  onChanged,
}: {
  me: string;
  role: AccessRole;
  divisions: Division[];
  onChanged: () => Promise<unknown>;
}) {
  const oneDivision = role.role_id === "division_admin";
  const [scope, setScope] = useState(FIRM);
  const chosen = role.firm_only
    ? FIRM
    : scope === FIRM && oneDivision
      ? (divisions[0]?.division_id ?? "")
      : scope;
  const [query, setQuery] = useState("");
  useEffect(() => {
    setQuery("");
    setScope(FIRM);
  }, [role.role_id]);
  const [found, setFound] = useState<Person[]>([]);
  const [at, setAt] = useState(0);
  useEffect(() => {
    const q = query.trim();
    if (!q) return setFound([]);
    let current = true;
    const timer = window.setTimeout(() => {
      api
        .people(q)
        .then((list) => {
          if (!current) return;
          setFound(list.filter((p) => p.principal_id !== me).slice(0, 6));
          setAt(0);
        })
        .catch(() => undefined);
    }, 140);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [query, me]);
  const divisionName = (id: string) => divisions.find((d) => d.division_id === id)?.display_name ?? id;
  const [busy, setBusy] = useState(false);
  const act = async (what: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await what();
      await onChanged();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const give = (p: Person) => {
    setQuery("");
    void act(() => rolesApi.give(role.role_id, p.principal_id, chosen));
  };
  const take = async (m: AccessRole["members"][number]) => {
    const where = m.scope_id === FIRM ? "" : ` in ${divisionName(m.scope_id)}`;
    if (
      await confirmDialog({
        title: `Take “${role.name}” from ${m.display_name}?`,
        body: `They can no longer do what it allows${where}, starting now.`,
        confirm: "Take away",
        danger: true,
      })
    )
      await act(() => rolesApi.take(role.role_id, m.principal_id, m.scope_id));
  };
  return (
    <RolePeopleSection
      me={me}
      role={role}
      divisions={divisions}
      oneDivision={oneDivision}
      setScope={setScope}
      chosen={chosen}
      query={query}
      setQuery={setQuery}
      found={found}
      at={at}
      setAt={setAt}
      divisionName={divisionName}
      busy={busy}
      give={give}
      take={take}
    />
  );
}
