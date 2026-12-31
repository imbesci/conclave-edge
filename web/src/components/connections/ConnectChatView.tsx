import { Check, Copy, Link2, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Person } from "@/lib/api";
import { CHANNEL_LABELS, notificationsApi } from "@/lib/notifications/notifications-api";
import { type ChatLinkConfirm, type ChatLinkPreview } from "@/lib/notifications/notification-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { dateTime } from "@/lib/format/times";
import { Button } from "../ui/Button";

const CARD_CLS =
  "flex min-w-0 max-w-full flex-col gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[18px] py-4 max-[540px]:px-3 max-[540px]:py-[13px]";

type ConnectChatViewProps = {
  provider: "teams";
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
};

type ConnectChatPanelProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  label: string;
  loading: boolean;
  error: string | null;
  preview: ChatLinkPreview | null;
  confirming: boolean;
  confirmed: ChatLinkConfirm | null;
  handleConfirm: () => Promise<void>;
  copied: boolean;
  copyCode: () => Promise<void>;
};

type FinishConnectingProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  label: string;
  confirmed: ChatLinkConfirm;
  copied: boolean;
  copyCode: () => Promise<void>;
};

function FinishConnecting({ navigate, label, confirmed, copied, copyCode }: FinishConnectingProps) {
  return (
    <div className={CARD_CLS}>
      <h2 className="m-0 text-[15px]">Finish in {label}</h2>
      <p className="lbl m-0">
        Send this six-digit code in a direct message to Conclave in {label}. It confirms that both accounts
        belong to you and expires at {dateTime(confirmed.expires_at)}.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--accent-line)] bg-[var(--accent-bg)] px-4 py-3.5">
        <span
          className="font-mono text-[26px] font-bold tracking-[0.22em] text-[var(--accent-ink)]"
          data-testid="chat-link-code"
        >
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
  );
}

function ConnectChatPanel({
  me,
  navigate,
  label,
  loading,
  error,
  preview,
  confirming,
  confirmed,
  handleConfirm,
  copied,
  copyCode,
}: ConnectChatPanelProps) {
  return (
    <div className="page-view" data-testid="conclave-connect-chat">
      <div className="page-inner max-w-[560px]">
        <header className="page-head head">
          <div className="flex items-center gap-2">
            <Link2 size={18} />
            <h1 className="m-0">Connect {label}</h1>
          </div>
        </header>

        {loading ? (
          <div className="empty-card" aria-live="polite">
            <Loader2 size={18} className="animate-spin" />
            <span className="lbl">Checking your connection link…</span>
          </div>
        ) : error ? (
          <div className={CARD_CLS}>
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
          <FinishConnecting
            navigate={navigate}
            label={label}
            confirmed={confirmed}
            copied={copied}
            copyCode={copyCode}
          />
        ) : preview ? (
          <div className={CARD_CLS}>
            <h2 className="m-0 text-[15px]">Confirm this {label} account</h2>
            <p className="lbl m-0">
              You are signed in to Conclave as <strong>{me.display_name}</strong>. Confirm that you want to
              connect <strong>{preview.external_name || `your ${label} account`}</strong>
              {preview.workspace_name ? ` in ${preview.workspace_name}` : ""}.
            </p>
            <p className="lbl m-0">
              If you did not request this link, close this page. Nothing changes until you confirm and enter
              the verification code back in {label}.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="accent" disabled={confirming} onClick={() => void handleConfirm()}>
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

export function ConnectChatView({ provider, me, navigate }: ConnectChatViewProps) {
  const label = CHANNEL_LABELS[provider];
  const tokenRef = useRef<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ChatLinkPreview | null>(null);
  useEffect(() => {
    const rawHash = window.location.hash.replace(/^#/, "").trim();
    if (rawHash) {
      tokenRef.current = rawHash;
      window.history.replaceState(null, "", window.location.pathname);
    }
    const token = tokenRef.current;
    if (!token || token.length < 20) {
      setLoading(false);
      setError(
        "This connection link is missing or incomplete. Send Conclave a message in chat to get a new one.",
      );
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
  const [confirming, setConfirming] = useState(false);
  const [confirmed, setConfirmed] = useState<ChatLinkConfirm | null>(null);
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
  const [copied, setCopied] = useState(false);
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
    <ConnectChatPanel
      me={me}
      navigate={navigate}
      label={label}
      loading={loading}
      error={error}
      preview={preview}
      confirming={confirming}
      confirmed={confirmed}
      handleConfirm={handleConfirm}
      copied={copied}
      copyCode={copyCode}
    />
  );
}
