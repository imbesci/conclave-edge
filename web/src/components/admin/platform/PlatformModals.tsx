import { Modal } from "@/components/ui/Modal";
import type { CatalogServer, ToolChoices } from "@/lib/agents/tool-choice";
import type { ModelPoolProvider } from "@/lib/api";
import type { Dispatch, SetStateAction, JSX, ReactElement } from "react";
import { ToolPicker } from "../pickers/ToolPicker";
import { useModelPickers } from "./hooks/useModelPickers";
import { ModelPoolEditor } from "./model-pool/ModelPoolEditor";
import { readPool, poolKey } from "./platform-helpers";
import type { Open, PlatformForm } from "./platform-types";
import { ExportStopWordsModal } from "./ExportStopWordsModal";
import { usePlatformSettings } from "./hooks/usePlatformSettings";
import { ModeInstructionsModal } from "./ModeInstructionsModal";
import { OpenrouterKeyModal } from "./OpenrouterKeyModal";

type AgentToolsModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  servers: CatalogServer[] | null;
  noCatalog: boolean;
  tools: ToolChoices | null;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  done: JSX.Element;
};
export function AgentToolsModal({
  may,
  servers,
  noCatalog,
  tools,
  open,
  setOpen,
  done,
}: AgentToolsModalProps) {
  return (
    <Modal
      open={open === "tools"}
      onOpenChange={(v) => !v && setOpen(null)}
      title="Tools agents can use"
      footer={done}
    >
      <span className="lbl">
        What you turn off here is off in every room, for everybody. A division can turn off more for itself.
      </span>
      {servers && tools ? (
        <ToolPicker servers={servers} choices={tools} disabled={!may.safety} />
      ) : (
        <span className="lbl">
          {noCatalog ? "The list of tools didn’t load. Refresh the page and try again." : "Loading…"}
        </span>
      )}
    </Modal>
  );
}
type ModelPoolModalProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  flagged: { unavailable: string[]; unpriced: string[] };
  setPoolTab: Dispatch<SetStateAction<ModelPoolProvider | null>>;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  modelPickers: ReturnType<typeof useModelPickers>;
};
export function ModelPoolModal({
  may,
  form,
  set,
  flagged,
  setPoolTab,
  open,
  setOpen,
  modelPickers,
}: ModelPoolModalProps) {
  const { shownPool, inUse, done } = modelPickers;

  return (
    <Modal
      open={open === "models"}
      onOpenChange={(v) => !v && setOpen(null)}
      title="Models people can pick"
      footer={done}
    >
      <ModelPoolEditor
        provider={shownPool}
        onProvider={inUse ? undefined : setPoolTab}
        pool={readPool(form, shownPool)}
        onChange={(pool) => set(poolKey(shownPool), JSON.stringify(pool))}
        lead={form.lead_model}
        specialist={form.specialist_model}
        unavailable={flagged.unavailable}
        unpriced={flagged.unpriced}
        disabled={!may.models}
      />
    </Modal>
  );
}
type ExportStopWordsProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  platformSettings: ReturnType<typeof usePlatformSettings>;
  done: ReactElement;
};
function ExportStopWords({ may, platformSettings, done }: ExportStopWordsProps) {
  const { exportCheck, sample, setSample, exportTrial, setExport, open, setOpen } = platformSettings;
  return (
    <ExportStopWordsModal
      may={may}
      exportCheck={exportCheck}
      sample={sample}
      setSample={setSample}
      exportTrial={exportTrial}
      setExport={setExport}
      open={open}
      setOpen={setOpen}
      done={done}
    />
  );
}
type PoolDialogProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  form: PlatformForm;
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  modelPickers: ReturnType<typeof usePlatformSettings>["modelPickers"];
  flagged: { unavailable: string[]; unpriced: string[] };
  setPoolTab: Dispatch<SetStateAction<ModelPoolProvider | null>>;
};
function PoolDialog({ may, form, set, open, setOpen, modelPickers, flagged, setPoolTab }: PoolDialogProps) {
  return (
    <ModelPoolModal
      may={may}
      form={form}
      set={set}
      flagged={flagged}
      setPoolTab={setPoolTab}
      open={open}
      setOpen={setOpen}
      modelPickers={modelPickers}
    />
  );
}
type ModeDialogProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  set: <K extends keyof PlatformForm>(field: K, value: PlatformForm[K]) => void;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  prompt: ReturnType<typeof usePlatformSettings>["prompt"];
  promptText: string;
  builtIn: string | undefined;
  done: ReactElement;
};
function ModeDialog({ may, set, setOpen, prompt, promptText, builtIn, done }: ModeDialogProps) {
  return (
    <ModeInstructionsModal
      may={may}
      set={set}
      setOpen={setOpen}
      prompt={prompt}
      promptText={promptText}
      builtIn={builtIn}
      done={done}
    />
  );
}
type PlatformModalsProps = {
  may: { models: boolean; safety: boolean; relax: boolean; keys: boolean };
  platformSettings: ReturnType<typeof usePlatformSettings>;
  tools: ToolChoices | null;
};
export function PlatformModals({ may, platformSettings, tools }: PlatformModalsProps) {
  const {
    form,
    set,
    orSecret,
    open,
    setOpen,
    prompt,
    promptText,
    builtIn,
    modelPickers,
    platformFormState,
    toolCatalog,
    platformActions,
  } = platformSettings;
  const { flagged, setPoolTab } = platformFormState;
  const { servers, failed: noCatalog } = toolCatalog;
  const { savingKey, runKeyOp } = platformActions;
  const { done, openrouterKey, setOpenrouterKey } = modelPickers;
  return (
    <>
      <AgentToolsModal
        may={may}
        servers={servers}
        noCatalog={noCatalog}
        tools={tools}
        open={open}
        setOpen={setOpen}
        done={done}
      />

      <ExportStopWords may={may} platformSettings={platformSettings} done={done} />

      <PoolDialog
        may={may}
        form={form}
        set={set}
        open={open}
        setOpen={setOpen}
        modelPickers={modelPickers}
        flagged={flagged}
        setPoolTab={setPoolTab}
      />

      <ModeDialog
        may={may}
        set={set}
        setOpen={setOpen}
        prompt={prompt}
        promptText={promptText}
        builtIn={builtIn}
        done={done}
      />

      <OpenrouterKeyModal
        savingKey={savingKey}
        runKeyOp={runKeyOp}
        orSecret={orSecret}
        open={open}
        setOpen={setOpen}
        openrouterKey={openrouterKey}
        setOpenrouterKey={setOpenrouterKey}
      />
    </>
  );
}
