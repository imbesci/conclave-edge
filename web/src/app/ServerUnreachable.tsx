import { Button } from "@/components/ui/Button";
import type { ServerUnreachableProps } from "./app-types";

export function ServerUnreachable({ setAuthChecked, bootstrapSession }: ServerUnreachableProps) {
  return (
    <div className="signin" data-testid="conclave-unreachable">
      <div className="signin-card" role="alert">
        <strong style={{ fontSize: 16 }}>Can&apos;t reach Conclave</strong>
        <p className="lbl" style={{ margin: "6px 0 14px" }}>
          Check your connection, then try again.
        </p>
        <Button
          variant="accent"
          onClick={() => {
            setAuthChecked(false);
            void bootstrapSession(false);
          }}
        >
          Retry
        </Button>
      </div>
    </div>
  );
}
