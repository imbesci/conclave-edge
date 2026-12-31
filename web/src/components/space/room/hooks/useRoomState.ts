import type {
  SpaceCacheEntry,
  Message,
  Artifact,
  RoomMemory,
  Approval,
  StreamDraft,
  SpaceTaskSummary,
  SpaceDetail,
  ChannelBinding,
  Skill,
  PresenceViewer,
} from "@/lib/api";
import { useState, useRef } from "react";

export function useRoomState(initialCache: SpaceCacheEntry | undefined) {
  const [messages, setMessages] = useState<Message[]>(initialCache?.messages ?? []);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const [files, setFiles] = useState<Artifact[]>(initialCache?.files ?? []);
  const filesRef = useRef<Artifact[]>(files);
  filesRef.current = files;
  const [memories, setMemories] = useState<RoomMemory[]>(initialCache?.memories ?? []);
  const memoriesRef = useRef<RoomMemory[]>(memories);
  memoriesRef.current = memories;
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const approvalsRef = useRef<Approval[]>(approvals);
  approvalsRef.current = approvals;
  const [streams, setStreams] = useState<Record<string, StreamDraft>>({});
  const streamsRef = useRef<Record<string, StreamDraft>>(streams);
  streamsRef.current = streams;
  const [tasks, setTasks] = useState<SpaceTaskSummary[]>(initialCache?.tasks ?? []);
  const tasksRef = useRef<SpaceTaskSummary[]>(tasks);
  tasksRef.current = tasks;
  const [space, setSpace] = useState<SpaceDetail | undefined>(initialCache?.space);
  const spaceEpochRef = useRef<number | null>(null);
  const [freshTasksOf, setFreshTasksOf] = useState<string>();
  const [memoriesLoaded, setMemoriesLoaded] = useState(Boolean(initialCache?.memories));
  const [bindings, setBindings] = useState<ChannelBinding[]>(initialCache?.bindings ?? []);
  const [skills, setSkills] = useState<Skill[]>(initialCache?.skills ?? []);
  const [presence, setPresence] = useState<PresenceViewer[]>(initialCache?.presence ?? []);
  const [typing, setTyping] = useState<PresenceViewer[]>([]);
  return {
    messages,
    setMessages,
    messagesRef,
    files,
    setFiles,
    filesRef,
    memories,
    setMemories,
    memoriesRef,
    approvals,
    setApprovals,
    approvalsRef,
    streams,
    setStreams,
    streamsRef,
    tasks,
    setTasks,
    tasksRef,
    space,
    setSpace,
    spaceEpochRef,
    freshTasksOf,
    setFreshTasksOf,
    memoriesLoaded,
    setMemoriesLoaded,
    bindings,
    setBindings,
    skills,
    setSkills,
    presence,
    setPresence,
    typing,
    setTyping,
  };
}
