import { AppWindow } from "lucide-react";
import { useContext, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import type { Artifact } from "@/lib/api";
import { NavigateContext } from "@/lib/navigation/navigate-context";
import { pagesApi, type PageInfo } from "@/lib/pages/pages-api";
import { useSpace } from "@/lib/rooms/space-context";
import { Modal } from "../../ui/Modal";
import { Input } from "../../ui/Input";
import { Button } from "../../ui/Button";

export function ArtifactPageAction({ artifact }: { artifact: Artifact }) {
  const { spaceId } = useSpace();
  const navigate = useContext(NavigateContext);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [into, setInto] = useState("");
  const [mine, setMine] = useState<PageInfo[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle((artifact.title || artifact.name).replace(/\.html?$/i, "").slice(0, 160));
    setInto("");
    pagesApi
      .list()
      .then((all) => setMine(all.filter((p) => p.is_owner && !p.archived && p.space_id === spaceId)))
      .catch(() => setMine([]));
  }, [open, artifact, spaceId]);

  if (artifact.render_mode !== "html") return null;

  const publish = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const made = await pagesApi.publish(spaceId, {
        artifact_id: artifact.artifact_id,
        title: title.trim(),
        ...(into ? { page_id: into } : {}),
      });
      setOpen(false);
      navigate({ view: "page", pageId: made.page_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not publish this page.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <AppWindow size={13} />
        Publish
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Publish as a page"
        size="sm"
        onSubmit={(e) => void publish(e)}
        footer={
          <Button type="submit" variant="accent" disabled={busy || !title.trim()}>
            {busy ? "Publishing…" : "Publish"}
          </Button>
        }
      >
        <label className="flex flex-col gap-1.5 text-[13px]">
          Name
          <Input
            className="!h-9"
            value={title}
            maxLength={160}
            onChange={(e) => setTitle(e.target.value)}
            autoFocus
          />
        </label>
        {mine.length > 0 && (
          <label className="flex flex-col gap-1.5 text-[13px]">
            Publish to
            <select
              className="version-select !h-9 !text-[13px]"
              value={into}
              onChange={(e) => setInto(e.target.value)}
            >
              <option value="">A new page</option>
              {mine.map((p) => (
                <option key={p.page_id} value={p.page_id}>
                  New version of {p.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="lbl leading-[1.5]">
          It gets a link of its own. People in this session who can read its data can open it.
        </p>
      </Modal>
    </>
  );
}
