import { useRef, useState } from "react";
import type { SpaceAsideProps } from "../space-aside-props";
import { useAsideActions } from "./useAsideActions";
import { useAsideContent } from "./useAsideContent";
import { useAsideTabs } from "./useAsideTabs";
import { useNewPin } from "./useNewPin";

export function useAsideLists(props: SpaceAsideProps, asideTabs: ReturnType<typeof useAsideTabs>) {
  const { closed, canSandboxPython, setPinFormOpen, asideScrollRef, asideWidth, setAsideWidth, setResizing } =
    asideTabs;
  const {
    space,
    files,
    tasks,
    approvals,
    questions = [],
    presence,
    onOpenArtifact,
    onAttachArtifactToSandbox,
    onMemoriesChanged,
    onDeleteMemory,
    onRemoveScenario,
    onBindingsChanged,
  } = props;
  const asideContent = useAsideContent({
    space,
    files,
    approvals,
    questions,
    asideWidth,
    setAsideWidth,
    setResizing,
  });
  const { fileTextStates } = asideContent;
  const onlineIds = new Set(presence.map((p) => p.principal_id));
  const activeTasks = tasks.filter(
    (t) => !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status),
  );
  const allRecentTasks = tasks.slice(0, 30);
  const newPin = useNewPin(space, onMemoriesChanged, setPinFormOpen);

  const calcHeadingRef = useRef<HTMLSpanElement>(null);
  const [removingScenarioId, setRemovingScenarioId] = useState<string | null>(null);
  const asideActions = useAsideActions({
    space,
    onOpenArtifact,
    onAttachArtifactToSandbox,
    onMemoriesChanged,
    onDeleteMemory,
    onRemoveScenario,
    onBindingsChanged,
    closed,
    canSandboxPython,
    asideScrollRef,
    calcHeadingRef,
    removingScenarioId,
    setRemovingScenarioId,
    fileTextStates,
  });
  return {
    asideContent,
    onlineIds,
    activeTasks,
    allRecentTasks,
    newPin,
    calcHeadingRef,
    removingScenarioId,
    asideActions,
  };
}
