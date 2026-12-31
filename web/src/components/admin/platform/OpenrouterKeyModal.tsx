import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { type ProviderSecretStatus, api } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { AdminField } from "../shared/AdminFields";
import type { Open } from "./platform-types";

type OpenrouterKeyModalProps = {
  savingKey: boolean;
  runKeyOp: (op: () => Promise<unknown>, okMsg: string, errMsg: string) => Promise<void>;
  orSecret: ProviderSecretStatus | undefined;
  open: Open | null;
  setOpen: Dispatch<SetStateAction<Open | null>>;
  openrouterKey: string;
  setOpenrouterKey: Dispatch<SetStateAction<string>>;
};
export function OpenrouterKeyModal({
  savingKey,
  runKeyOp,
  orSecret,
  open,
  setOpen,
  openrouterKey,
  setOpenrouterKey,
}: OpenrouterKeyModalProps) {
  return (
    <Modal
      open={open === "key"}
      onOpenChange={(v) => {
        if (!v) {
          setOpen(null);
          setOpenrouterKey("");
        }
      }}
      title="OpenRouter key"
      formId="openrouter-key-form"
      onSubmit={(e) => {
        e.preventDefault();
        const key = openrouterKey.trim();
        if (!key || savingKey) return;
        void runKeyOp(
          async () => {
            await api.setProviderSecret("openrouter", key);
            setOpenrouterKey("");
            setOpen(null);
          },
          "Saved the OpenRouter key",
          "Could not save the key",
        );
      }}
      footer={
        <>
          {orSecret?.source === "stored" && (
            <Button
              variant="outline"
              disabled={savingKey}
              onClick={() =>
                void runKeyOp(
                  async () => {
                    await api.deleteProviderSecret("openrouter");
                    setOpen(null);
                  },
                  "Deleted the saved key",
                  "Could not delete the key",
                )
              }
            >
              Delete the saved key
            </Button>
          )}
          <Button type="submit" variant="accent" disabled={!openrouterKey.trim() || savingKey}>
            {savingKey ? "Saving…" : "Save key"}
          </Button>
        </>
      }
    >
      <AdminField
        label={orSecret?.configured ? "New key" : "Key"}
        hint="Kept encrypted, and used from the next run. Nobody can read it back here. This saves right away."
      >
        <input
          type="password"
          autoComplete="new-password"
          value={openrouterKey}
          onChange={(e) => setOpenrouterKey(e.target.value)}
          placeholder="sk-or-v1-…"
        />
      </AdminField>
    </Modal>
  );
}
