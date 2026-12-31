import { api } from "@/lib/api";
import { useState, useEffect } from "react";

export function InlineImageCard({
  artifactId,
  name,
  onOpen,
}: {
  artifactId: string;
  name: string;
  onOpen: (id: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    void api
      .artifactBytes(artifactId)
      .then(({ bytes, contentType }) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(new Blob([bytes], { type: contentType || "image/png" }));
        setUrl(objectUrl);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [artifactId]);

  if (failed) return null;
  return (
    <div className="inline-img-card" onClick={() => onOpen(artifactId)}>
      {url ? (
        <img src={url} alt={name} />
      ) : (
        <div className="lbl" style={{ padding: 12 }}>
          Loading {name}…
        </div>
      )}
      <div className="inline-img-cap">
        <span>{name}</span>
        <span className="lbl">Open</span>
      </div>
    </div>
  );
}
