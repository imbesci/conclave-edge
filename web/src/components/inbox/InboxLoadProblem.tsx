import { Button } from "../ui/Button";
import type { InboxLoadProblemProps } from "./inbox-types";
import { Banner } from "@/components/ui/Banner";

export function InboxLoadProblem({ data, load }: InboxLoadProblemProps) {
  return (
    <Banner
      tone="danger"
      role="alert"
      action={
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Retry
        </Button>
      }
    >
      {data ? "Could not refresh the inbox. This list may be out of date." : "Could not load the inbox."}
    </Banner>
  );
}
