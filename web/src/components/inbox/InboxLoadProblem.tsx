import { Button } from "../ui/Button";
import type { InboxLoadProblemProps } from "./inbox-types";

export function InboxLoadProblem({ data, load }: InboxLoadProblemProps) {
  return (
    <div
      className="alert-box"
      role="alert"
      style={{
        marginBottom: 14,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 10,
      }}
    >
      <span>
        {data ? "Could not refresh the inbox. This list may be out of date." : "Could not load the inbox."}
      </span>
      <Button size="sm" variant="outline" onClick={() => void load()}>
        Retry
      </Button>
    </div>
  );
}
