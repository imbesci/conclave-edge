import { CornerUpLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { formulaParts, type SelectionSum } from "@/lib/formula-refs";
import "./sheet.css";

export type SheetCell = { sheet: string; address: string; formula: string; value: string };

/** Under the toolbar of a workbook: which cell is selected and what is really in it, as Excel shows it. */
export function FormulaBar({
  cell,
  editable,
  onEnter,
  onGoTo,
  cameFrom,
  onBack,
}: {
  cell: SheetCell | null;
  editable: boolean;
  onEnter: (address: string, text: string) => void;
  onGoTo: (sheet: string | undefined, range: string) => void;
  /** Where a click on a reference started, to go back to. */
  cameFrom: string | null;
  onBack: () => void;
}) {
  const saved = cell ? cell.formula || cell.value : "";
  const [draft, setDraft] = useState<{ sheet: string; address: string; was: string; text: string } | null>(null);
  const enter = () => {
    if (draft && draft.sheet === cell?.sheet && draft.text !== draft.was)
      onEnter(draft.address, draft.text);
    setDraft(null);
  };
  // Clicking another cell enters what was typed for this one, as Excel does.
  const enterRef = useRef(enter);
  enterRef.current = enter;
  useEffect(() => {
    enterRef.current();
  }, [cell?.sheet, cell?.address]);

  return (
    <div className="formula-bar" role="group" aria-label={cell ? `Cell ${cell.address}` : "Formula bar"} data-testid="conclave-formula-bar">
      <span className="formula-cell" title={cell ? `${cell.sheet}, ${cell.address}` : undefined}>
        {cell?.address ?? "–"}
      </span>
      <span className="formula-fx" aria-hidden>
        fx
      </span>
      {editable && cell ? (
        <input
          className="formula-text"
          aria-label={`Content of ${cell.address}`}
          spellCheck={false}
          value={draft?.text ?? saved}
          onChange={(e) => setDraft({ sheet: cell.sheet, address: cell.address, was: draft?.was ?? saved, text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              enter();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setDraft(null);
            }
          }}
          onBlur={enter}
        />
      ) : (
        <div className="formula-text">
          {!cell ? (
            <span className="formula-hint">Select a cell to see its formula</span>
          ) : cell.formula ? (
            formulaParts(cell.formula).map((p, i) =>
              p.ref ? (
                <button
                  key={i}
                  type="button"
                  className="formula-ref"
                  title={`Go to ${p.text}`}
                  onClick={() => onGoTo(p.ref!.sheet, p.ref!.range)}
                >
                  {p.text}
                </button>
              ) : (
                <span key={i}>{p.text}</span>
              ),
            )
          ) : (
            cell.value
          )}
        </div>
      )}
      {cameFrom && (
        <button type="button" className="link-btn formula-back" onClick={onBack} title={`Back to ${cameFrom}`}>
          <CornerUpLeft size={12} />
          {cameFrom}
        </button>
      )}
    </div>
  );
}

const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** Along the bottom of a workbook: its sheets, and what several selected cells come to. */
export function SheetFoot({
  tabs,
  active,
  onTab,
  sums,
}: {
  tabs: { index: number; name: string }[];
  active: number;
  onTab: (index: number) => void;
  sums: SelectionSum | null;
}) {
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    void current.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); // a promise in newer browsers
  }, [active]);
  return (
    <div className="sheet-foot">
      <div className="sheet-tabs" role="group" aria-label="Sheets">
        {tabs.map((t) => (
          <button
            key={t.index}
            ref={t.index === active ? current : undefined}
            type="button"
            className="sheet-tab"
            aria-pressed={t.index === active}
            onClick={() => onTab(t.index)}
          >
            {t.name}
          </button>
        ))}
      </div>
      {sums && (
        <div className="sheet-sums" role="group" aria-label="Selected cells">
          {sums.numbers > 0 && (
            <>
              <span>
                Average <b>{number(sums.average)}</b>
              </span>
              <span>
                Sum <b>{number(sums.sum)}</b>
              </span>
            </>
          )}
          <span>
            Count <b>{number(sums.count)}</b>
          </span>
        </div>
      )}
    </div>
  );
}
