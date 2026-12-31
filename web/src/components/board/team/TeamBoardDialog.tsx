import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { toast } from "sonner";

import type { ShareTarget } from "@/lib/pages/pages-api";
import { widgetsApi } from "@/lib/widgets/widgets-api";
import { type TeamBoard } from "@/lib/widgets/widget-types";
import { AudiencePicker } from "../../share/AudiencePicker";
import { Modal } from "../../ui/Modal";
import { Button } from "../../ui/Button";

const MOST = 20;
const loadTeams = () => widgetsApi.shareTargets();
type Choice = { id: string; title: string; gone?: boolean };

type TeamBoardModalProps = {
  me: string;
  board: TeamBoard | undefined;
  onClose: () => void;
  choices: Choice[] | null;
  problem: string;
  on: Set<string>;
  setOn: Dispatch<SetStateAction<Set<string>>>;
  title: string;
  setTitle: Dispatch<SetStateAction<string>>;
  picked: ShareTarget[];
  setPicked: Dispatch<SetStateAction<ShareTarget[]>>;
  reason: string;
  setReason: Dispatch<SetStateAction<string>>;
  busy: boolean;
  ask: () => Promise<undefined>;
};

function TeamBoardModal({
  me,
  board,
  onClose,
  choices,
  problem,
  on,
  setOn,
  title,
  setTitle,
  picked,
  setPicked,
  reason,
  setReason,
  busy,
  ask,
}: TeamBoardModalProps) {
  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={board ? "Change this board" : "Share as a board"}
      size="md"
      bodyClassName="!gap-5"
      formId="team-board-form"
      onSubmit={(e) => {
        e.preventDefault();
        void ask();
      }}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="default" disabled={busy || !choices}>
            Ask for approval
          </Button>
        </>
      }
    >
      {problem && (
        <div className="alert-box" role="alert">
          {problem}
        </div>
      )}
      <label className="field">
        Name
        <input
          value={title}
          maxLength={80}
          autoFocus
          placeholder="Such as Credit desk"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <div className="field" role="group" aria-label="Widgets">
        Widgets
        <div className="board-choices">
          {!choices && !problem && <span className="lbl">Loading…</span>}
          {choices?.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={on.has(c.id)}
                onChange={(e) => {
                  const next = new Set(on);
                  if (e.target.checked) next.add(c.id);
                  else next.delete(c.id);
                  setOn(next);
                }}
              />
              <span>{c.title}</span>
              {c.gone && <span className="lbl">No longer on your Home</span>}
            </label>
          ))}
        </div>
      </div>
      <div className="field" role="group" aria-label="Who it is for">
        Who it is for
        <AudiencePicker load={loadTeams} picked={picked} onPick={setPicked} except={me} />
      </div>
      <label className="field">
        Note for whoever checks it
        <input
          value={reason}
          maxLength={500}
          placeholder="Optional"
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <p className="lbl leading-[1.5]">
        Someone else checks the board first.{board && " Until then people keep the one they have."} Your
        figures don&apos;t go along: everyone sees only what they are allowed to see. Later changes on your
        Home don&apos;t reach the board until you share them.
      </p>
    </Modal>
  );
}

export function TeamBoardDialog({
  me,
  board,
  onClose,
  onAsked,
}: {
  me: string;
  board?: TeamBoard;
  onClose: () => void;
  onAsked: (boardId: string) => void;
}) {
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [problem, setProblem] = useState("");
  const [on, setOn] = useState<Set<string>>(new Set(board?.sources.map((s) => s.source)));
  useEffect(() => {
    let live = true;
    widgetsApi
      .board()
      .then(({ widgets }) => {
        if (!live) return;
        const home = widgets
          .filter((w) => w.spec.type === "data")
          .map((w): Choice => ({ id: w.widget_id, title: w.title }));
        const gone = (board?.sources ?? []).filter((s) => !home.some((h) => h.id === s.source));
        setChoices([...home, ...gone.map((s) => ({ id: s.source, title: s.title, gone: true }))]);
        if (!board) setOn(new Set(home.slice(0, MOST).map((h) => h.id)));
      })
      .catch((err) => live && setProblem((err as Error).message || "Couldn't load your widgets."));
    return () => {
      live = false;
    };
  }, []);
  const chosen = (choices ?? []).filter((c) => on.has(c.id)).map((c) => c.id);
  const [title, setTitle] = useState(board?.title ?? "");
  const [picked, setPicked] = useState<ShareTarget[]>(board?.targets ?? []);
  const missing = !title.trim()
    ? "Give the board a name."
    : !chosen.length
      ? "Choose at least one widget."
      : chosen.length > MOST
        ? `A board holds up to ${MOST} widgets.`
        : !picked.length
          ? "Choose who it is for."
          : "";
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    if (missing) return void toast.error(missing);
    setBusy(true);
    try {
      const asked = await widgetsApi.askBoard(
        {
          title: title.trim(),
          widget_ids: chosen,
          targets: picked.map((t) => t.target),
          reason: reason.trim(),
        },
        board?.board_id,
      );
      toast.success("Sent for approval");
      if (asked.kind === "board") onAsked(asked.board_id);
    } catch (err) {
      toast.error((err as Error).message || "That didn't work. Try again.");
      setBusy(false);
    }
  };
  return (
    <TeamBoardModal
      me={me}
      board={board}
      onClose={onClose}
      choices={choices}
      problem={problem}
      on={on}
      setOn={setOn}
      title={title}
      setTitle={setTitle}
      picked={picked}
      setPicked={setPicked}
      reason={reason}
      setReason={setReason}
      busy={busy}
      ask={ask}
    />
  );
}
