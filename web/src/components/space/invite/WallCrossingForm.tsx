import { Button } from "@/components/ui/Button";
import type { Person } from "@/lib/api";
import { ShieldAlert } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type WallCrossingFormProps = {
  blocked: { person: Person; reason: string };
  wcSubmitting: boolean;
  wcPurpose: string;
  setWcPurpose: Dispatch<SetStateAction<string>>;
  wcHours: number;
  setWcHours: Dispatch<SetStateAction<number>>;
  submitWallCrossing: (e: React.FormEvent) => Promise<void>;
};

export function WallCrossingForm({
  blocked,
  wcSubmitting,
  wcPurpose,
  setWcPurpose,
  wcHours,
  setWcHours,
  submitWallCrossing,
}: WallCrossingFormProps) {
  return (
    <div
      className="alert-box"
      style={{
        marginBottom: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
        <ShieldAlert size={14} />
        Cannot add {blocked.person.display_name} directly
      </div>
      <div style={{ fontSize: 12.5 }}>{blocked.reason}</div>
      <form
        onSubmit={(e) => void submitWallCrossing(e)}
        style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}
      >
        <label className="lbl">Request a time-boxed Compliance wall-crossing</label>
        <textarea
          rows={2}
          required
          value={wcPurpose}
          onChange={(e) => setWcPurpose(e.target.value)}
          placeholder="Business purpose for temporary wall-crossing…"
          style={{
            borderRadius: 6,
            border: "1px solid var(--input)",
            background: "var(--card)",
            color: "var(--text)",
            padding: "6px 8px",
            fontSize: 12.5,
            fontFamily: "inherit",
          }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <label className="lbl">Duration (hours):</label>
          <input
            type="number"
            min={1}
            max={720}
            value={wcHours}
            onChange={(e) => setWcHours(Number(e.target.value) || 72)}
            style={{
              width: 80,
              height: 30,
              borderRadius: 6,
              border: "1px solid var(--input)",
              background: "var(--card)",
              color: "var(--text)",
              padding: "0 8px",
              fontSize: 12.5,
            }}
          />
          <Button type="submit" size="sm" variant="accent" disabled={!wcPurpose.trim() || wcSubmitting}>
            {wcSubmitting ? "Requesting…" : "Request wall-crossing"}
          </Button>
        </div>
      </form>
    </div>
  );
}
