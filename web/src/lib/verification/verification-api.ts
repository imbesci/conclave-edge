import type { EvidenceRef } from "@/lib/api";
import { req, enc, qs } from "../http/request";
import type {
  AnswerVerification,
  RoomVerificationSetting,
  VerificationMode,
  SendCheckView,
  WorkbookCheck,
  DeskApprovalList,
  DeskApproval,
  CitationReport,
  ModelQualityReport,
} from "@/lib/verification/verification-types";

export const verificationApi = {
  spaceStates: (spaceId: string, messageIds: string[]) =>
    req<{ messages: Record<string, AnswerVerification> }>(
      "GET",
      `/api/spaces/${enc(spaceId)}/verification${qs({ message_ids: messageIds.join(",") })}`,
    ),
  messageState: (messageId: string) =>
    req<AnswerVerification>("GET", `/api/messages/${enc(messageId)}/verification`),
  checkMessage: (messageId: string) =>
    req<AnswerVerification>("POST", `/api/messages/${enc(messageId)}/verification`),
  getRoomSetting: (spaceId: string) =>
    req<RoomVerificationSetting>("GET", `/api/spaces/${enc(spaceId)}/verification-setting`),
  setRoomSetting: (spaceId: string, mode: VerificationMode) =>
    req<RoomVerificationSetting>("PUT", `/api/spaces/${enc(spaceId)}/verification-setting`, { mode }),
  getSendCheck: (kind: "approval" | "release", subjectId: string) =>
    req<SendCheckView>("GET", `/api/send-checks/${kind}/${enc(subjectId)}`),
  acceptSendClaim: (kind: "approval" | "release", subjectId: string, n: number, reason: string) =>
    req<SendCheckView>("POST", `/api/send-checks/${kind}/${enc(subjectId)}/accept`, { n, reason }),
  retrySendCheck: (kind: "approval" | "release", subjectId: string) =>
    req<SendCheckView>("POST", `/api/send-checks/${kind}/${enc(subjectId)}/retry`),
  getWorkbookCheck: (artifactId: string) =>
    req<WorkbookCheck>("GET", `/api/artifacts/${enc(artifactId)}/workbook-check`),
  runWorkbookCheck: (artifactId: string) =>
    req<WorkbookCheck>("POST", `/api/artifacts/${enc(artifactId)}/workbook-check`),
  getDeskApprovals: (subjectKind: "message" | "artifact", subjectId: string) =>
    req<DeskApprovalList>(
      "GET",
      `/api/desk-approvals${qs({ subject_kind: subjectKind, subject_id: subjectId })}`,
    ),
  deskApprove: (subjectKind: "message" | "artifact", subjectId: string, note = "") =>
    req<{ approvals: DeskApproval[] }>("POST", "/api/desk-approvals", {
      subject_kind: subjectKind,
      subject_id: subjectId,
      note,
    }),
  withdrawDeskApproval: (deskApprovalId: string) =>
    req<{ ok: boolean }>("POST", `/api/desk-approvals/${enc(deskApprovalId)}/withdraw`),
  reportCitation: (body: { message_id: string; reason: string; claim_n?: number; evidence?: EvidenceRef }) =>
    req<{ reports: CitationReport[] }>("POST", "/api/citation-reports", body),
  modelQuality: (days: number) => req<ModelQualityReport>("GET", `/api/model-quality${qs({ days })}`),
};
