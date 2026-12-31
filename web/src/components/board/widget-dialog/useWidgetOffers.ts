import { draftFromLayout } from "@/lib/widgets/draft-from-layout";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import {
  type Widget,
  type WidgetOrigin,
  type WidgetSources,
  type WidgetDraft,
  type WidgetShare,
  type OriginDraft,
} from "@/lib/widgets/widget-types";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";

type UseWidgetOffersOptions = {
  open: boolean;
  widget: Widget | null;
  from: WidgetOrigin | undefined;
  shareId: string | undefined;
  sources: WidgetSources | null;
  setSources: Dispatch<SetStateAction<WidgetSources | null>>;
  setProblem: Dispatch<SetStateAction<string>>;
  setDraft: Dispatch<SetStateAction<WidgetDraft | null>>;
  setNotes: Dispatch<SetStateAction<string[]>>;
  setShare: Dispatch<SetStateAction<WidgetShare | undefined>>;
};
export function useWidgetOffers({
  open,
  widget,
  from,
  shareId,
  sources,
  setSources,
  setProblem,
  setDraft,
  setNotes,
  setShare,
}: UseWidgetOffersOptions) {
  useEffect(() => {
    if (!open) return;
    setProblem("");
    setShare(undefined);
    setNotes([]);
    setDraft(
      widget && {
        title: widget.title,
        spec: widget.spec,
        size: widget.size,
        refresh_minutes: widget.refresh_minutes,
      },
    );
    widgetsApi
      .sources()
      .then(setSources)
      .catch((err) => setProblem((err as Error).message || "Couldn't load what there is to show."));
  }, [open, widget]);
  const pickShared = (s: WidgetShare, fields: WidgetSources["fields"]) => {
    if (!s.content || s.kind === "board") return;
    setShare(s);
    setNotes([
      s.kind === "layout"
        ? `${s.requested_by_name} shared how this looks. Choose what yours shows.`
        : `Shared by ${s.requested_by_name}. It reads with your own access, so your figures can differ from theirs.`,
    ]);
    setDraft(s.kind === "layout" ? draftFromLayout(s.content!, fields) : s.content);
  };
  const browsing = open && !widget && !from;
  const [shared, setShared] = useState<WidgetShare[] | null>(null);
  useEffect(() => {
    if (!browsing) return;
    let live = true;
    setShared(null);
    widgetsApi
      .sharedWithMe()
      .then(async (r) =>
        shareId && !r.some((s) => s.share_id === shareId)
          ? [...(await widgetsApi.sharedWithMe(shareId)), ...r]
          : r,
      )
      .then((r) => live && setShared(r))
      .catch(() => live && setShared([]));
    return () => {
      live = false;
    };
  }, [browsing, shareId]);
  useEffect(() => {
    if (!browsing || !shareId || !shared || !sources) return;
    const found = shared.find((s) => s.share_id === shareId);
    if (found) pickShared(found, sources.fields);
    else setProblem("This widget isn't shared with you, or not any more.");
  }, [browsing, shareId, shared, sources]);
  const origin = from && JSON.stringify(from);
  const pick = (offer: OriginDraft) => {
    if (offer.problem !== undefined) return;
    const { title, spec, size, refresh_minutes } = offer;
    setNotes(offer.notes);
    setDraft({ title, spec, size, refresh_minutes });
  };
  const [offers, setOffers] = useState<OriginDraft[] | null>(null);
  useEffect(() => {
    if (!open || !origin) return;
    let live = true;
    setOffers(null);
    setNotes([]);
    widgetsApi
      .drafts(JSON.parse(origin) as WidgetOrigin)
      .then(({ drafts }) => {
        if (!live) return;
        const usable = drafts.filter((d) => d.problem === undefined);
        setOffers([...usable, ...drafts.filter((d) => d.problem !== undefined)]);
        if (!drafts.length)
          setProblem("You can't open the figures behind this answer, so they can't go on your Home page.");
        else if (usable.length === 1) pick(usable[0]!);
      })
      .catch(
        (err) =>
          live && setProblem((err as Error).message || "Couldn't look up the figures behind this answer."),
      );
    return () => {
      live = false;
    };
  }, [open, origin]);
  return { pickShared, shared, origin, pick, offers };
}
