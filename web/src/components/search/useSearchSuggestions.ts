import { type Space, api } from "@/lib/api";
import {
  detectFilterToken,
  type FilterSuggestion,
  buildLocalFilterSuggestions,
} from "@/lib/search/filter-suggestions";
import { searchApi } from "@/lib/search/search-api";
import { type SearchPersonSuggestion } from "@/lib/search/search-types";
import { useRef, useEffect, useState, useMemo } from "react";

export function useSearchSuggestions(spaces: Space[], query: string) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const [allSpaces, setAllSpaces] = useState<Space[]>(spaces);
  const [peopleOptions, setPeopleOptions] = useState<SearchPersonSuggestion[]>([]);
  useEffect(() => {
    setAllSpaces(spaces);
    let alive = true;
    void api
      .spaces(true)
      .then((list) => alive && setAllSpaces(list))
      .catch(() => undefined);
    void searchApi
      .suggestPeople("", 20)
      .then((list) => alive && setPeopleOptions(list))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [spaces]);
  const memberSpaces = useMemo(() => allSpaces.filter((s) => s.member), [allSpaces]);
  const activeFilter = useMemo(() => detectFilterToken(query), [query]);
  const peopleSuggestSeqRef = useRef(0);
  const [inlinePeople, setInlinePeople] = useState<SearchPersonSuggestion[]>([]);
  useEffect(() => {
    if (!activeFilter || activeFilter.op !== "from") {
      setInlinePeople([]);
      return;
    }
    const seq = ++peopleSuggestSeqRef.current;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      void searchApi
        .suggestPeople(activeFilter.prefix, 6, ctrl.signal)
        .then((rows) => peopleSuggestSeqRef.current === seq && setInlinePeople(rows))
        .catch(() => undefined);
    }, 80);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [activeFilter?.op, activeFilter?.prefix]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const suggestions: FilterSuggestion[] = useMemo(
    () =>
      activeFilter && suggestOpen
        ? buildLocalFilterSuggestions(activeFilter, memberSpaces, inlinePeople)
        : [],
    [activeFilter, suggestOpen, memberSpaces, inlinePeople],
  );
  return { inputRef, peopleOptions, memberSpaces, activeFilter, setSuggestOpen, suggestions };
}
