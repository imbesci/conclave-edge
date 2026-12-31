import { clearClientCaches } from "./cache-epoch";

export const USER_KEY = "conclave.user";
export const BEARER_KEY = "conclave.bearer";
export const GRAPH_TOKEN_KEY = "conclave.graphToken";
const sessionGet = (key: string) => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const sessionSet = (key: string, val: string | null) => {
  try {
    const clean = val?.trim() || null;
    if (clean) sessionStorage.setItem(key, clean);
    else sessionStorage.removeItem(key);
  } catch {}
};

export const signedInAs = () => localStorage.getItem(USER_KEY);
export const signInAs = (who: string | null) => {
  clearClientCaches();
  if (who) localStorage.setItem(USER_KEY, who);
  else localStorage.removeItem(USER_KEY);
};
export const bearerToken = () => sessionGet(BEARER_KEY);
export const setBearerToken = (tok: string | null) => {
  clearClientCaches();
  sessionSet(BEARER_KEY, tok);
};
export const graphToken = () => sessionGet(GRAPH_TOKEN_KEY);
export const setGraphToken = (tok: string | null) => sessionSet(GRAPH_TOKEN_KEY, tok);

export function wsAuthProtocols(): string[] | null {
  const tok = bearerToken();
  if (!tok) return null;
  const gtok = graphToken();
  return gtok
    ? ["conclave-v1", `conclave-bearer.${tok}`, `conclave-graph.${gtok}`]
    : ["conclave-v1", `conclave-bearer.${tok}`];
}

export function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const tok = bearerToken();
  if (tok) {
    headers["Authorization"] = `Bearer ${tok}`;
    const gtok = graphToken();
    if (gtok) headers["X-MS-Token-AAD-Access-Token"] = gtok;
    return headers;
  }
  const who = signedInAs();
  if (who) headers["X-Conclave-User"] = who;
  return headers;
}
