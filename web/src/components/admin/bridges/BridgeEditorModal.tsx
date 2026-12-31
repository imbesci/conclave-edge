import type { ChannelBindingForm } from "./bridge-types";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { Space, ChannelBinding } from "@/lib/api";
import { Plus, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { useBridgeActions } from "./useBridgeActions";
import { PersonPick } from "../pickers/AdminPickers";
import { PickField } from "../pickers/AdmissionPicker";
import { AdminToggle } from "../shared/AdminToggle";
import { AdminField } from "../shared/AdminFields";
import { nextUserKey } from "./bridges-constants";

export function channelIdFrom(text: string): string {
  const part = /\/channel\/([^/?#]+)/.exec(text)?.[1] ?? text;
  try {
    return /%/.test(part) ? decodeURIComponent(part) : part;
  } catch {
    return part;
  }
}
type BridgeEditorModalProps = {
  spaces: Space[];
  modalOpen: boolean;
  setModalOpen: Dispatch<SetStateAction<boolean>>;
  editing: ChannelBinding | null;
  form: ChannelBindingForm;
  setForm: Dispatch<SetStateAction<ChannelBindingForm>>;
  bridgeActions: ReturnType<typeof useBridgeActions>;
};
type ChannelIdentityFieldsProps = {
  editing: ChannelBinding | null;
  form: ChannelBindingForm;
  setForm: Dispatch<SetStateAction<ChannelBindingForm>>;
};

function ChannelIdentityFields({ editing, form, setForm }: ChannelIdentityFieldsProps) {
  return (
    <div className="form-row-2">
      <AdminField label="Channel name">
        <input
          value={form.external_channel_name}
          onChange={(e) => setForm((f) => ({ ...f, external_channel_name: e.target.value }))}
          placeholder="Credit desk"
        />
      </AdminField>
      {!editing && (
        <AdminField label="Channel" hint="In Teams, choose “Get link to channel” and paste the link here.">
          <input
            required
            value={form.external_channel_id}
            onChange={(e) => setForm((f) => ({ ...f, external_channel_id: channelIdFrom(e.target.value) }))}
            placeholder="The link, or 19:abc…@thread.tacv2"
          />
        </AdminField>
      )}
    </div>
  );
}

type BridgePeopleFieldProps = {
  form: ChannelBindingForm;
  setForm: Dispatch<SetStateAction<ChannelBindingForm>>;
  setUser: (i: number, patch: Partial<{ account: string; person: string }>) => void;
};

function BridgePeopleField({ form, setForm, setUser }: BridgePeopleFieldProps) {
  return (
    <PickField
      label="Who may act from this channel"
      hint="Each person confirms the link in Conclave before it counts. A private room needs at least one."
    >
      {form.users.map((u, i) => (
        <div key={u.key} className="flex flex-wrap items-start gap-1.5">
          <input
            className="field-input flex-[1_1_200px]"
            aria-label={`Teams user ID ${i + 1}`}
            placeholder="Teams user ID"
            value={u.account}
            onChange={(e) => setUser(i, { account: e.target.value })}
          />
          <PersonPick
            label={`Person ${i + 1}`}
            value={u.person}
            onChange={(person) => setUser(i, { person })}
          />
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove line ${i + 1}`}
            onClick={() => setForm((f) => ({ ...f, users: f.users.filter((_, n) => n !== i) }))}
          >
            <X size={12} />
          </Button>
        </div>
      ))}
      <div>
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            setForm((f) => ({ ...f, users: [...f.users, { key: nextUserKey(), account: "", person: "" }] }))
          }
        >
          <Plus size={12} /> Add a person
        </Button>
      </div>
    </PickField>
  );
}

export function BridgeEditorModal({
  spaces,
  modalOpen,
  setModalOpen,
  editing,
  form,
  setForm,
  bridgeActions,
}: BridgeEditorModalProps) {
  const { setUser, saving, saveBinding } = bridgeActions;

  return (
    <Modal
      open={modalOpen}
      onOpenChange={setModalOpen}
      title={editing ? "Edit the channel" : "Connect a Teams channel"}
      ariaLabel="Channel bridge editor"
      formId="bridge-editor-form"
      onSubmit={(e) => void saveBinding(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : editing ? "Save" : "Connect"}
          </Button>
        </>
      }
    >
      {!editing && (
        <AdminField label="Room">
          <select
            required
            value={form.space_id}
            onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}
          >
            {spaces
              .filter((s) => s.kind !== "personal")
              .map((s) => (
                <option key={s.space_id} value={s.space_id}>
                  {s.name}
                </option>
              ))}
          </select>
        </AdminField>
      )}
      <ChannelIdentityFields editing={editing} form={form} setForm={setForm} />
      <AdminField
        label="Webhook address (optional)"
        hint="Leave it empty when the Conclave app is installed in Teams."
      >
        <input
          value={form.webhook_url}
          onChange={(e) => setForm((f) => ({ ...f, webhook_url: e.target.value }))}
          placeholder="https://firm.webhook.office.com/…"
        />
      </AdminField>
      <BridgePeopleField form={form} setForm={setForm} setUser={setUser} />
      <div className="flex flex-wrap gap-4">
        <AdminToggle
          checked={form.post_agent_answers}
          onChange={(post_agent_answers) => setForm((f) => ({ ...f, post_agent_answers }))}
          label="Post agents’ answers"
        />
        <AdminToggle
          checked={form.post_approvals}
          onChange={(post_approvals) => setForm((f) => ({ ...f, post_approvals }))}
          label="Post approvals"
        />
      </div>
    </Modal>
  );
}
