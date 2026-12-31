import { List, Plus, Send, Workflow } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { SegmentedControl } from "@/components/affectui/segmented-control";
import { useFeature } from "@/lib/account/feature-flags";
import type { FeatureViewProps } from "@/lib/account/features";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import type { LibraryCalculatorDetail, CalculatorTargetsResponse } from "@/lib/calculators/library-types";
import { Page, Tabs } from "../../ui/Page";
import { Button } from "../../ui/Button";
import { BuilderContext, type Builder } from "./context";
import { DetailsTab } from "./details/DetailsTab";
import { FlowMap } from "./FlowMap";
import { itemAt } from "./model/item-lookup";
import { type ItemRef } from "./model/model-types";
import { PreviewRail } from "./PreviewRail";
import { SaveButton } from "./SaveButton";
import { TestsTab } from "./TestsTab";
import { useCalculatorDraft, type BuilderSource } from "./draft/useCalculatorDraft";
import { Worksheet } from "./Worksheet";
import { PromoteCalculatorModal } from "../promotion/PromoteCalculatorModal";

import "./builder.css";
import type { BuilderMode } from "./draft/calculator-draft-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { ScenarioDocument } from "@/lib/calculators/scenario-types";

type Tab = "build" | "tests" | "details";
type Layout = "worksheet" | "map";

const LAYOUT_KEY = "conclave.calculator-builder.layout";
const LAYOUTS: { value: Layout; label: string; icon: React.ReactNode }[] = [
  { value: "worksheet", label: "Worksheet", icon: <List size={13} /> },
  { value: "map", label: "Map", icon: <Workflow size={13} /> },
];

type BuilderTitleBarProps = {
  draft: ReturnType<typeof useCalculatorDraft>;
  layout: Layout;
  setLayout: Dispatch<SetStateAction<Layout>>;
  inRoom: boolean;
  tab: Tab;
  setTab: Dispatch<SetStateAction<Tab>>;
  back: { label: string; onClick: () => void };
  setPromoting: Dispatch<SetStateAction<boolean>>;
  blocked: boolean;
  where: string;
  tabs: (
    | { id: "build"; label: string; count?: undefined }
    | { id: "tests"; label: string; count: number }
    | { id: "details"; label: string; count?: undefined }
  )[];
};

type BuilderActionsProps = {
  draft: ReturnType<typeof useCalculatorDraft>;
  inRoom: boolean;
  setPromoting: Dispatch<SetStateAction<boolean>>;
  blocked: boolean;
  mode: BuilderMode;
  calc: LibraryCalculatorDetail | null;
};

function BuilderActions({ draft, inRoom, setPromoting, blocked, mode, calc }: BuilderActionsProps) {
  return (
    <>
      {mode === "personal" && calc && (
        <Button
          data-testid="builder-promote-btn"
          onClick={() =>
            draft.isDirty
              ? toast.error("Save your changes first, so what you share includes them.")
              : setPromoting(true)
          }
        >
          <Send size={13} /> Share
        </Button>
      )}
      {inRoom && (
        <Button disabled={draft.saving || blocked} onClick={() => void draft.savePersonal("")}>
          <Plus size={13} /> Save a copy for me
        </Button>
      )}
      {inRoom ? (
        <SaveButton
          label="Save to the room"
          askNote
          disabled={blocked}
          saving={draft.saving}
          testId="builder-save-room-btn"
          onSave={(note) => void draft.saveRoom(note)}
        />
      ) : (
        <SaveButton
          label={
            mode === "personal" && calc
              ? `Save version ${calc.active_version + 1}`
              : mode === "copy"
                ? "Save my copy"
                : "Save"
          }
          askNote={mode === "personal"}
          disabled={blocked}
          saving={draft.saving}
          testId="builder-save-btn"
          onSave={(note) => void draft.savePersonal(note)}
        />
      )}
    </>
  );
}

function BuilderTitleBar({
  draft,
  layout,
  setLayout,
  inRoom,
  tab,
  setTab,
  back,
  setPromoting,
  blocked,
  where,
  tabs,
}: BuilderTitleBarProps) {
  const { mode, calc, doc } = draft;

  return (
    <Page
      testId="calculator-builder-view"
      back={back}
      title={
        <input
          className="cb-title"
          aria-label="Calculator name"
          data-testid="builder-title"
          value={doc.title}
          maxLength={160}
          placeholder="Name this calculator"
          onChange={(e) => draft.setTitle(e.target.value)}
        />
      }
      meta={
        <>
          <span>{where}</span>
          {mode === "personal" && calc && <span>Version {calc.active_version}</span>}
          {draft.isDirty && <span data-testid="builder-unsaved">Unsaved changes</span>}
        </>
      }
      actions={
        <BuilderActions
          draft={draft}
          inRoom={inRoom}
          setPromoting={setPromoting}
          blocked={blocked}
          mode={mode}
          calc={calc}
        />
      }
      tabs={<Tabs label="Calculator" items={tabs} value={tab} onChange={setTab} />}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_280px] items-start gap-6 max-[920px]:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-4">
          {tab === "build" && (
            <>
              <SegmentedControl<Layout>
                className="self-start"
                aria-label="How to show the calculator"
                options={LAYOUTS}
                value={layout}
                onChange={setLayout}
              />
              {layout === "map" ? <FlowMap /> : <Worksheet />}
            </>
          )}
          {tab === "tests" && <TestsTab />}
          {tab === "details" && <DetailsTab />}
        </div>
        <PreviewRail onOpenTests={() => setTab("tests")} />
      </div>
    </Page>
  );
}

