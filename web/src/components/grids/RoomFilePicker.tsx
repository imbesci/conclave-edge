import { FileText, Loader2, Search } from "lucide-react";
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { startVisibleInterval } from "@/lib/visibility-poll";
import { gridsApi, type RoomFileItem } from "@/lib/grids";
import { cn, formatBytes } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { GRID_INPUT, QUEUE_BOX, QUEUE_ROW } from "./ui";

const PAGE = 200;
const MAX_FILES = 1000;
const NOTHING: ReadonlySet<string> = new Set();

type RoomFilePickerProps = {
  spaceId: string;
  heading: string;
  selected: string[];
  onChange: (next: string[] | ((prev: string[]) => string[])) => void;
  exclude?: ReadonlySet<string>;
  emptyText: string;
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
  if (file.text_state === "no_text") return <Badge variant="warning">No text found</Badge>;
  if (file.text_state === "failed") return <Badge variant="destructive">Couldn&apos;t read</Badge>;
  return <Badge variant="success">Ready</Badge>;
}

function useRoomFiles(spaceId: string, reloadKey: number) {
  const filesRef = useRef<RoomFileItem[]>([]);
  const [files, setFiles] = useState<RoomFileItem[]>([]);
  filesRef.current = files;
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const runRef = useRef(0);
  const load = useCallback(
    async (q: string, count: number, quiet = false): Promise<RoomFileItem[] | null> => {
      const run = ++runRef.current;
      if (!quiet) setLoading(true);
      try {
        const found = new Map<string, RoomFileItem>();
        let all = 0;
        for (let offset = 0; offset < Math.min(count, MAX_FILES); offset += PAGE) {
          const res = await gridsApi.listRoomFiles(spaceId, {
            q: q || undefined,
            usable: true,
            limit: PAGE,
            offset,
          });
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
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  useEffect(() => {
    const t = window.setTimeout(() => void load(trimmed, PAGE), trimmed ? 200 : 0);
    return () => window.clearTimeout(t);
  }, [load, trimmed]);
  useEffect(() => {
    if (reloadKey > 0) void load(trimmed, Math.max(PAGE, filesRef.current.length), true);
  }, [reloadKey]);
  const stillReading = files.some((f) => f.text_state === "waiting" || f.text_state === "reading");
  useEffect(() => {
    if (!stillReading) return;
    return startVisibleInterval(
      () => void load(trimmed, Math.max(PAGE, filesRef.current.length), true),
      2500,
    );
  }, [stillReading, load, trimmed]);
  return { filesRef, files, total, loading, failed, load, query, setQuery, trimmed };
}

type RoomFileListProps = {
  spaceId: string;
  onChange: (next: string[] | ((prev: string[]) => string[])) => void;
  emptyText: string;
  filesRef: RefObject<RoomFileItem[]>;
  files: RoomFileItem[];
  total: number;
  loading: boolean;
  failed: boolean;
  load: (q: string, count: number, quiet?: boolean) => Promise<RoomFileItem[] | null>;
  trimmed: string;
  offered: RoomFileItem[];
  more: boolean;
  chosen: Set<string>;
};

function RoomFileList({
  spaceId,
  onChange,
  emptyText,
  filesRef,
  files,
  total,
  loading,
  failed,
  load,
  trimmed,
  offered,
  more,
  chosen,
}: RoomFileListProps) {
  return (
    <div className={cn(QUEUE_BOX, "max-h-[240px]")}>
      {offered.map((f) => (
        <div key={f.artifact_id} className={QUEUE_ROW}>
          <label className="inline-flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
            <input
              type="checkbox"
              checked={chosen.has(f.artifact_id)}
              onChange={() =>
                onChange((prev) =>
                  prev.includes(f.artifact_id)
                    ? prev.filter((id) => id !== f.artifact_id)
                    : [...prev, f.artifact_id],
                )
              }
            />
            <FileText size={13} className="shrink-0 text-[var(--muted-text)]" />
            <span className="min-w-0 flex-1 truncate text-[var(--text)]" title={f.name}>
              {f.name}
            </span>
          </label>
          <div className="inline-flex items-center gap-1.5 shrink-0">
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
      ))}
      {offered.length === 0 && (
        <div className="lbl p-2.5">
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
        <div className={QUEUE_ROW}>
          <Button
            size="sm"
            variant="ghost"
            disabled={loading}
            onClick={() => void load(trimmed, files.length + PAGE)}
          >
            Show more files
          </Button>
          <span className="lbl">
            {files.length.toLocaleString()} of {total.toLocaleString()}
          </span>
        </div>
      )}
    </div>
  );
}

export function RoomFilePicker({
  spaceId,
  heading,
  selected,
  onChange,
  exclude = NOTHING,
  emptyText,
  reloadKey = 0,
}: RoomFilePickerProps) {
  const { filesRef, files, total, loading, failed, load, query, setQuery, trimmed } = useRoomFiles(
    spaceId,
    reloadKey,
  );
  const offered = useMemo(() => files.filter((f) => !exclude.has(f.artifact_id)), [files, exclude]);
  const more = files.length < Math.min(total, MAX_FILES);
  useEffect(() => {
    if (!loading && !failed && more && offered.length === 0) void load(trimmed, files.length + PAGE, true);
  }, [loading, failed, more, offered.length, files.length, load, trimmed]);
  const [selectingAll, setSelectingAll] = useState(false);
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
    <div className="flex flex-col gap-2" data-testid="room-file-picker">
      <div className="room-file-picker-head flex items-center justify-between gap-2 flex-wrap">
        <div className="text-[13px] font-semibold">
          {heading} ({selected.length.toLocaleString()} selected)
        </div>
        <div className="flex gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            disabled={selectingAll || offered.length === 0}
            onClick={() => void selectAll()}
          >
            {selectingAll ? "Selecting…" : trimmed ? "Select all found" : "Select all"}
          </Button>
          <Button size="sm" variant="ghost" disabled={selected.length === 0} onClick={() => onChange([])}>
            Clear
          </Button>
        </div>
      </div>
      <label className="relative block">
        <Search
          size={13}
          aria-hidden
          className="absolute left-[9px] top-1/2 -translate-y-1/2 text-[var(--muted-text)] pointer-events-none"
        />
        <input
          className={cn(GRID_INPUT, "pl-7")}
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
      <RoomFileList
        spaceId={spaceId}
        onChange={onChange}
        emptyText={emptyText}
        filesRef={filesRef}
        files={files}
        total={total}
        loading={loading}
        failed={failed}
        load={load}
        trimmed={trimmed}
        offered={offered}
        more={more}
        chosen={chosen}
      />
    </div>
  );
}
