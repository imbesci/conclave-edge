import type { DiffResult, DiffHunk } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { DiffFileJump } from "./diff-types";

type DiffHunksProps = {
  onOpenFile: ((jump: DiffFileJump) => void) | undefined;
  diff: DiffResult;
  leftArtifactId: string | null;
  rightArtifactId: string | null;
  layout: "split" | "unified";
  hk: DiffHunk;
};
export function DiffHunks({ onOpenFile, diff, leftArtifactId, rightArtifactId, layout, hk }: DiffHunksProps) {
  return (
    <section className="diff-hunk">
      <div className="diff-hunk-bar">
        <span className="mono" style={{ fontSize: 11.5 }}>
          @@ L{hk.left_start} → R{hk.right_start} @@
        </span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {diff.kind === "files" && leftArtifactId && hk.left_page && onOpenFile && (
            <button
              className="link-btn"
              type="button"
              style={{ fontSize: 11.5 }}
              onClick={() => onOpenFile({ artifactId: leftArtifactId, page: hk.left_page })}
            >
              Left p.{hk.left_page}
            </button>
          )}
          {diff.kind === "files" && rightArtifactId && hk.right_page && onOpenFile && (
            <button
              className="link-btn"
              type="button"
              style={{ fontSize: 11.5 }}
              onClick={() =>
                onOpenFile({
                  artifactId: rightArtifactId,
                  page: hk.right_page,
                })
              }
            >
              Right p.{hk.right_page}
            </button>
          )}
        </div>
      </div>
      {layout === "split" ? (
        <div className="diff-split">
          {hk.rows.map((r, rIdx) => (
            <div key={rIdx} style={{ display: "contents" }}>
              <div className={cn("diff-cell", (r.kind === "delete" || r.kind === "replace") && "diff-del")}>
                <span className="diff-ln">{r.left_line ?? ""}</span>
                <span className="diff-txt">{r.left_text}</span>
              </div>
              <div className={cn("diff-cell", (r.kind === "insert" || r.kind === "replace") && "diff-add")}>
                <span className="diff-ln">{r.right_line ?? ""}</span>
                <span className="diff-txt">{r.right_text}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="diff-unified">
          {hk.rows.map((r, rIdx) =>
            r.kind === "equal" ? (
              <div key={rIdx} className="diff-cell">
                <span className="diff-ln">{r.left_line}</span>
                <span className="diff-ln">{r.right_line}</span>
                <span className="diff-txt"> {r.left_text}</span>
              </div>
            ) : (
              <div key={rIdx} style={{ display: "contents" }}>
                {r.left_line !== null && (
                  <div className="diff-cell diff-del">
                    <span className="diff-ln">{r.left_line}</span>
                    <span className="diff-ln" />
                    <span className="diff-txt">− {r.left_text}</span>
                  </div>
                )}
                {r.right_line !== null && (
                  <div className="diff-cell diff-add">
                    <span className="diff-ln" />
                    <span className="diff-ln">{r.right_line}</span>
                    <span className="diff-txt">+ {r.right_text}</span>
                  </div>
                )}
              </div>
            ),
          )}
        </div>
      )}
    </section>
  );
}
