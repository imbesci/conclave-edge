import { type BroughtIn, type FileSource, type SourceItem, sourcesApi } from "@/lib/files/file-sources";
import type { Dispatch, SetStateAction, RefObject } from "react";

export const AT_ONCE = 3;
type UseBringFilesOptions = {
  spaceId: string;
  many: boolean;
  onBrought: (files: BroughtIn[]) => void;
  onClose: () => void;
  source: FileSource;
  setBringing: Dispatch<SetStateAction<{ done: number; all: number } | null>>;
  open: RefObject<boolean>;
  picked: Map<string, SourceItem>;
  setPicked: Dispatch<SetStateAction<Map<string, SourceItem>>>;
  setFailed: Dispatch<SetStateAction<Map<string, string>>>;
};
export function useBringFiles({
  spaceId,
  many,
  onBrought,
  onClose,
  source,
  setBringing,
  open,
  picked,
  setPicked,
  setFailed,
}: UseBringFilesOptions) {
  const pick = (some: SourceItem[], on: boolean) =>
    setPicked((was) => {
      const next = new Map(was);
      for (const it of some) on ? next.set(it.at, it) : next.delete(it.at);
      return next;
    });
  const bring = async () => {
    const queue = [...picked.values()];
    const wrong = new Map<string, string>();
    const brought: BroughtIn[] = [];
    let done = 0;
    let next = 0;
    setFailed(new Map());
    setBringing({ done, all: queue.length });
    const worker = async () => {
      while (next < queue.length && open.current) {
        const it = queue[next++]!;
        try {
          brought.push(
            await sourcesApi.bringIn(spaceId, source.source_id, it.at, {
              post_message: false,
              skip_known: many,
              background: many,
            }),
          );
        } catch (err) {
          wrong.set(it.at, (err as Error).message);
        }
        setBringing({ done: ++done, all: queue.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
    if (brought.length) onBrought(brought);
    if (!open.current) return;
    setBringing(null);
    if (!wrong.size) return onClose();
    setFailed(wrong);
    setPicked(new Map(queue.filter((it) => wrong.has(it.at)).map((it) => [it.at, it])));
  };
  return { pick, bring };
}
