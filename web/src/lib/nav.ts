/** The first `limit` of a list, plus any further down that must stay in sight, in the list's own order. */
export function pickRows<T>(list: T[], limit: number, mustShow: (item: T) => boolean): T[] {
  // One more row takes no more room than the button that would hide it.
  if (list.length <= limit + 1) return list;
  return list.filter((item, i) => i < limit || mustShow(item));
}
