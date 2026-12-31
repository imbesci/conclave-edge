export function subscribeKey(map: Map<string, Set<() => void>>, key: string, fn: () => void): () => void {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0) map.delete(key);
  };
}
export function notifyKey(map: Map<string, Set<() => void>>, key: string): void {
  const set = map.get(key);
  if (set) for (const fn of set) fn();
}
