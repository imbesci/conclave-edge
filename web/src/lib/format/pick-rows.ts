export function pickRows<T>(list: T[], limit: number, mustShow: (item: T) => boolean): T[] {
  if (list.length <= limit + 1) return list;
  return list.filter((item, i) => i < limit || mustShow(item));
}
