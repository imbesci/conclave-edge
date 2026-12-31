import { Button } from "@/components/ui/Button";
import type { DrawerTab } from "./artifact-types";
import type { useDrawerPreview } from "./hooks/useDrawerPreview";

type ArtifactNoticesProps = {
  loading: boolean;
  error: string | undefined;
  hasArtifact: boolean;
  tab: DrawerTab;
  textFailed: boolean;
  drawerPreview: ReturnType<typeof useDrawerPreview>;
};

export function ArtifactNotices({
  loading,
  error,
  hasArtifact,
  tab,
  textFailed,
  drawerPreview,
}: ArtifactNoticesProps) {
  const { textInexact, contentLoading, setContentTry } = drawerPreview;

  if (loading || error || !hasArtifact) {
    return (
      <>
        {loading && <LoadingNotice text="Loading document…" />}
        {error && (
          <div className="alert-box" style={{ margin: 14 }}>
            {error}
          </div>
        )}
      </>
    );
  }
  return (
    <>
      {(tab === "preview" || tab === "edit") && !contentLoading && textFailed && (
        <div className="alert-box" role="alert" style={{ margin: 14 }}>
          <div style={{ marginBottom: 8 }}>
            This file's text could not be loaded, so it can't be shown or edited yet.
          </div>
          <Button size="sm" variant="outline" onClick={() => setContentTry((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}
      {tab === "edit" && textInexact && (
        <div className="alert-box" role="alert" style={{ margin: 14 }}>
          This file isn't valid UTF-8 text and can't be edited here. Save it as UTF-8 and upload it again to
          edit it.
        </div>
      )}
      {tab === "edit" && contentLoading && <LoadingNotice text="Loading text…" />}
    </>
  );
}

function LoadingNotice({ text }: { text: string }) {
  return (
    <div className="office-loading">
      <span className="dot running" />
      <span>{text}</span>
    </div>
  );
}
