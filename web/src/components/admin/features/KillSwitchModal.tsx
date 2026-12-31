import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import type { FeatureFlagItem } from "@/lib/account/feature-flags";
import { ShieldAlert } from "lucide-react";
import { useState } from "react";
import { AdminField } from "../shared/AdminFields";

export function KillSwitchModal({
  feature,
  onClose,
  onConfirm,
}: {
  feature: FeatureFlagItem;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      open
      size="sm"
      dismissOnOutside={false}
      onOpenChange={(v) => !v && onClose()}
      ariaLabel={`Emergency kill switch for ${feature.display_name}`}
      title={
        <span className="flex items-center gap-1.5 text-[var(--alert-ink)]">
          <ShieldAlert size={15} /> Emergency kill switch: {feature.display_name}
        </span>
      }
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm(reason);
      }}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="destructive">
            Activate kill switch
          </Button>
        </>
      }
    >
      <p className="lbl m-0">
        Immediately disables this feature for everyone across the firm, overriding all scoped allow rules.
      </p>
      <AdminField label="Reason (optional, recorded in audit log)">
        <input
          autoFocus
          placeholder="e.g. Incident response, compliance hold…"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </AdminField>
    </Modal>
  );
}
