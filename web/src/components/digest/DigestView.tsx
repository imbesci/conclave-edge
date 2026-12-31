import { Newspaper, RefreshCw } from "lucide-react";

import { api, type DigestItem, type Person } from "@/lib/api";
import { Button } from "../ui/Button";
import { Page } from "../ui/Page";
import { DigestItems } from "./DigestItems";
import { useDigestItems } from "./useDigestItems";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/Skeleton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

type DigestViewProps = {
  me: Person;
  onAskAgent: (prompt: string) => void;
  onOpenWorkflows: () => void;
};

export function DigestView({ me, onAskAgent, onOpenWorkflows }: DigestViewProps) {
  const digestItems = useDigestItems(me);
  const { sensitivity, items, suppressed, loading, load, tab, setTab, handleSensitivityChange } = digestItems;
  const runSuggestedAction = async (item: DigestItem) => {
    const prompt = (item.suggested_prompt || `Follow up on: ${item.title}\n\n${item.summary}`).trim();
    void api.updateDigestItem(item.item_id, "acted").catch(() => undefined);
    onAskAgent(prompt);
  };
  const scoreTone = (score: number): "success" | "warning" | "default" =>
    score >= 80 ? "success" : score >= 55 ? "warning" : "default";
  return (
    <Page
      hub="digest"
      testId="digest-view"
      actions={
        <>
          <Button
            variant="ghost"
            size="icon"
            title="Refresh"
            aria-label="Refresh"
            disabled={loading}
            onClick={() => void load(sensitivity, tab)}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : undefined} />
          </Button>
          <Button variant="outline" onClick={onOpenWorkflows}>
            Choose sources
          </Button>
        </>
      }
    >
      <div className="page-filters">
        <SegmentedControl
          label="Which items"
          value={tab}
          onChange={setTab}
          items={[
            { id: "active", label: "New" },
            { id: "saved", label: "Saved" },
            { id: "dismissed", label: "Dismissed" },
            { id: "all", label: "All" },
          ]}
        />
        {tab === "active" && (
          <label className="at-end digest-dial" title="Items scored below this are left out">
            <span>At least {sensitivity}% relevant</span>
            <input
              type="range"
              aria-label="Relevance sensitivity"
              min={0}
              max={100}
              step={5}
              value={sensitivity}
              style={{ "--at": `${sensitivity}%` } as React.CSSProperties}
              onChange={(e) => handleSensitivityChange(Number(e.target.value))}
            />
          </label>
        )}
      </div>
      {tab === "active" && items.length > 0 && suppressed > 0 && (
        <button type="button" className="link-btn self-start" onClick={() => handleSensitivityChange(0)}>
          {suppressed} less relevant left out. Show all
        </button>
      )}

      {loading && items.length === 0 ? (
        <ListSkeleton rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Newspaper size={20} />}
          title={
            tab === "active"
              ? suppressed > 0
                ? "Nothing this relevant right now"
                : "Nothing in your digest yet"
              : `No ${tab === "all" ? "" : `${tab} `}items`
          }
          description={
            suppressed > 0
              ? `${suppressed} less relevant ${suppressed === 1 ? "item is" : "items are"} left out.`
              : "A workflow can watch the news, competitors, or your deals, and put what matters here."
          }
          action={
            suppressed > 0 ? (
              <Button variant="outline" onClick={() => handleSensitivityChange(0)}>
                Show all
              </Button>
            ) : (
              <Button variant="accent" onClick={onOpenWorkflows}>
                Set up a workflow
              </Button>
            )
          }
        />
      ) : (
        <DigestItems
          digestItems={digestItems}
          runSuggestedAction={runSuggestedAction}
          scoreTone={scoreTone}
        />
      )}
    </Page>
  );
}
