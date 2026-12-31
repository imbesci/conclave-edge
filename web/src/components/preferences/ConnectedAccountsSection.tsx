import type { UserConnectorConnection } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";
import { Input } from "../ui/Input";
import { Button } from "../ui/Button";

type ConnectedAccountsSectionProps = {
  connections: UserConnectorConnection[];
  tokenInputs: Record<string, string>;
  setTokenInputs: Dispatch<SetStateAction<Record<string, string>>>;
  connBusy: string | null;
  handleSaveToken: (serverId: string) => Promise<void>;
  handleDisconnect: (serverId: string) => Promise<void>;
};
export function ConnectedAccountsSection({
  connections,
  tokenInputs,
  setTokenInputs,
  connBusy,
  handleSaveToken,
  handleDisconnect,
}: ConnectedAccountsSectionProps) {
  return (
    <section className="page-sec">
      <h2 className="page-sec-title">Connected accounts</h2>
      <div className="set-list">
        {connections.map((c) => (
          <div key={c.server_id} className="set-row">
            <div className="set-text">
              <strong>{c.display_name}</strong>
              {(c.description || !c.allow_shared_room_reads) && (
                <span>
                  {[c.description, !c.allow_shared_room_reads && "Works in your private chats only"]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </div>
            <span className={cn("state lbl", c.expired ? "is-warn" : c.connected && "is-ok")}>
              {c.expired
                ? "Token expired"
                : c.connected
                  ? `Connected${c.key_hint ? ` (${c.key_hint})` : ""}`
                  : "Not connected"}
            </span>
            <div style={{ display: "flex", gap: 8, flex: "1 1 100%", minWidth: 0 }}>
              <Input
                type="password"
                autoComplete="new-password"
                className="min-w-0 flex-1"
                aria-label={`Personal token for ${c.display_name}`}
                value={tokenInputs[c.server_id] ?? ""}
                onChange={(e) => setTokenInputs((prev) => ({ ...prev, [c.server_id]: e.target.value }))}
                placeholder={c.connected ? "Paste a new token to replace it" : "Paste your access token"}
              />
              <Button
                variant="outline"
                disabled={connBusy === c.server_id || !(tokenInputs[c.server_id] ?? "").trim()}
                onClick={() => void handleSaveToken(c.server_id)}
              >
                {c.connected ? "Update" : "Connect"}
              </Button>
              {c.connected && (
                <Button
                  variant="ghost"
                  disabled={connBusy === c.server_id}
                  onClick={() => void handleDisconnect(c.server_id)}
                >
                  Disconnect
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="lbl" style={{ margin: 0 }}>
        Your tokens are encrypted and only used for you.
      </p>
    </section>
  );
}
