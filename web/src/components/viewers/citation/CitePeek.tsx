import * as Tooltip from "@radix-ui/react-tooltip";
import { useEffect, useState, type ReactElement } from "react";

import { locateCitation, placeOf, type CitationTarget, type Located } from "@/lib/citations/cite-locate";
import { claimHasNumber } from "@/lib/citations/passage/claim-numbers";
import { sourceLabel } from "@/lib/format/grouped-citations";
import { fieldLabel, rawFieldValue } from "@/lib/format/field-values";

const PEEK_CHARS = 260;

function Quoted({ at }: { at: Located }) {
  const text = String(at.citation.evidence["text"] ?? "");
  const hit = at.best;
  if (!hit)
    return (
      <p className="cite-peek-text">
        {text.trim().slice(0, PEEK_CHARS)}
        {text.trim().length > PEEK_CHARS ? "…" : ""}
      </p>
    );
  const [from, to] = [hit[0], Math.min(hit[1], hit[0] + PEEK_CHARS)];
  const room = Math.max(0, PEEK_CHARS - (to - from)) / 2;
  const start = Math.max(0, from - room);
  const lead = text.slice(start, from).replace(start > 0 ? /^\S*\s/ : /^/, "");
  const tail = text.slice(to, to + room).replace(to + room < text.length ? /\s\S*$/ : /$/, "");
  return (
    <p className="cite-peek-text">
      {start > 0 && lead ? "…" : ""}
      {lead}
      <mark className="quote-hit">{text.slice(from, to)}</mark>
      {hit[1] > to ? "…" : tail}
      {hit[1] <= to && to + room < text.length ? "…" : ""}
    </p>
  );
}

function Fields({ at, claim }: { at: Located; claim?: string | null }) {
  const all = Object.entries((at.citation.evidence["fields"] ?? {}) as Record<string, unknown>).filter(
    ([, v]) => v !== null && typeof v !== "object",
  );
  const cited = all.filter(([, v]) => claim && claimHasNumber(claim, v));
  const shown = [...cited, ...all.filter((f) => !cited.includes(f))].slice(0, 4);
  return (
    <dl className="cite-peek-fields">
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{fieldLabel(k)}</dt>
          <dd>
            {cited.some(([c]) => c === k) ? (
              <mark className="quote-hit">{rawFieldValue(v)}</mark>
            ) : (
              rawFieldValue(v)
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Body({ target }: { target: CitationTarget }) {
  const [at, setAt] = useState<Located | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    locateCitation(target).then(
      (l) => live && setAt(l),
      () => live && setAt(null),
    );
    return () => {
      live = false;
    };
  }, [target]);
  const place = at ? placeOf(at) : "";
  const evidence = at?.citation.evidence ?? {};
  const said = typeof evidence["plain_query"] === "string" ? evidence["plain_query"] : "";
  return (
    <>
      <div className="cite-peek-head">
        <strong>{target.label || sourceLabel(target.source)}</strong>
        {place && <span>{place}</span>}
      </div>
      {at === undefined ? (
        <p className="cite-peek-text">Finding the passage…</p>
      ) : at === null ? (
        <p className="cite-peek-text">You can&apos;t open this source, or it is gone.</p>
      ) : evidence["text"] ? (
        <Quoted at={at} />
      ) : evidence["fields"] ? (
        <Fields at={at} claim={target.claimContext} />
      ) : said ? (
        <p className="cite-peek-text">{said}</p>
      ) : null}
    </>
  );
}

export function CitePeek({ target, children }: { target: () => CitationTarget; children: ReactElement }) {
  const [shown, setShown] = useState<CitationTarget | null>(null);
  return (
    <Tooltip.Provider delayDuration={180} skipDelayDuration={250} disableHoverableContent>
      <Tooltip.Root open={shown !== null} onOpenChange={(open) => setShown(open ? target() : null)}>
        <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            className="cite-peek"
            side="top"
            sideOffset={6}
            collisionPadding={12}
            data-testid="cite-peek"
          >
            {shown && <Body target={shown} />}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}
