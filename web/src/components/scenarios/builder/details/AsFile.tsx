import { Button } from "@/components/ui/Button";
import { Download, Upload } from "lucide-react";
import { useState, useEffect, type Dispatch, type SetStateAction } from "react";
import { toast } from "sonner";
import { type Builder, useBuilder } from "../context";
import { Section } from "../controls";
import { coerceDocument } from "../model/model";
import { toSlug } from "../model/item-names";
import { TEXTAREA } from "./details-constants";
import type { ScenarioDocument } from "@/lib/calculators/scenario-types";

type FileOutputSettingsProps = {
  b: Builder;
  text: string | null;
  setText: Dispatch<SetStateAction<string | null>>;
  from: ScenarioDocument;
  setFrom: Dispatch<SetStateAction<ScenarioDocument>>;
  error: string;
  setError: Dispatch<SetStateAction<string>>;
  take: (raw: string, from: string) => boolean;
  download: () => void;
};

function FileOutputSettings({
  b,
  text,
  setText,
  from,
  setFrom,
  error,
  setError,
  take,
  download,
}: FileOutputSettingsProps) {
  return (
    <Section title="As a file">
      <div className="cb-card flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={download}>
            <Download size={12} /> Download
          </Button>
          <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] px-2.5 text-xs font-medium hover:bg-[var(--accent)]">
            <Upload size={12} /> Replace from a file
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void file.text().then((raw) => take(raw, `Loaded ${file.name}`) && setText(null));
              }}
            />
          </label>
          <Button
            size="sm"
            variant="ghost"
            data-testid="builder-edit-json"
            onClick={() => {
              setError("");
              setFrom(b.doc);
              setText(text === null ? JSON.stringify(b.doc, null, 2) : null);
            }}
          >
            {text === null ? "Edit as text" : "Close the text"}
          </Button>
        </div>
        {error && <div className="alert-box">{error}</div>}
        {text !== null && (
          <>
            {from !== b.doc && (
              <div className="text-[12.5px] text-[var(--warn-ink)]">
                The calculator was changed elsewhere after this text was opened. Applying the text replaces
                those changes.
              </div>
            )}
            <textarea
              rows={20}
              spellCheck={false}
              aria-label="Calculator as text"
              className={`${TEXTAREA} font-mono !text-[12px] leading-[1.5]`}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <div>
              <Button
                size="sm"
                variant="accent"
                onClick={() => {
                  setError("");
                  if (take(text, "Applied the text")) setText(null);
                }}
              >
                Apply
              </Button>
            </div>
          </>
        )}
      </div>
    </Section>
  );
}

export function AsFile() {
  const b = useBuilder();
  const [text, setText] = useState<string | null>(null);
  const [from, setFrom] = useState(b.doc);
  const untouched = text !== null && text === JSON.stringify(from, null, 2);
  useEffect(() => {
    if (text === null || from === b.doc || !untouched) return;
    setFrom(b.doc);
    setText(JSON.stringify(b.doc, null, 2));
  }, [b.doc, from, text, untouched]);
  const [error, setError] = useState("");
  const take = (raw: string, from: string): boolean => {
    try {
      const doc = coerceDocument(JSON.parse(raw));
      if (!doc) throw new Error("That is not a calculator.");
      b.replaceDoc(doc);
      b.select(null);
      toast.success(from);
      return true;
    } catch (err) {
      setError((err as Error).message || "That file could not be read.");
      return false;
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(b.doc, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), {
      href: url,
      download: `${toSlug(b.doc.title)}.scenario.json`,
    }).click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <FileOutputSettings
      b={b}
      text={text}
      setText={setText}
      from={from}
      setFrom={setFrom}
      error={error}
      setError={setError}
      take={take}
      download={download}
    />
  );
}
