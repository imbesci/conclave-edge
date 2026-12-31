import type { ProofTarget } from "@/components/verification/proof/ProofContext";
import type { ArtifactDrawerHandle } from "@/components/viewers/artifact/artifact-drawer-props";
import type { DiffRequest } from "@/components/viewers/diff/diff-types";
import type { Message } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { useState, useRef } from "react";
import type { AsideTab } from "../../aside/aside-types";

export function usePanelState() {
  const [asideTab, setAsideTab] = useState<AsideTab>("overview");
  const [threadRoot, setThreadRoot] = useState<Message | null>(null);
  const [focusNotice, setFocusNotice] = useState<string | null>(null);
  const [focusThreadReplyId, setFocusThreadReplyId] = useState<string | null>(null);
  const [citationTarget, setCitationTarget] = useState<CitationTarget | null>(null);
  const [proofTarget, setProofTarget] = useState<ProofTarget | null>(null);
  const [lineageReq, setLineageReq] = useState<{
    messageId?: string;
    artifactId?: string;
    taskId?: string;
  } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [divergeMessage, setDivergeMessage] = useState<Message | null>(null);
  const [divergePrompt, setDivergePrompt] = useState("");
  const [divergeName, setDivergeName] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
  const [diverging, setDiverging] = useState(false);
  const [artifactFull, setArtifactFull] = useState(false);
  const returnThreadRef = useRef<Message | null>(null);
  const proofReturnFocusRef = useRef<HTMLElement | null>(null);
  const citationSeqRef = useRef(0);
  const artifactDrawerRef = useRef<ArtifactDrawerHandle>(null);
  return {
    asideTab,
    setAsideTab,
    threadRoot,
    setThreadRoot,
    focusNotice,
    setFocusNotice,
    focusThreadReplyId,
    setFocusThreadReplyId,
    citationTarget,
    setCitationTarget,
    proofTarget,
    setProofTarget,
    lineageReq,
    setLineageReq,
    renaming,
    setRenaming,
    divergeMessage,
    setDivergeMessage,
    divergePrompt,
    setDivergePrompt,
    divergeName,
    setDivergeName,
    inviteOpen,
    setInviteOpen,
    diffReq,
    setDiffReq,
    diverging,
    setDiverging,
    artifactFull,
    setArtifactFull,
    returnThreadRef,
    proofReturnFocusRef,
    citationSeqRef,
    artifactDrawerRef,
  };
}
