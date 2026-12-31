import {
  ArrowLeft,
  Hash,
  Inbox,
  LayoutTemplate,
  MessageSquare,
  Plug,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

import { EMPTY_FORM, specFromForm } from "@/lib/widgets/widget-form";
import type {
  OriginDraft,
  Widget,
  WidgetDraft,
  WidgetOrigin,
  WidgetShare,
  WidgetSources,
  WidgetSpec,
} from "@/lib/widgets/widget-types";
import { Modal } from "../../ui/Modal";
import { Button } from "@/components/ui/Button";
import { BLOCKS } from "./widget-constants";
import { WidgetFields } from "./WidgetFields";
import { useWidgetOffers } from "./useWidgetOffers";

const iconOf = (spec: WidgetSpec): LucideIcon =>
  spec.type === "inbox"
    ? Inbox
    : spec.type === "recent"
      ? MessageSquare
      : (BLOCKS.find((b) => b.id === spec.block)?.icon ?? Hash);

type WidgetGalleryProps = {
  sources: WidgetSources;
  setDraft: Dispatch<SetStateAction<WidgetDraft | null>>;
  busy: boolean;
  save: (d: WidgetDraft) => Promise<void>;
};

function WidgetGallery({ sources, setDraft, busy, save }: WidgetGalleryProps) {
  return (
    <div className="widget-gallery">
      <button
        type="button"
        onClick={() =>
          setDraft({
            title: "",
            spec: specFromForm(EMPTY_FORM, sources.fields),
            size: "m",
            refresh_minutes: 15,
          })
        }
      >
        <SlidersHorizontal size={16} />
        <strong>Build your own</strong>
        <span>Pick the records, the figures and how to show them.</span>
      </button>
      {sources.presets.map((p) => {
        const Icon = iconOf(p.spec);
        return (
          <button
            key={p.key}
            type="button"
            disabled={busy}
            onClick={() => void save({ title: p.title, spec: p.spec, size: p.size, refresh_minutes: 15 })}
          >
            <Icon size={16} />
            <strong>{p.title}</strong>
            <span>{p.description}</span>
          </button>
        );
      })}
    </div>
  );
}

type WidgetBackButtonProps = {
  onOpenChange: (open: boolean) => void;
  widget: Widget | null;
  sources: WidgetSources | null;
  setDraft: Dispatch<SetStateAction<WidgetDraft | null>>;
  setNotes: Dispatch<SetStateAction<string[]>>;
  setShare: Dispatch<SetStateAction<WidgetShare | undefined>>;
  origin: string | undefined;
  offers: OriginDraft[] | null;
  busy: boolean;
};

function WidgetBackButton({
  onOpenChange,
  widget,
  sources,
  setDraft,
  setNotes,
  setShare,
  origin,
  offers,
  busy,
}: WidgetBackButtonProps) {
  return (
    <>
      {!widget && !(origin && offers?.length === 1) && (
        <Button
          variant="ghost"
          className="mr-auto"
          onClick={() => (setDraft(null), setNotes([]), setShare(undefined))}
        >
          <ArrowLeft size={14} /> Back
        </Button>
      )}
      <Button onClick={() => onOpenChange(false)}>Cancel</Button>
      <Button type="submit" variant="default" disabled={busy || !sources}>
        {widget ? "Save" : "Add to Home"}
      </Button>
    </>
  );
}

type WidgetOfferListProps = { pick: (offer: OriginDraft) => void; offers: OriginDraft[] };

function WidgetOfferList({ pick, offers }: WidgetOfferListProps) {
  return (
    <>
      <p className="lbl mb-3">
        {offers.every((o) => o.problem !== undefined)
          ? "This can't go on your Home page."
          : "Which figures do you want to keep an eye on?"}
      </p>
      <div className="widget-gallery">
        {offers.map((o) =>
          o.problem !== undefined ? (
            <button key={o.object_ref} type="button" disabled>
              <span>{o.about}</span>
              <span>{o.problem}</span>
            </button>
          ) : (
            <button key={o.object_ref} type="button" onClick={() => pick(o)}>
              <strong>{o.title}</strong>
              <span>{o.about}</span>
            </button>
          ),
        )}
      </div>
    </>
  );
}

type SharedWidgetListProps = {
  sources: WidgetSources;
  pickShared: (s: WidgetShare, fields: WidgetSources["fields"]) => void;
  shared: WidgetShare[];
};

function SharedWidgetList({ sources, pickShared, shared }: SharedWidgetListProps) {
  return (
    <>
      <h3 className="widget-gallery-title !mt-0">Shared with you</h3>
      <div className="widget-gallery" data-testid="shared-widgets">
        {shared.map((s) => (
          <button key={s.share_id} type="button" onClick={() => pickShared(s, sources.fields)}>
            {s.kind === "layout" ? <LayoutTemplate size={16} /> : <Plug size={16} />}
            <strong>{s.title}</strong>
            <span>
              {s.kind === "layout" ? "Just the look, from" : "From"} {s.requested_by_name}
            </span>
          </button>
        ))}
      </div>
      <h3 className="widget-gallery-title">Make a new one</h3>
    </>
  );
}

export function WidgetDialog({
  open,
  onOpenChange,
  widget = null,
  from,
  shareId,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  widget?: Widget | null;
  from?: WidgetOrigin;
  shareId?: string;
  onSave: (draft: WidgetDraft, share?: WidgetShare) => Promise<boolean>;
}) {
  const [sources, setSources] = useState<WidgetSources | null>(null);
  const [problem, setProblem] = useState("");
  const [draft, setDraft] = useState<WidgetDraft | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [share, setShare] = useState<WidgetShare>();
  const { pickShared, shared, origin, pick, offers } = useWidgetOffers({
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
  });
  const [busy, setBusy] = useState(false);
  const save = async (d: WidgetDraft) => {
    setBusy(true);
    try {
      if (await onSave(d, share)) onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  const title = widget ? "Edit widget" : from ? "Add to Home" : draft ? "New widget" : "Add a widget";
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      className={draft?.spec.type === "data" ? "!max-w-[920px]" : "!max-w-[720px]"}
      formId="widget-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft) return;
        if (!draft.title.trim()) return void toast.error("Give the widget a name.");
        void save({ ...draft, title: draft.title.trim() });
      }}
      footer={
        draft ? (
          <WidgetBackButton
            onOpenChange={onOpenChange}
            widget={widget}
            sources={sources}
            setDraft={setDraft}
            setNotes={setNotes}
            setShare={setShare}
            origin={origin}
            offers={offers}
            busy={busy}
          />
        ) : undefined
      }
    >
      {problem && (
        <div className="alert-box" role="alert">
          {problem}
        </div>
      )}
      {!problem && (!sources || (origin && !offers)) && <div className="lbl">Loading…</div>}
      {notes.length > 0 && draft && <div className="lbl mb-3">{notes.join(" ")}</div>}
      {sources && !draft && offers && offers.length > 0 && <WidgetOfferList pick={pick} offers={offers} />}
      {sources && !draft && !origin && shared && shared.length > 0 && (
        <SharedWidgetList sources={sources} pickShared={pickShared} shared={shared} />
      )}
      {sources && !draft && !origin && (
        <WidgetGallery sources={sources} setDraft={setDraft} busy={busy} save={save} />
      )}
      {sources && draft && <WidgetFields draft={draft} onChange={setDraft} sources={sources} />}
    </Modal>
  );
}
