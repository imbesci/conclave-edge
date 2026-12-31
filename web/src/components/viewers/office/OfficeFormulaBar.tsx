import { FormulaBar } from "./SheetBar";
import type { OfficeFormulaBarProps } from "./office-viewer-types";

export function OfficeFormulaBar({
  handleRef,
  editMode,
  cell,
  cameFrom,
  setCameFrom,
}: OfficeFormulaBarProps) {
  return (
    <FormulaBar
      cell={cell}
      editable={editMode}
      onEnter={(address, text) => handleRef.current?.enter?.(address, text)}
      onGoTo={(sheet, range) => {
        setCameFrom((was) => was ?? cell);
        handleRef.current?.goTo?.(sheet, range);
      }}
      cameFrom={
        cameFrom && `${cameFrom.sheet === cell?.sheet ? "" : `${cameFrom.sheet} `}${cameFrom.address}`
      }
      onBack={() => {
        if (cameFrom) handleRef.current?.goTo?.(cameFrom.sheet, cameFrom.address);
        setCameFrom(null);
      }}
    />
  );
}
