import { Check, Copy, Link2, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Person } from "@/lib/api";
import {
  CHANNEL_LABELS,
  notificationsApi,
  type ChatLinkConfirm,
  type ChatLinkPreview,
} from "@/lib/notifications";
import type { AppRoute } from "@/lib/router";
import { dateTime } from "@/lib/utils";
import { Button } from "../ui/primitives";
import "./notifications.css";

type ConnectChatViewProps = {
  provider: "slack" | "teams";
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
};

export function ConnectChatView({ provider, me, navigate }: ConnectChatViewProps) {
  const tokenRef = useRef<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ChatLinkPreview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState<ChatLinkConfirm | null>(null);
  const [copied, setCopied] = useState(false);

  const label = CHANNEL_LABELS[provider];

  useEffect(() => {
    const rawHash = window.location.hash.replace(/^#/, "").trim();
    if (rawHash) {
      tokenRef.current = rawHash;
      // Scrub the one-time token from the address bar immediately.
      window.history.replaceState(null, "", window.location.pathname);
    }
    const token = tokenRef.current;
    if (!token || token.length < 20) {
      setLoading(false);
      setError("This connection link is missing or incomplete. Send Conclave a message in chat to get a new one.");
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    void notificationsApi
      .previewChatLink(token)
      .then((info) => {
        if (!alive) return;
        setPreview(info);
      })
      .catch((err: Error) => {
        if (!alive) return;
        setError(err.message || "This link has expired or was already used.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [provider]);

  const handleConfirm = async () => {
    if (!tokenRef.current || confirming) return;
    setConfirming(true);
    setError(null);
    try {
      const res = await notificationsApi.confirmChatLink(tokenRef.current);
      setConfirmed(res);
    } catch (err) {
      setError((err as Error).message || "Could not confirm this link.");
    } finally {
      setConfirming(false);
    }
  };

  const copyCode = async () => {
    if (!confirmed?.code) return;
    try {
      await navigator.clipboard.writeText(confirmed.code);
      setCopied(true);
      toast.success("Verification code copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy code");
    }
  };

  return (
    <div className="page-view" data-testid="conclave-connect-chat">
      <div className="page-inner" style={{ maxWidth: 560 }}>
        <header className="page-head head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Link2 size={18} />
            <h1 style={{ margin: 0 }}>Connect {label}</h1>
          </div>
        </header>

        {loading ? (
          <div className="empty-card" aria-live="polite">
            <Loader2 size={18} className="animate-spin" />
            <span className="lbl">Checking your connection link…</span>
          </div>
        ) : error ? (
          <div className="ntf-card">
            <div className="alert-box" role="alert">
              {error}
            </div>
            <div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate({ view: "notifications", tab: "settings", settings: true })}
              >
                Go to notification settings
              </Button>
            </div>
          </div>
        ) : confirmed ? (
          <div className="ntf-card">
            <h2 style={{ margin: 0, fontSize: 15 }}>Finish in {label}</h2>
            <p className="lbl" style={{ margin: 0 }}>
              Send this six-digit code in a direct message to Conclave in {label}. It confirms
              that both accounts belong to you and expires at {dateTime(confirmed.expires_at)}.
            </p>
            <div className="ntf-code-box">
              <span className="ntf-code-digits" data-testid="chat-link-code">
                {confirmed.code}
              </span>
              <Button variant="outline" size="sm" onClick={() => void copyCode()}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? "Copied" : "Copy code"}
              </Button>
            </div>
            <div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate({ view: "notifications", tab: "settings", settings: true })}
              >
                Open notification settings
              </Button>
            </div>
          </div>
        ) : preview ? (
          <div className="ntf-card">
            <h2 style={{ margin: 0, fontSize: 15 }}>Confirm this {label} account</h2>
            <p className="lbl" style={{ margin: 0 }}>
              You are signed in to Conclave as <strong>{me.display_name}</strong>. Confirm that
              you want to connect{" "}
              <strong>{preview.external_name || `your ${label} account`}</strong>
              {preview.workspace_name ? ` in ${preview.workspace_name}` : ""}.
            </p>
            <p className="lbl" style={{ margin: 0 }}>
              If you did not request this link, close this page. Nothing changes until you confirm
              and enter the verification code back in {label}.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button
                variant="accent"
                disabled={confirming}
                onClick={() => void handleConfirm()}
              >
                {confirming ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                {confirming ? "Generating code…" : "Confirm and get code"}
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate({ view: "notifications", tab: "settings", settings: true })}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
