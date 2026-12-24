import {
  Children,
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import type { Message } from "@/lib/api";
import { useSpace } from "@/lib/space-context";
import {
  useAnswerVerification,
  VERDICT_LABELS,
  type AnswerVerification,
  type FlaggedClaim,
} from "@/lib/verification";

type ScopeValue = {
  messageId: string;
  state: AnswerVerification | undefined;
  flagged: FlaggedClaim[];
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  focusedClaim: number | null;
  focusClaim: (n: number) => void;
  refreshFull: () => Promise<AnswerVerification | undefined>;
  startCheck: () => Promise<AnswerVerification | undefined>;
  updateLocal: (next: AnswerVerification) => void;
};

const VerificationScopeContext = createContext<ScopeValue | null>(null);

export const useMessageVerificationScope = () => useContext(VerificationScopeContext);

/** Shares an agent answer's verification state between the rendered answer text (for marking unsupported claims) and the slot below it. */
export function MessageVerificationScope({
  message,
  children,
}: {
  message: Message;
  children: ReactNode;
}) {
  const { spaceId } = useSpace();
  const contentKey = String(message.body?.text ?? "");
  const { state, refreshFull, startCheck, updateLocal } = useAnswerVerification(
    spaceId,
    message.message_id,
    contentKey,
  );
  const [panelOpen, setPanelOpen] = useState(false);
  const [focusedClaim, setFocusedClaim] = useState<number | null>(null);

  const focusClaim = useCallback(
    (n: number) => {
      setFocusedClaim(n);
      setPanelOpen(true);
      if (!state?.claims) {
        void refreshFull().catch(() => undefined);
      }
    },
    [state?.claims, refreshFull],
  );

  const flagged = useMemo(
    () => (state?.status === "done" ? (state.flagged ?? []) : []),
    [state],
  );

  const value = useMemo<ScopeValue>(
    () => ({
      messageId: message.message_id,
      state,
      flagged,
      panelOpen,
      setPanelOpen,
      focusedClaim,
      focusClaim,
      refreshFull,
      startCheck,
      updateLocal,
    }),
    [
      message.message_id,
      state,
      flagged,
      panelOpen,
      focusedClaim,
      focusClaim,
      refreshFull,
      startCheck,
      updateLocal,
    ],
  );

  return (
    <VerificationScopeContext.Provider value={value}>
      {children}
    </VerificationScopeContext.Provider>
  );
}

// ---------------------------------------------------------------- pure-React claim text highlighter

function stripMarkdownDecorators(s: string): string {
  return s
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]+/g, "")
    .replace(/^#+\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .trim();
}

function buildPattern(claimText: string): RegExp | null {
  const clean = stripMarkdownDecorators(claimText);
  const words = clean.split(/\s+/).filter(Boolean);
  if (!words.length || words.join("").length < 2) return null;
  const escaped = words.map((w) =>
    w
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/['‘’]/g, "['‘’]")
      .replace(/["“”]/g, '["“”]')
      .replace(/[-‐–—−]/g, "[-‐–—−]"),
  );
  try {
    return new RegExp(escaped.join("\\s+"), "iu");
  } catch {
    return null;
  }
}

function flattenText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return flattenText(node.props.children);
  }
  return "";
}

type HitSpan = { start: number; end: number; claim: FlaggedClaim };

function findFlaggedSpans(blockText: string, flagged: FlaggedClaim[]): HitSpan[] {
  if (!blockText.trim() || !flagged.length) return [];
  const spans: HitSpan[] = [];
  for (const claim of flagged) {
    const re = buildPattern(claim.text);
    if (!re) continue;
    const m = re.exec(blockText);
    if (!m || m[0].length === 0) continue;
    const start = m.index;
    const end = start + m[0].length;
    if (spans.some((s) => start < s.end && end > s.start)) continue;
    spans.push({ start, end, claim });
  }
  spans.sort((a, b) => a.start - b.start);
  return spans;
}

function applySpansToNode(
  node: ReactNode,
  spans: HitSpan[],
  cursor: { pos: number },
  onFocus: (n: number) => void,
  keyPrefix: string,
): ReactNode {
  if (typeof node === "string" || typeof node === "number") {
    const str = String(node);
    const segStart = cursor.pos;
    const segEnd = segStart + str.length;
    cursor.pos = segEnd;

    const overlapping = spans.filter((s) => s.start < segEnd && s.end > segStart);
    if (!overlapping.length) return node;

    const parts: ReactNode[] = [];
    let localPos = 0;
    overlapping.forEach((span, idx) => {
      const from = Math.max(0, span.start - segStart);
      const to = Math.min(str.length, span.end - segStart);
      if (from > localPos) {
        parts.push(str.slice(localPos, from));
      }
      if (to > from) {
        const verdictLabel = VERDICT_LABELS[span.claim.verdict] ?? "Needs a look";
        parts.push(
          <mark
            key={`${keyPrefix}-m-${span.claim.n}-${idx}`}
            className="verif-claim-mark"
            data-claim-n={span.claim.n}
            data-verdict={span.claim.verdict}
            role="button"
            tabIndex={0}
            title={`${verdictLabel} — click to inspect claim #${span.claim.n}`}
            onClick={(e) => {
              e.stopPropagation();
              onFocus(span.claim.n);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                onFocus(span.claim.n);
              }
            }}
          >
            {str.slice(from, to)}
          </mark>,
        );
      }
      localPos = Math.max(localPos, to);
    });
    if (localPos < str.length) {
      parts.push(str.slice(localPos));
    }
    return parts;
  }

  if (Array.isArray(node)) {
    return node.map((child, i) =>
      applySpansToNode(child, spans, cursor, onFocus, `${keyPrefix}-${i}`),
    );
  }

  if (isValidElement<{ children?: ReactNode }>(node)) {
    const nextChildren = applySpansToNode(
      node.props.children,
      spans,
      cursor,
      onFocus,
      `${keyPrefix}-e`,
    );
    if (nextChildren === node.props.children) return node;
    return cloneElement(node as ReactElement<{ children?: ReactNode }>, undefined, nextChildren);
  }

  return node;
}

/** Wraps rendered markdown block children to highlight any flagged unsupported claims in place. */
export function MarkClaims({ children }: { children: ReactNode }) {
  const scope = useContext(VerificationScopeContext);
  if (!scope || scope.flagged.length === 0) return <>{children}</>;

  const text = flattenText(children);
  const spans = findFlaggedSpans(text, scope.flagged);
  if (!spans.length) return <>{children}</>;

  const cursor = { pos: 0 };
  const marked = Children.map(children, (child, i) =>
    applySpansToNode(child, spans, cursor, scope.focusClaim, `mc-${i}`),
  );
  return <>{marked}</>;
}
