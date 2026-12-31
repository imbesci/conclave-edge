import type { InboxAlert } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import type { Dispatch, SetStateAction } from "react";
import { Button } from "../ui/Button";
import type { DiffRequest } from "../viewers/diff/diff-types";
import { Row } from "./Row";

type AlertsSectionProps = {
  onOpenSpace: (spaceId: string) => void;
  alerts: InboxAlert[];
  filter: "all" | "alerts";
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
  setLineageId: Dispatch<SetStateAction<string | null>>;
};
export function AlertsSection({ onOpenSpace, alerts, filter, setDiffReq, setLineageId }: AlertsSectionProps) {
  return (
    <section className="inbox-section">
      {filter === "all" && <h2 className="page-sec-title">Alerts</h2>}
      <div className="row-list">
        {alerts.map((al) => (
          <Row
            key={al.run_id}
            title={al.playbook_name}
            meta={[al.space_name, dateTime(al.completed_at)]}
            note={al.diff?.reasons?.join(", ")}
            text={al.text}
            onOpen={() => onOpenSpace(al.space_id)}
          >
            {al.previous_run_id && (
              <Button
                size="sm"
                variant="ghost"
                title="Compare with the run before"
                onClick={() =>
                  setDiffReq({
                    kind: "playbook_runs",
                    playbookId: al.playbook_id,
                    leftRunId: al.previous_run_id!,
                    rightRunId: al.run_id,
                  })
                }
              >
                What changed
              </Button>
            )}
            {al.message_id && <MadeButton onClick={() => setLineageId(al.message_id!)} />}
          </Row>
        ))}
      </div>
    </section>
  );
}
export function MadeButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" title="See the sources and steps behind it" onClick={onClick}>
      How it was made
    </Button>
  );
}
