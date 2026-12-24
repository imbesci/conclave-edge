import { Code2, Shield } from "lucide-react";
import { useMemo, useState } from "react";

import { buildSandboxedSrcDoc } from "@/lib/sandbox-html";

export function SandboxedArtifactFrame({
  content,
  mode = "html",
  title,
}: {
  content: string;
  mode?: "html" | "svg";
  title?: string;
}) {
  const [view, setView] = useState<"preview" | "source">("preview");
  const [copied, setCopied] = useState(false);

  const srcDoc = useMemo(() => buildSandboxedSrcDoc(content, mode), [content, mode]);

  const copy = () => {
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="sandbox-frame-wrap">
      <div className="sandbox-bar">
        <span className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Shield size={13} color="var(--ok)" />
          Isolated sandbox · scripts disabled · zero network
        </span>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button
            className="btn small"
            type="button"
            onClick={() => setView((v) => (v === "preview" ? "source" : "preview"))}
          >
            <Code2 size={13} />
            {view === "preview" ? "Source" : "Preview"}
          </button>
          <button className="btn small" type="button" onClick={copy}>
            {copied ? "Copied ✓" : "Copy"}
          </button>
        </div>
      </div>

      {view === "source" ? (
        <pre className="sandbox-source">
          <code>{content}</code>
        </pre>
      ) : (
        <iframe
          className="sandbox-iframe"
          sandbox=""
          referrerPolicy="no-referrer"
          title={title || (mode === "svg" ? "Sandboxed SVG preview" : "Sandboxed HTML preview")}
          srcDoc={srcDoc}
        />
      )}
    </div>
  );
}
