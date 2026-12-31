import type { BarrierConflict } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import { Lock, Plus, Trash2 } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useNewWallForm } from "./hooks/useNewWallForm";

type WallsPanelProps = {
  walls: BarrierConflict[];
  newWallForm: ReturnType<typeof useNewWallForm>;
  removeWall: (w: BarrierConflict) => Promise<void>;
};
export function WallsPanel({ walls, newWallForm, removeWall }: WallsPanelProps) {
  const { wallA, setWallA, wallB, setWallB, wallDesc, setWallDesc, savingWall, addWall } = newWallForm;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <form
        className="inbox-card"
        onSubmit={(e) => void addWall(e)}
        style={{ display: "flex", flexDirection: "column", gap: 10 }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Lock size={14} />
          <strong>Add Multi-Compartment Ethical Wall</strong>
        </div>
        <p className="lbl" style={{ margin: 0 }}>
          Principals in conflicting barrier compartments (e.g., <code>deal:falcon</code> and{" "}
          <code>deal:orion</code>) cannot join the same space without a Compliance wall-crossing.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            className="version-select"
            required
            value={wallA}
            onChange={(e) => setWallA(e.target.value)}
            placeholder="Compartment A (e.g. deal:falcon)"
          />
          <span className="lbl">↔</span>
          <input
            className="version-select"
            required
            value={wallB}
            onChange={(e) => setWallB(e.target.value)}
            placeholder="Compartment B (e.g. deal:orion)"
          />
          <input
            className="version-select"
            style={{ flex: "1 1 180px", minWidth: 0 }}
            value={wallDesc}
            onChange={(e) => setWallDesc(e.target.value)}
            placeholder="Conflict rationale (optional)"
          />
          <Button size="sm" type="submit" variant="accent" disabled={savingWall}>
            <Plus size={12} /> {savingWall ? "Saving…" : "Add wall"}
          </Button>
        </div>
      </form>

      <div className="inbox-stack">
        {walls.map((w) => {
          const isDefault = w.barrier_a === "private" && w.barrier_b === "public";
          return (
            <div key={`${w.barrier_a}:${w.barrier_b}`} className="inbox-card">
              <div className="inbox-card-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Badge variant="warning">{w.barrier_a}</Badge>
                  <span className="lbl">↔</span>
                  <Badge variant="warning">{w.barrier_b}</Badge>
                  {isDefault && <Badge variant="secondary">Firmwide default</Badge>}
                </div>
                {!isDefault && (
                  <Button size="sm" variant="ghost" onClick={() => void removeWall(w)}>
                    <Trash2 size={12} /> Remove
                  </Button>
                )}
              </div>
              {w.description && <div style={{ fontSize: 13, marginTop: 6 }}>{w.description}</div>}
              <div className="lbl" style={{ marginTop: 4 }}>
                Added by {w.created_by} · {dateTime(w.created_at)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
