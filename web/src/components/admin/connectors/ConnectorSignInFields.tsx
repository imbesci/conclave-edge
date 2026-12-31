import { Button } from "@/components/ui/Button";
import type { ConnectorConfig } from "@/lib/api";
import type { Dispatch, SetStateAction } from "react";
import { PickField } from "../pickers/AdmissionPicker";
import { AdminToggle } from "../shared/AdminToggle";
import { SIGN_INS } from "./connectors-constants";
import type { ConnectorForm } from "./connectors-types";

type ConnectorSignInFieldsProps = {
  connSecretInput: string;
  setConnSecretInput: Dispatch<SetStateAction<string>>;
  connForm: ConnectorForm;
  connSecretBusy: boolean;
  clearConnectorSecret: (serverId: string) => Promise<void>;
  set: (patch: Partial<ConnectorForm>) => void;
  editing: ConnectorConfig | undefined;
};

export function ConnectorSignInFields({
  connSecretInput,
  setConnSecretInput,
  connForm,
  connSecretBusy,
  clearConnectorSecret,
  set,
  editing,
}: ConnectorSignInFieldsProps) {
  return (
    <PickField label="How Conclave signs in to it">
      <div className="row-list" role="radiogroup" aria-label="How Conclave signs in to it">
        {SIGN_INS.map((o) => {
          const on = connForm.auth_type === o.id;
          return (
            <div key={o.id} className="pick-group">
              <label className="pick-row">
                <input
                  type="radio"
                  name="conn-sign-in"
                  checked={on}
                  onChange={() => set({ auth_type: o.id })}
                />
                <span className="min-w-0 flex-1">
                  <span className="block">{o.label}</span>
                  <span className="lbl block">{o.about}</span>
                </span>
              </label>
              {on && o.id === "bearer_secret" && (
                <div className="flex flex-wrap items-center gap-1.5 pr-3 pb-3 pl-[35px]">
                  <input
                    type="password"
                    autoComplete="new-password"
                    aria-label="Key"
                    className="h-[34px] min-w-0 flex-[1_1_200px] rounded-lg border border-[var(--input)] bg-[var(--card)] px-2.5 text-[13px] text-[var(--text)]"
                    value={connSecretInput}
                    onChange={(e) => setConnSecretInput(e.target.value)}
                    placeholder={
                      editing?.has_secret
                        ? `Saved (${editing.secret_hint || "hidden"}). Paste a new one to replace it`
                        : "Paste the key or token from the service"
                    }
                  />
                  {editing?.has_secret && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={connSecretBusy}
                      onClick={() => void clearConnectorSecret(editing.server_id)}
                    >
                      Delete the key
                    </Button>
                  )}
                </div>
              )}
              {on && o.id === "user_oauth" && (
                <div className="pr-3 pb-3 pl-[35px]">
                  <AdminToggle
                    checked={connForm.allow_shared_room_reads}
                    onChange={(allow_shared_room_reads) => set({ allow_shared_room_reads })}
                    label="Also in shared rooms, where others see what was read"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </PickField>
  );
}
