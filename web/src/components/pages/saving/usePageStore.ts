import { useEffect, useRef, type RefObject } from "react";

import { ApiError } from "@/lib/api";
import { pagesApi } from "@/lib/pages/pages-api";

type Ask = {
  conclave: number;
  op: "list" | "save";
  since?: number;
  key?: string;
  value?: unknown;
  mine?: boolean;
};

const SAVES_PER_MINUTE = 120;
const ASKS_PER_MINUTE = 300;

export function usePageStore(
  frame: RefObject<HTMLIFrameElement | null>,
  pageId: string,
  shareId?: string,
  on = true,
  onRefused?: () => void,
): void {
  const refused = useRef(onRefused);
  refused.current = onRefused;
  useEffect(() => {
    let saves: number[] = [];
    let asks: number[] = [];
    const answer = async (ask: Ask) => {
      if (!on) throw new Error("Saving on pages is turned off.");
      const now = Date.now();
      asks = asks.filter((at) => at > now - 60_000);
      if (asks.length >= ASKS_PER_MINUTE)
        throw new Error("This page is asking too often. Try again in a minute.");
      asks.push(now);
      if (ask.op === "list") return pagesApi.items(pageId, { since: ask.since, share_id: shareId });
      if (ask.op !== "save") throw new Error("Unknown request");
      if (shareId) throw new Error("You are only checking this page, so nothing is saved.");
      saves = saves.filter((at) => at > now - 60_000);
      if (saves.length >= SAVES_PER_MINUTE)
        throw new Error("This page is saving too often. Try again in a minute.");
      saves.push(now);
      return pagesApi.saveItem(pageId, {
        key: String(ask.key ?? ""),
        value: ask.value ?? null,
        mine: ask.mine === true,
      });
    };
    const onMessage = (e: MessageEvent<Ask>) => {
      const page = frame.current?.contentWindow;
      if (!page || e.source !== page || typeof e.data?.conclave !== "number") return;
      const reply = (what: { ok?: unknown; error?: string }) =>
        page.postMessage({ conclave: e.data.conclave, ...what }, "*");
      answer(e.data).then(
        (ok) => reply({ ok }),
        (err) => {
          reply({ error: (err as Error).message || "That didn't work. Try again." });
          if (e.data.op === "list" && err instanceof ApiError && (err.status === 403 || err.status === 404))
            refused.current?.();
        },
      );
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frame, pageId, shareId, on]);
}
