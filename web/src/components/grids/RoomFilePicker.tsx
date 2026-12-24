import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileText, Loader2, Search } from "lucide-react";
import { gridsApi, type RoomFileItem } from "@/lib/grids";
import { formatBytes } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

const PAGE = 200;
/** A grid holds at most this many files, so "Select all" never needs more. */
const MAX_FILES = 1000;

type RoomFilePickerProps = {
  spaceId: string;
  heading: string;
  selected: string[];
  onChange: (next: string[] | ((prev: string[]) => string[])) => void;
  /** Files already in the grid: never offered. */
  exclude?: ReadonlySet<string>;
  emptyText: string;
  /** Change this to load the list again, e.g. after an upload. */
  reloadKey?: number;
};

function FileStateBadge({ file }: { file: RoomFileItem }) {
  if (file.text_state === "waiting") return <Badge variant="secondary">Waiting</Badge>;
  if (file.text_state === "reading") {
    return (
      <Badge variant="accent">
        <Loader2 size={10} className="animate-spin" />
        Reading{file.pages_read ? ` p. ${file.pages_read}` : "…"}
      </Badge>
    );
  }
  if (file.text_state === "no_text") return <Badge variant="warning">Scan (no text)</Badge>;
  if (file.text_state === "failed") return <Badge variant="destructive">Couldn&apos;t read</Badge>;
  return <Badge variant="success">Ready</Badge>;
}

const NOTHING: ReadonlySet<string> = new Set();

/** Every usable file in a room, found by typing part of its name, a page at a time. */
export function RoomFilePicker({
  spaceId,
  heading,
  selected,
  onChange,
  exclude = NOTHING,
  emptyText,
  reloadKey = 0,
}: RoomFilePickerProps) {
  const [query, setQuery] = useState("");
  const [files, setFiles] = useState<RoomFileItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const runRef = useRef(0);
  const filesRef = useRef<RoomFileItem[]>([]);
  filesRef.current = files;

  /** Load the first `count` files that match. A newer call (typing, another room) makes this one void. */
  const load = useCallback(
    async (q: string, count: number, quiet = false): Promise<RoomFileItem[] | null> => {
      const run = ++runRef.current;
      if (!quiet) setLoading(true);
      try {
        const found = new Map<string, RoomFileItem>();
        let all = 0;
        for (let offset = 0; offset < Math.min(count, MAX_FILES); offset += PAGE) {
          const res = await gridsApi.listRoomFiles(spaceId, { q: q || undefined, usable: true, limit: PAGE, offset });
          if (runRef.current !== run) return null;
          for (const f of res.files) found.set(f.artifact_id, f);
          all = res.total;
          if (res.files.length < PAGE || offset + PAGE >= all) break;
        }
        const list = [...found.values()];
        setFiles(list);
        setTotal(all);
        setFailed(false);
        return list;
      } catch {
        if (runRef.current === run && !quiet) setFailed(true);
        return null;
      } finally {
        if (runRef.current === run) setLoading(false);
      }
    },
    [spaceId],
  );

  const trimmed = query.trim();
  useEffect(() => {
    const t = window.setTimeout(() => void load(trimmed, PAGE), trimmed ? 200 : 0);
    return () => window.clearTimeout(t);
  }, [load, trimmed]);

  useEffect(() => {
    if (reloadKey > 0) void load(trimmed, Math.max(PAGE, filesRef.current.length), true);
    // Only an upload reloads here; typing has its own effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  const stillReading = files.some((f) => f.text_state === "waiting" || f.text_state === "reading");
  useEffect(() => {
    if (!stillReading) return;
    const t = window.setInterval(
      () => void load(trimmed, Math.max(PAGE, filesRef.current.length), true),
      2500,
    );
    return () => window.clearInterval(t);
  }, [stillReading, load, trimmed]);

  const offered = useMemo(() => files.filter((f) => !exclude.has(f.artifact_id)), [files, exclude]);
  const more = files.length < Math.min(total, MAX_FILES);

  // A page made up only of files that are already in the grid would look like "nothing left": go on to the next.
  useEffect(() => {
    if (!loading && !failed && more && offered.length === 0) void load(trimmed, files.length + PAGE, true);
  }, [loading, failed, more, offered.length, files.length, load, trimmed]);

  const selectAll = async () => {
    setSelectingAll(true);
    const list = more ? await load(trimmed, MAX_FILES, true) : files;
    if (list) {
      const ids = list.filter((f) => !exclude.has(f.artifact_id)).map((f) => f.artifact_id);
      onChange((prev) => [...new Set([...prev, ...ids])].slice(0, MAX_FILES));
    }
    setSelectingAll(false);
  };

  const chosen = new Set(selected);
  return (
    <div className="room-file-picker" data-testid="room-file-picker">
      <div className="room-file-picker-head">
        <div style={{ fontSize: 13, fontWeight: 600 }}>
          {heading} ({selected.length.toLocaleString()} selected)
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <Button size="sm" variant="ghost" disabled={selectingAll || offered.length === 0} onClick={() => void selectAll()}>
            {selectingAll ? "Selecting…" : trimmed ? "Select all found" : "Select all"}
          </Button>
          <Button size="sm" variant="ghost" disabled={selected.length === 0} onClick={() => onChange([])}>
            Clear
          </Button>
        </div>
      </div>
      <label className="room-file-picker-search">
        <Search size={13} aria-hidden />
        <input
          className="grids-input"
          type="search"
          placeholder="Find a file by name"
          aria-label="Find a file by name"
          value={query}
          maxLength={200}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.preventDefault();
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
              setQuery("");
            }
          }}
        />
      </label>
      <div className="bulk-queue" style={{ maxHeight: 240 }}>
        {offered.map((f) => {
          const checked = chosen.has(f.artifact_id);
          return (
            <div key={f.artifact_id} className="bulk-queue-row">
              <label className="room-file-picker-row">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    onChange((prev) =>
                      prev.includes(f.artifact_id)
                        ? prev.filter((id) => id !== f.artifact_id)
                        : [...prev, f.artifact_id],
                    )
                  }
                />
                <FileText size={13} className="shrink-0" style={{ color: "var(--muted-text)" }} />
                <span className="bulk-queue-name" title={f.name}>
                  {f.name}
                </span>
              </label>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                {f.page_count ? <span className="lbl">{f.page_count}p</span> : null}
                {f.size_bytes ? <span className="lbl">{formatBytes(f.size_bytes)}</span> : null}
                <FileStateBadge file={f} />
                {f.text_state === "failed" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void gridsApi
                        .readFileAgain(spaceId, f.artifact_id)
                        .then(() => load(trimmed, Math.max(PAGE, filesRef.current.length), true))
                        .catch(() => undefined)
                    }
                  >
                    Retry
                  </Button>
                )}
              </div>
            </div>
          );
        })}
        {offered.length === 0 && (
          <div className="lbl" style={{ padding: 10 }}>
            {loading || more
              ? "Loading files…"
              : failed
                ? "The files couldn't be loaded. Check your connection and try again."
                : trimmed
                  ? `No file name contains “${trimmed}”.`
                  : emptyText}
          </div>
        )}
        {more && offered.length > 0 && (
          <div className="bulk-queue-row">
            <Button size="sm" variant="ghost" disabled={loading} onClick={() => void load(trimmed, files.length + PAGE)}>
              Show more files
            </Button>
            <span className="lbl">
              {files.length.toLocaleString()} of {total.toLocaleString()}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
