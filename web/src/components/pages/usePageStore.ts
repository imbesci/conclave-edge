import { useEffect, type RefObject } from "react";

import { pagesApi } from "@/lib/pages";

type Ask = { conclave: number; op: "list" | "save"; since?: number; key?: string; value?: unknown; mine?: boolean };

/** A loop in a page's own code shouldn't keep saving under somebody's name. */
const SAVES_PER_MINUTE = 120;

/**
 * What `conclave.store` in a page talks to (`page_store.js`). The page is somebody else's code, so it can only ask for these
 * two things, only for the page that is open, and the server does them as the person who is signed in.
 */
export function usePageStore(frame: RefObject<HTMLIFrameElement | null>, pageId: string, shareId?: string): void {
  useEffect(() => {
    let saves: number[] = [];
    const answer = async (ask: Ask) => {
      if (ask.op === "list") return pagesApi.items(pageId, { since: ask.since, share_id: shareId });
      if (ask.op !== "save") throw new Error("Unknown request");
      if (shareId) throw new Error("You are only checking this page, so nothing is saved.");
      const now = Date.now();
      saves = saves.filter((at) => at > now - 60_000);
      if (saves.length >= SAVES_PER_MINUTE) throw new Error("This page is saving too often. Try again in a minute.");
      saves.push(now);
      return pagesApi.saveItem(pageId, { key: String(ask.key ?? ""), value: ask.value ?? null, mine: ask.mine === true });
    };
    const onMessage = (e: MessageEvent<Ask>) => {
      const page = frame.current?.contentWindow;
      if (!page || e.source !== page || typeof e.data?.conclave !== "number") return;
      const reply = (what: { ok?: unknown; error?: string }) => page.postMessage({ conclave: e.data.conclave, ...what }, "*");
      answer(e.data).then(
        (ok) => reply({ ok }),
        (err) => reply({ error: (err as Error).message || "That didn't work. Try again." }),
      );
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frame, pageId, shareId]);
}
