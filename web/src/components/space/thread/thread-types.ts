import type { Person } from "@/lib/api";
import type { PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";
import type { AudienceMode, ReviewRole } from "@/lib/review/review-types";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { useThreadReplying } from "./hooks/useThreadReplying";

export type PendingReplyRowProps = {
  me: string;
  people: Person[];
  isPersonal: boolean;
  setText: Dispatch<SetStateAction<string>>;
  chooseAudience: (next: AudienceMode) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setRole: Dispatch<SetStateAction<ReviewRole>>;
  threadReplying: ReturnType<typeof useThreadReplying>;
  p: PendingThreadReply;
};
