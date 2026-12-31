import { Button } from "@/components/ui/Button";
import type { ChartSpec } from "@/lib/api";
import { Plus, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type DataPointsTableProps = {
  chart: ChartSpec;
  setChart: Dispatch<SetStateAction<ChartSpec>>;
  xKey: string;
  addRow: () => void;
  removeRow: (rowIdx: number) => void;
};

export function DataPointsTable({ chart, setChart, xKey, addRow, removeRow }: DataPointsTableProps) {
  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <strong className="text-[12.5px]">Data points</strong>
        <Button size="sm" variant="outline" onClick={addRow}>
          <Plus size={12} />
          Add row
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[12.5px] [&_th]:border [&_th]:border-[var(--line)] [&_th]:px-1.5 [&_th]:py-1 [&_td]:border [&_td]:border-[var(--line)] [&_td]:px-1.5 [&_td]:py-1 [&_input]:w-full [&_input]:border-0 [&_input]:bg-transparent [&_input]:font-[inherit] [&_input]:text-[12.5px] [&_input]:text-[var(--text)] [&_input]:outline-none">
          <thead>
            <tr>
              <th>{xKey}</th>
              {chart.series.map((s) => (
                <th key={s.key}>{s.label}</th>
              ))}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {chart.data.map((row, ri) => (
              <tr key={ri}>
                <td>
                  <input
                    value={String(row[xKey] ?? "")}
                    aria-label={`Row ${ri + 1} label`}
                    onChange={(e) => {
                      const val = e.target.value;
                      setChart((prev) => ({
                        ...prev,
                        data: prev.data.map((r, i) => (i === ri ? { ...r, [xKey]: val } : r)),
                      }));
                    }}
                  />
                </td>
                {chart.series.map((s) => (
                  <td key={s.key}>
                    <input
                      type="number"
                      step="any"
                      value={row[s.key] ?? ""}
                      aria-label={`Row ${ri + 1} ${s.label}`}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const num = raw === "" ? 0 : Number(raw);
                        if (!Number.isFinite(num)) return;
                        setChart((prev) => ({
                          ...prev,
                          data: prev.data.map((r, i) => (i === ri ? { ...r, [s.key]: num } : r)),
                        }));
                      }}
                    />
                  </td>
                ))}
                <td>
                  {chart.data.length > 1 && (
                    <button
                      type="button"
                      className="icon-tiny"
                      aria-label={`Remove row ${ri + 1}`}
                      onClick={() => removeRow(ri)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
