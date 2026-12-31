import { Check, Copy, Link2, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Person } from "@/lib/api";
import { CHANNEL_LABELS, notificationsApi } from "@/lib/notifications/notifications-api";
import { type ChatLinkConfirm, type ChatLinkPreview } from "@/lib/notifications/notification-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { dateTime } from "@/lib/format/times";
import { Button } from "../ui/Button";
import { Banner } from "@/components/ui/Banner";
import { ListSkeleton } from "@/components/ui/Skeleton";
import { Page } from "@/components/ui/Page";

const CARD_CLS =
  "flex min-w-0 max-w-full flex-col gap-3 rounded-xl border border-border bg-card p-5 shadow-[var(--shadow-card)]";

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
    <Page
      title={
        <span className="inline-flex items-center gap-2">
          <Link2 size={18} className="text-muted-foreground" />
          <span>Connect {label}</span>
        </span>
      }
      width="text"
      testId="conclave-connect-chat"
    >
      {loading ? (
        <ListSkeleton rows={2} />
      ) : error ? (
        <div className={CARD_CLS}>
          <Banner tone="danger" role="alert">
            {error}
          </Banner>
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
        <div className={CARD_CLS}>
          <h2 className="m-0 text-[15px] font-semibold">Finish in {label}</h2>
          <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
            Send this six-digit code in a direct message to Conclave in {label}. It confirms that both
            accounts belong to you and expires at {dateTime(confirmed.expires_at)}.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-bg)] px-4 py-3.5">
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
      ) : preview ? (
        <div className={CARD_CLS}>
          <h2 className="m-0 text-[15px] font-semibold">Confirm this {label} account</h2>
          <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
            You are signed in to Conclave as <strong className="text-foreground">{me.display_name}</strong>.
            Confirm that you want to connect{" "}
            <strong className="text-foreground">{preview.external_name || `your ${label} account`}</strong>
            {preview.workspace_name ? ` in ${preview.workspace_name}` : ""}.
          </p>
          <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
            If you did not request this link, close this page. Nothing changes until you confirm and enter the
            verification code back in {label}.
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
    </Page>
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
