import { FileSourcePicker } from "@/components/sources/picker/FileSourcePicker";
import type { ComposerFilePickerProps } from "./composer-types";

export function ComposerFilePicker({
  space,
  onFilesBrought,
  sources,
  reloadSources,
  stageArtifactForSandbox,
  setPicking,
}: ComposerFilePickerProps) {
  return (
    <FileSourcePicker
      spaceId={space.space_id}
      sources={sources}
      onSourcesChanged={reloadSources}
      onClose={() => setPicking(false)}
      onBrought={(brought) => {
        for (const f of brought)
          stageArtifactForSandbox({
            artifact_id: f.artifact_id,
            name: f.name,
            kind: "",
            size_bytes: null,
            created_at: "",
            task_id: null,
          });
        onFilesBrought?.();
      }}
    />
  );
}
