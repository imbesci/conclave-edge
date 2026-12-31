import { Newspaper, RefreshCw } from "lucide-react";

import { api, type DigestItem, type Person } from "@/lib/api";
import { Button } from "../ui/Button";
import { Page } from "../ui/Page";
import type { DigestTab } from "./digest-types";
import { DigestItems } from "./DigestItems";
import { useDigestItems } from "./useDigestItems";
import type { Dispatch, SetStateAction } from "react";

type DigestViewProps = {
  me: Person;
  onAskAgent: (prompt: string) => void;
  onOpenWorkflows: () => void;
};

type DigestFiltersProps = {
  sensitivity: number;
  tab: DigestTab;
  setTab: Dispatch<SetStateAction<DigestTab>>;
  handleSensitivityChange: (next: number) => void;
};

function DigestFilters({ sensitivity, tab, setTab, handleSensitivityChange }: DigestFiltersProps) {
  return (
    <div className="page-filters">
      <div className="seg" role="group" aria-label="Which items">
        {(["active", "saved", "dismissed", "all"] as DigestTab[]).map((t) => (
          <button
            key={t}
            type="button"
            className={tab === t ? "on" : undefined}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t === "active" ? "New" : t === "saved" ? "Saved" : t === "dismissed" ? "Dismissed" : "All"}
          </button>
        ))}
      </div>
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
  );
}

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
      width="text"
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
      <DigestFilters
        sensitivity={sensitivity}
        tab={tab}
        setTab={setTab}
        handleSensitivityChange={handleSensitivityChange}
      />
      {tab === "active" && items.length > 0 && suppressed > 0 && (
        <button
          type="button"
          className="link-btn"
          style={{ alignSelf: "flex-start" }}
          onClick={() => handleSensitivityChange(0)}
        >
          {suppressed} less relevant left out. Show all
        </button>
      )}

      {loading && items.length === 0 ? (
        <div className="lbl">Loading digest…</div>
      ) : items.length === 0 ? (
        <div className="page-empty">
          <Newspaper size={22} />
          <h2>
            {tab === "active"
              ? suppressed > 0
                ? "Nothing this relevant right now"
                : "Nothing in your digest yet"
              : `No ${tab === "all" ? "" : `${tab} `}items`}
          </h2>
          <p>
            {suppressed > 0
              ? `${suppressed} less relevant ${suppressed === 1 ? "item is" : "items are"} left out.`
              : "A workflow can watch the news, competitors or your deals, and put what matters here."}
          </p>
          {suppressed > 0 ? (
            <Button variant="outline" onClick={() => handleSensitivityChange(0)}>
              Show all
            </Button>
          ) : (
            <Button variant="accent" onClick={onOpenWorkflows}>
              Set up a workflow
            </Button>
          )}
        </div>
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
