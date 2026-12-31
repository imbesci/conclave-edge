import type { Dispatch, SetStateAction } from "react";
import { useSourceForm } from "./hooks/useSourceForm";
import { EMPTY_SOURCE } from "./workflows-types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { SourceScopeFields } from "./SourceScopeFields";

export type NewSourceModalProps = {
  isPlatformAdmin: boolean;
  sourceForm: ReturnType<typeof useSourceForm>;
  srcSaving: boolean;
  handleCreateSource: (e: React.FormEvent) => Promise<void>;
};
type SourceAuthFieldsProps = {
  srcForm: typeof EMPTY_SOURCE;
  setSrcForm: Dispatch<SetStateAction<typeof EMPTY_SOURCE>>;
};
export function SourceAuthFields({ srcForm, setSrcForm }: SourceAuthFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Webhook Authentication</span>
        <select
          value={srcForm.auth_mode}
          onChange={(e) =>
            setSrcForm((f) => ({ ...f, auth_mode: e.target.value as "hmac_sha256" | "bearer_secret" }))
          }
        >
          <option value="hmac_sha256">HMAC-SHA256 Signature</option>
          <option value="bearer_secret">Bearer Secret Header</option>
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Signature Header Name</span>
        <input
          value={srcForm.signature_header}
          onChange={(e) => setSrcForm((f) => ({ ...f, signature_header: e.target.value }))}
          placeholder="X-Conclave-Signature or Stripe-Signature"
        />
      </label>
    </div>
  );
}
type SourceIdentityFieldsProps = {
  srcForm: typeof EMPTY_SOURCE;
  setSrcForm: Dispatch<SetStateAction<typeof EMPTY_SOURCE>>;
};

function SourceIdentityFields({ srcForm, setSrcForm }: SourceIdentityFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Source ID (optional slug)</span>
        <input
          value={srcForm.source_id}
          onChange={(e) => setSrcForm((f) => ({ ...f, source_id: e.target.value }))}
          placeholder="docusign_deals"
        />
      </label>
      <label className="form-field">
        <span className="lbl">Display name *</span>
        <input
          required
          value={srcForm.display_name}
          onChange={(e) => setSrcForm((f) => ({ ...f, display_name: e.target.value }))}
          placeholder="DocuSign Engagement Letters"
        />
      </label>
    </div>
  );
}

type SourceEventFieldsProps = {
  srcForm: typeof EMPTY_SOURCE;
  setSrcForm: Dispatch<SetStateAction<typeof EMPTY_SOURCE>>;
};

function SourceEventFields({ srcForm, setSrcForm }: SourceEventFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">JSON path for event type</span>
        <input
          value={srcForm.event_type_path}
          onChange={(e) => setSrcForm((f) => ({ ...f, event_type_path: e.target.value }))}
          placeholder="e.g. event or meta.type"
        />
      </label>
      <label className="form-field">
        <span className="lbl">Default event type</span>
        <input
          value={srcForm.default_event_type}
          onChange={(e) => setSrcForm((f) => ({ ...f, default_event_type: e.target.value }))}
          placeholder="engagement_letter.signed"
        />
      </label>
    </div>
  );
}

export function NewSourceModal({
  isPlatformAdmin,
  sourceForm,
  srcSaving,
  handleCreateSource,
}: NewSourceModalProps) {
  const { srcForm, setSrcForm, srcModalOpen, setSrcModalOpen } = sourceForm;

  return (
    <Modal
      open={srcModalOpen}
      onOpenChange={setSrcModalOpen}
      title="New event source"
      formId="src-create-form"
      onSubmit={(e) => void handleCreateSource(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setSrcModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={srcSaving}>
            {srcSaving ? "Saving…" : "Save Event Source"}
          </Button>
        </>
      }
    >
      <SourceIdentityFields srcForm={srcForm} setSrcForm={setSrcForm} />

      <SourceAuthFields srcForm={srcForm} setSrcForm={setSrcForm} />

      <label className="form-field">
        <span className="lbl">Timestamp Header (optional, replay window)</span>
        <input
          value={srcForm.timestamp_header}
          onChange={(e) => setSrcForm((f) => ({ ...f, timestamp_header: e.target.value }))}
          placeholder="e.g. X-Conclave-Timestamp"
        />
      </label>

      <SourceScopeFields isPlatformAdmin={isPlatformAdmin} sourceForm={sourceForm} />

      <label className="form-field">
        <span className="lbl">Signing / Bearer Secret (AES-256-GCM write-only, min 8 chars) *</span>
        <input
          required
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={srcForm.secret}
          onChange={(e) => setSrcForm((f) => ({ ...f, secret: e.target.value }))}
          placeholder="Paste webhook signing secret…"
        />
      </label>

      <SourceEventFields srcForm={srcForm} setSrcForm={setSrcForm} />

      <div className="form-row-2">
        <label className="form-field">
          <span className="lbl">JSON path for subject / entity</span>
          <input
            value={srcForm.subject_path}
            onChange={(e) => setSrcForm((f) => ({ ...f, subject_path: e.target.value }))}
            placeholder="e.g. data.deal_name"
          />
        </label>
        <label className="form-field">
          <span className="lbl">JSON path for idempotency key</span>
          <input
            value={srcForm.idempotency_path}
            onChange={(e) => setSrcForm((f) => ({ ...f, idempotency_path: e.target.value }))}
            placeholder="e.g. event_id"
          />
        </label>
      </div>
    </Modal>
  );
}
