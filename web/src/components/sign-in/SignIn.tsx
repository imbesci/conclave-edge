import { KeyRound, Moon, Shield, Sun, ArrowRight } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

import { setBearerToken, setGraphToken, signInAs } from "@/lib/api";
import { useTheme } from "@/lib/interface/theme";
import { Button } from "../ui/Button";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Banner } from "@/components/ui/Banner";
import { ConclaveMark } from "@/components/ui/ConclaveMark";
import { Input } from "@/components/ui/Input";

const DEV_USERS = [
  { id: "ana", label: "Ana Reyes", role: "Credit / Admin" },
  { id: "ben", label: "Ben Okafor", role: "Credit" },
  { id: "chloe", label: "Chloe Park", role: "Division Admin" },
  { id: "dana", label: "Dana Wu", role: "Research" },
  { id: "elena", label: "Elena Novak", role: "Compliance" },
  { id: "frank", label: "Frank Lin", role: "Platform Admin" },
];

type SignInProps = {
  authMode: "dev" | "alb" | "entra";
  error?: string;
  isReauth?: boolean;
  onSignedIn: () => void;
};

type PersonaSignInProps = {
  pickDev: (id: string) => void;
  customUser: string;
  setCustomUser: Dispatch<SetStateAction<string>>;
};

function PersonaSignIn({ pickDev, customUser, setCustomUser }: PersonaSignInProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col divide-y divide-border border-y border-border">
        {DEV_USERS.map((u) => (
          <button
            key={u.id}
            type="button"
            className="signin-user-btn group flex items-center gap-3 bg-transparent px-1 py-2.5 text-left transition-colors duration-150 hover:bg-accent/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            onClick={() => pickDev(u.id)}
          >
            <Avatar pid={u.id} name={u.label} className="size-7 text-[10.5px]" />
            <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
              <span className="truncate text-[13.5px] font-medium tracking-[-0.01em] text-foreground">
                {u.label}
              </span>
              <span className="flex shrink-0 items-center gap-2 text-[11.5px] text-muted-foreground">
                <span>{u.role}</span>
                <span className="font-mono text-[10.5px] opacity-75">/{u.id}</span>
              </span>
            </span>
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          pickDev(customUser);
        }}
        className="flex items-center gap-2 pt-1"
      >
        <Input
          value={customUser}
          onChange={(e) => setCustomUser(e.target.value)}
          placeholder="Principal ID (e.g. kevin)"
          aria-label="Person id"
          className="h-9 flex-1 font-mono text-[12.5px]"
        />
        <Button type="submit" variant="accent" size="lg" disabled={!customUser.trim()}>
          Enter
          <ArrowRight size={14} />
        </Button>
      </form>
    </div>
  );
}

type TokenSignInFormProps = {
  token: string;
  setToken: Dispatch<SetStateAction<string>>;
  graphTok: string;
  setGraphTok: Dispatch<SetStateAction<string>>;
  submitToken: (e: React.FormEvent) => void;
};

function TokenSignInForm({ token, setToken, graphTok, setGraphTok, submitToken }: TokenSignInFormProps) {
  return (
    <form onSubmit={submitToken} className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
        <KeyRound size={16} />
        Sign in with Microsoft Entra ID
        <Badge variant="outline" className="ml-auto font-mono">
          Session only
        </Badge>
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
        Paste an Entra ID Bearer access token (kept only in this browser tab&apos;s sessionStorage).
      </p>
      <Input
        type="password"
        autoFocus
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="Paste Entra ID Bearer token…"
        aria-label="Entra ID Bearer token"
        className="h-9"
      />
      <Input
        type="password"
        value={graphTok}
        onChange={(e) => setGraphTok(e.target.value)}
        placeholder="Optional Microsoft Graph access token…"
        aria-label="Microsoft Graph access token"
        className="h-9"
      />
      <Button type="submit" variant="accent" size="lg" disabled={!token.trim()}>
        Sign in with token
      </Button>
    </form>
  );
}

export function SignIn({ authMode, error, isReauth = false, onSignedIn }: SignInProps) {
  const { isDark, toggle } = useTheme();
  const pickDev = (id: string) => {
    const clean = id.trim();
    if (!clean) return;
    setBearerToken(null);
    setGraphToken(null);
    signInAs(clean);
    onSignedIn();
  };
  const [token, setToken] = useState("");
  const [graphTok, setGraphTok] = useState("");
  const submitToken = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = token.trim();
    if (!clean) return;
    signInAs(null);
    setBearerToken(clean);
    setGraphToken(graphTok.trim() || null);
    onSignedIn();
  };
  const [customUser, setCustomUser] = useState("");
  return (
    <div
      className="geist-dot-canvas flex min-h-[100dvh] w-full items-center justify-center px-4 py-10"
      data-testid="conclave-sign-in"
    >
      <div className="w-full max-w-[488px] rounded-[10px] border border-border bg-card p-7 shadow-[var(--shadow-float)]">
        <div className="mb-6 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] border border-border bg-secondary text-foreground">
              <ConclaveMark size={19} />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="m-0 text-[19px] font-semibold tracking-[-0.03em] text-foreground">Conclave</h1>
                <Badge variant="outline" className="font-mono text-[10.5px]">
                  Tactile OS
                </Badge>
              </div>
              <p className="m-0 mt-0.5 text-[12.5px] text-muted-foreground">Agentic Command Desk</p>
            </div>
          </div>
          <Button size="icon" variant="outline" aria-label="Toggle color theme" onClick={toggle}>
            {isDark ? <Sun size={14} /> : <Moon size={14} />}
          </Button>
        </div>

        {isReauth && (
          <Banner tone="info" className="mb-4">
            Your session expired. Sign back in to continue without losing unsaved work.
          </Banner>
        )}

        {error && (
          <Banner tone="danger" role="alert" className="mb-4">
            {error}
          </Banner>
        )}

        {authMode === "dev" && (
          <PersonaSignIn pickDev={pickDev} customUser={customUser} setCustomUser={setCustomUser} />
        )}

        {authMode === "alb" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-foreground">
              <Shield size={16} />
              Single Sign-On required
            </div>
            <p className="m-0 text-[13px] leading-relaxed text-muted-foreground">
              Authentication is managed by your enterprise SSO gateway. Retry once your session is active.
            </p>
            <Button variant="accent" size="lg" onClick={onSignedIn}>
              Retry SSO session
            </Button>
          </div>
        )}

        {authMode === "entra" && (
          <TokenSignInForm
            token={token}
            setToken={setToken}
            graphTok={graphTok}
            setGraphTok={setGraphTok}
            submitToken={submitToken}
          />
        )}
      </div>
    </div>
  );
}
