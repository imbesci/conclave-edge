import { type Person, api } from "@/lib/api";
import { type Dispatch, type SetStateAction, useState, useEffect } from "react";

export function useEffectivePeople(
  spaceId: string,
  people: Person[] | undefined,
  setFetchedClosed: Dispatch<SetStateAction<boolean>>,
) {
  const [fetchedPeople, setFetchedPeople] = useState<Person[]>([]);
  useEffect(() => {
    if ((people && people.length > 0) || !spaceId) {
      setFetchedPeople([]);
      return;
    }
    let alive = true;
    setFetchedPeople([]);
    setFetchedClosed(false);
    void api
      .space(spaceId)
      .then((sp) => {
        if (!alive) return;
        setFetchedPeople(sp.people ?? []);
        setFetchedClosed(Boolean(sp.closed_at));
      })
      .catch(() => {
        if (alive) setFetchedPeople([]);
      });
    return () => {
      alive = false;
    };
  }, [spaceId, people]);
  const effectivePeople = people && people.length > 0 ? people : fetchedPeople;
  return effectivePeople;
}
