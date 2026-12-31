import { KeyRound, Moon, Shield, Sparkles, Sun } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

import { setBearerToken, setGraphToken, signInAs } from "@/lib/api";
import { useTheme } from "@/lib/interface/theme";
import { Button } from "../ui/Button";

const DEV_USERS = [
  { id: "ana", label: "Ana", role: "Equity / Admin" },
  { id: "ben", label: "Ben", role: "Credit" },
  { id: "chloe", label: "Chloe", role: "Compliance" },
  { id: "dana", label: "Dana", role: "Research" },
  { id: "elena", label: "Elena", role: "IBD" },
  { id: "frank", label: "Frank", role: "Risk" },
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
    <>
      <p className="lbl" style={{ marginTop: 0, marginBottom: 10 }}>
        Local dev authentication — pick a persona to explore Conclave with their live entitlements and
        barriers:
      </p>
      <div className="signin-grid">
        {DEV_USERS.map((u) => (
          <button
            key={u.id}
            type="button"
            className="chip signin-user-btn"
            title={`${u.label} (${u.role})`}
            onClick={() => pickDev(u.id)}
          >
            {u.id}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          pickDev(customUser);
        }}
        style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}
      >
        <input
          value={customUser}
          onChange={(e) => setCustomUser(e.target.value)}
          placeholder="Or enter a custom principal ID…"
          aria-label="Person id"
          style={{
            flex: "1 1 180px",
            minWidth: 0,
            height: 36,
            borderRadius: 8,
            border: "1px solid var(--input)",
            background: "var(--card)",
            color: "var(--text)",
            padding: "0 10px",
            fontSize: 13,
          }}
        />
        <Button type="submit" variant="default" disabled={!customUser.trim()}>
          Continue
        </Button>
      </form>
    </>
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
    <form onSubmit={submitToken} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
        <KeyRound size={15} />
        Sign in with Microsoft Entra ID
      </div>
      <p className="lbl" style={{ margin: 0 }}>
        Paste an Entra ID Bearer access token (stored only in this browser tab&apos;s sessionStorage).
      </p>
      <input
        type="password"
        autoFocus
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="Paste Entra ID Bearer token…"
        aria-label="Entra ID Bearer token"
        style={{
          height: 38,
          borderRadius: 8,
          border: "1px solid var(--input)",
          background: "var(--card)",
          color: "var(--text)",
          padding: "0 12px",
          fontSize: 13,
        }}
      />
      <input
        type="password"
        value={graphTok}
        onChange={(e) => setGraphTok(e.target.value)}
        placeholder="Optional Microsoft Graph access token…"
        aria-label="Microsoft Graph access token"
        style={{
          height: 38,
          borderRadius: 8,
          border: "1px solid var(--input)",
          background: "var(--card)",
          color: "var(--text)",
          padding: "0 12px",
          fontSize: 13,
        }}
      />
      <Button type="submit" variant="accent" disabled={!token.trim()}>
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
    <div className="signin" data-testid="conclave-sign-in">
      <div className="signin-card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="brand-mark">
              <Sparkles size={15} />
            </span>
            <div>
              <strong style={{ fontSize: 16 }}>Conclave</strong>
              <div className="lbl">Governed Agentic Workspace</div>
            </div>
          </div>
          <Button size="icon" variant="ghost" aria-label="Toggle color theme" onClick={toggle}>
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
          </Button>
        </div>

        {isReauth && (
          <div className="safe-note" style={{ marginBottom: 12 }}>
            Your session expired. Sign back in to continue without losing unsaved work.
          </div>
        )}

        {error && (
          <div className="alert-box" role="alert" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        {authMode === "dev" && (
          <PersonaSignIn pickDev={pickDev} customUser={customUser} setCustomUser={setCustomUser} />
        )}

        {authMode === "alb" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
              <Shield size={15} />
              Single Sign-On required
            </div>
            <p className="lbl" style={{ margin: 0 }}>
              Authentication is managed by the AWS Application Load Balancer. Refresh or retry once your SSO
              session is active.
            </p>
            <Button variant="accent" onClick={onSignedIn}>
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
