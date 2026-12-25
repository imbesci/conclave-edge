import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { announceSignIn, SIGN_IN_WINDOW, sourcesApi } from "@/lib/file-sources";
import type { AppRoute } from "@/lib/router";
import { Button } from "../ui/primitives";

type Props = { code?: string; state?: string; problem?: string; navigate: (route: AppRoute) => void };

/** Where Microsoft sends people back to: finishes the sign-in, tells the window that asked for it, and closes. */
export function ConnectFilesView({ code, state, problem, navigate }: Props) {
  const [failed, setFailed] = useState(problem ?? (code && state ? "" : "Start again from the file picker."));
  const [name, setName] = useState("");
  const started = useRef(false); // a code works once

  // Where the browser blocks the small window, the whole app went to Microsoft and is back here.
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
        {(failed || name) && <p>{failed || (small ? "You can close this window and pick your files." : "Attach files again to pick them.")}</p>}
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
