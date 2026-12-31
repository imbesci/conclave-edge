import { preview } from "@/lib/format/preview";

export function Row({
  title,
  meta,
  note,
  text,
  onOpen,
  children,
}: {
  title: string;
  meta: string[];
  note?: string;
  text: string;
  onOpen: () => void;
  children?: React.ReactNode;
}) {
  return (
    <article className="list-row is-link">
      <div className="list-row-head">
        <button type="button" className="link-cover list-row-title" onClick={onOpen}>
          {title}
        </button>
        <span className="list-row-meta">{meta.filter(Boolean).join(" · ")}</span>
      </div>
      {note && <p className="list-row-note">{note}</p>}
      <p className="list-row-text">{preview(text)}</p>
      {children && <div className="list-row-actions above">{children}</div>}
    </article>
  );
}
