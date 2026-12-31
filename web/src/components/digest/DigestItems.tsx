import type { DigestItem } from "@/lib/api";
import { Bookmark, BookmarkCheck, ExternalLink, Sparkles, ThumbsDown, Undo2 } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useDigestItems } from "./useDigestItems";

export function safeExternalUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}
type DigestItemsProps = {
  digestItems: ReturnType<typeof useDigestItems>;
  runSuggestedAction: (item: DigestItem) => Promise<void>;
  scoreTone: (score: number) => "success" | "warning" | "default";
};
type DigestItemHeaderProps = {
  scoreTone: (score: number) => "success" | "warning" | "default";
  item: DigestItem;
  safeHref: string | null;
};

function DigestItemHeader({ scoreTone, item, safeHref }: DigestItemHeaderProps) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 10,
        flexWrap: "wrap",
      }}
    >
      <div style={{ flex: 1, minWidth: 220 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
            marginBottom: 4,
          }}
        >
          <Badge variant={scoreTone(item.relevance_score)}>Score {item.relevance_score}</Badge>
          {item.source_name && <Badge variant="default">{item.source_name}</Badge>}
          <span className="lbl" style={{ fontSize: 11.5 }}>
            {item.space_name} · {new Date(item.created_at).toLocaleDateString()}
          </span>
        </div>
        <h2 style={{ fontSize: 15, fontWeight: 650, margin: 0, lineHeight: 1.35 }}>
          {safeHref ? (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: "inherit",
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              {item.title} <ExternalLink size={12} style={{ opacity: 0.65 }} />
            </a>
          ) : (
            item.title
          )}
        </h2>
      </div>
    </div>
  );
}

type DigestItemFooterProps = {
  runSuggestedAction: (item: DigestItem) => Promise<void>;
  busyId: string | null;
  setItemStatus: (item: DigestItem, status: "active" | "saved" | "dismissed" | "acted") => Promise<void>;
  item: DigestItem;
};

function DigestItemFooter({ runSuggestedAction, busyId, setItemStatus, item }: DigestItemFooterProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        flexWrap: "wrap",
        paddingTop: 4,
        borderTop: "1px solid var(--line)",
      }}
    >
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {(item.suggested_action || item.suggested_prompt) && (
          <Button size="sm" variant="accent" onClick={() => void runSuggestedAction(item)}>
            <Sparkles size={12} /> {item.suggested_action || "Follow up with agent"}
          </Button>
        )}
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        {item.status !== "dismissed" ? (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={busyId === item.item_id}
              onClick={() => void setItemStatus(item, item.status === "saved" ? "active" : "saved")}
            >
              {item.status === "saved" ? (
                <>
                  <BookmarkCheck size={12} /> Saved
                </>
              ) : (
                <>
                  <Bookmark size={12} /> Save
                </>
              )}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busyId === item.item_id}
              onClick={() => void setItemStatus(item, "dismissed")}
            >
              <ThumbsDown size={12} /> Not relevant
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={busyId === item.item_id}
            onClick={() => void setItemStatus(item, "active")}
          >
            <Undo2 size={12} /> Restore
          </Button>
        )}
      </div>
    </div>
  );
}

export function DigestItems({ digestItems, runSuggestedAction, scoreTone }: DigestItemsProps) {
  const { items, busyId, setItemStatus } = digestItems;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {items.map((item) => {
        const safeHref = safeExternalUrl(item.source_url);
        return (
          <article
            key={item.item_id}
            className="policy-card relative flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--line-strong)]"
          >
            <DigestItemHeader scoreTone={scoreTone} item={item} safeHref={safeHref} />

            {item.summary && (
              <p
                style={{
                  margin: 0,
                  fontSize: 13.5,
                  lineHeight: 1.5,
                  color: "var(--text-secondary, var(--text))",
                }}
              >
                {item.summary}
              </p>
            )}

            {item.tags.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {item.tags.map((t) => (
                  <span
                    key={t}
                    className="lbl"
                    style={{
                      fontSize: 11,
                      padding: "2px 7px",
                      borderRadius: 99,
                      border: "1px solid var(--line)",
                      background: "var(--surface-subtle)",
                    }}
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}

            <DigestItemFooter
              runSuggestedAction={runSuggestedAction}
              busyId={busyId}
              setItemStatus={setItemStatus}
              item={item}
            />
          </article>
        );
      })}
    </div>
  );
}