function useBuilderScreen(
  scenarioId: string | undefined,
  navigate: (route: AppRoute, replace?: boolean) => void,
  draft: ReturnType<typeof useCalculatorDraft>,
  setTargets: Dispatch<SetStateAction<CalculatorTargetsResponse | null>>,
): {
  layout: Layout;
  setLayout: Dispatch<SetStateAction<Layout>>;
  mode: BuilderMode;
  calc: LibraryCalculatorDetail | null;
  doc: ScenarioDocument;
  inRoom: boolean;
  tab: Tab;
  setTab: Dispatch<SetStateAction<Tab>>;
  builder: Builder;
  back: { label: string; onClick: () => void };
} {
  useEffect(
    () =>
      void calculatorLibraryApi
        .targets()
        .then(setTargets)
        .catch(() => undefined),
    [],
  );
  const [layout, setLayout] = useState<Layout>(() =>
    window.localStorage.getItem(LAYOUT_KEY) === "map" ? "map" : "worksheet",
  );
  useEffect(() => window.localStorage.setItem(LAYOUT_KEY, layout), [layout]);
  const { mode, calc, doc } = draft;
  const inRoom = mode === "room";
  const [tab, setTab] = useState<Tab>("build");
  const [selected, setSelected] = useState<ItemRef | null>(null);
  const reveal = useCallback((ref: ItemRef) => {
    setTab("build");
    setSelected(ref);
  }, []);
  useEffect(() => {
    if (!draft.loading) return;
    setSelected(null);
    setTab("build");
  }, [draft.loading]);
  const builder: Builder = {
    ...draft,
    selected: selected && itemAt(doc, selected) ? selected : null,
    select: setSelected,
    reveal,
    inRoom,
  };
  const back = inRoom
    ? {
        label: "Back to the calculator",
        onClick: () => navigate({ view: "scenario", scenarioId: scenarioId! }),
      }
    : { label: "Calculators", onClick: () => navigate({ view: "scenarios" }) };
  return { layout, setLayout, mode, calc, doc, inRoom, tab, setTab, builder, back };
}

export function CalculatorBuilderView({
  calcId,
  scenarioId,
  fromCalcId,
  spaces,
  navigate,
}: FeatureViewProps & BuilderSource) {
  const canAuthor = useFeature("calculators");
  const agentsOn = useFeature("calculators");
  const draft = useCalculatorDraft({ calcId, scenarioId, fromCalcId }, navigate);
  const [targets, setTargets] = useState<CalculatorTargetsResponse | null>(null);
  const { layout, setLayout, mode, calc, doc, inRoom, tab, setTab, builder, back } = useBuilderScreen(
    scenarioId,
    navigate,
    draft,
    setTargets,
  );
  const [promoting, setPromoting] = useState(false);
  if (!canAuthor) {
    return (
      <Page title="Calculators can’t be built here" back={back} width="text" testId="calculator-builder-view">
        <p className="m-0 text-[13.5px] leading-relaxed text-[var(--muted-text)]">
          Your administrator has switched off building calculators. You can still use the approved ones in the
          library.
        </p>
      </Page>
    );
  }
  if (draft.loading || draft.failed) {
    return (
      <Page
        title={draft.failed ? "This calculator could not be opened" : "Calculator"}
        back={back}
        busy={draft.loading}
        testId="calculator-builder-view"
      >
        {draft.failed && <div className="alert-box">{draft.failed}</div>}
      </Page>
    );
  }
  const blocked = draft.validation?.valid === false || !doc.title.trim();
  const where = inRoom ? "This room" : mode === "copy" ? `A copy of “${calc?.title}” for you` : "Only you";
  const tabs = [
    { id: "build" as const, label: "Build" },
    ...(inRoom ? [] : [{ id: "tests" as const, label: "Tests", count: draft.tests.length }]),
    { id: "details" as const, label: "Details" },
  ];
  return (
    <BuilderContext.Provider value={builder}>
      <BuilderTitleBar
        draft={draft}
        layout={layout}
        setLayout={setLayout}
        inRoom={inRoom}
        tab={tab}
        setTab={setTab}
        back={back}
        setPromoting={setPromoting}
        blocked={blocked}
        where={where}
        tabs={tabs}
      />

      {promoting && calc && (
        <PromoteCalculatorModal
          calculator={calc}
          spaces={spaces}
          divisions={targets?.divisions ?? []}
          groups={targets?.groups ?? []}
          agentsEnabled={agentsOn && (targets?.agents_enabled ?? true)}
          onClose={() => setPromoting(false)}
          onSubmitted={draft.refreshCalc}
        />
      )}
    </BuilderContext.Provider>
  );
}
