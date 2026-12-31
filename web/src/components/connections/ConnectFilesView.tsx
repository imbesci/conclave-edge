import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { announceSignIn, SIGN_IN_WINDOW, sourcesApi } from "@/lib/files/file-sources";
import type { AppRoute } from "@/lib/navigation/route-types";
import { Button } from "../ui/Button";

type Props = { code?: string; state?: string; problem?: string; navigate: (route: AppRoute) => void };

export function ConnectFilesView({ code, state, problem, navigate }: Props) {
  const [failed, setFailed] = useState(problem ?? (code && state ? "" : "Start again from the file picker."));
  const [name, setName] = useState("");
  const started = useRef(false);

  const small = Boolean(window.opener) || window.name === SIGN_IN_WINDOW;

  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname);
    if (!code || !state || problem || started.current) return;
    started.current = true;
    sourcesApi.finish(state, code).then(
      (done) => {
        announceSignIn(done.source_id);
        setName(done.name);
        window.close();
      },
      (err: Error) => setFailed(err.message),
    );
  }, [code, state, problem]);

  return (
    <div className="page-view" data-testid="conclave-connect-files">
      <div className="page-empty" role={failed ? "alert" : "status"}>
        {name && <Check size={22} />}
        <h2>{failed ? "The sign-in didn’t finish" : name ? `Signed in to ${name}` : "Signing you in…"}</h2>
        {(failed || name) && (
          <p>
            {failed ||
              (small ? "You can close this window and pick your files." : "Attach files again to pick them.")}
          </p>
        )}
        {(failed || name) &&
          (small ? (
            <Button onClick={() => window.close()}>Close</Button>
          ) : (
            <Button onClick={() => navigate({ view: "root" })}>Back to Conclave</Button>
          ))}
      </div>
    </div>
  );
}
