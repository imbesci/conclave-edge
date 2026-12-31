import { enc } from "@/lib/http/request";
import { wsAuthProtocols, signedInAs } from "@/lib/http/session";

export type WsStreamHandlers = {
  onBeforeOpen?: (retrying: boolean) => void;
  onOpen?: (reconnected: boolean) => void;
  onMessage: (data: any) => void;
  onClose?: (code: number) => boolean | void;
  retryMs?: number;
  backoffFactor?: number;
  maxRetryMs?: number;
  pingOnResume?: boolean;
};

export type WsStreamHandle = {
  close: () => void;
  reconnect: () => void;
  send: (payload: unknown) => boolean;
  isConnected?: () => boolean;
};

function openSocket(path: string): WebSocket {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const wsProtos = wsAuthProtocols();
  const who = wsProtos ? null : signedInAs();
  const qsPart = who ? `${path.includes("?") ? "&" : "?"}as=${enc(who)}` : "";
  const url = `${proto}://${location.host}${path}${qsPart}`;
  return wsProtos ? new WebSocket(url, wsProtos) : new WebSocket(url);
}

function onComingBack(back: () => void): () => void {
  document.addEventListener("visibilitychange", back);
  window.addEventListener("online", back);
  return () => {
    document.removeEventListener("visibilitychange", back);
    window.removeEventListener("online", back);
  };
}

export function openWsStream(pathOrGetter: string | (() => string), h: WsStreamHandlers): WsStreamHandle {
  const baseRetry = h.retryMs ?? 2000;
  const factor = h.backoffFactor ?? 1;
  const maxRetry = h.maxRetryMs ?? baseRetry;
  let ws: WebSocket | undefined;
  let stopped = false;
  let retry: number | undefined;
  let unanswered: number | undefined;
  let openedOnce = false;
  let backoffMs = baseRetry;

  const send = (payload: unknown): boolean => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  };

  const open = () => {
    window.clearTimeout(retry);
    window.clearTimeout(unanswered);
    retry = unanswered = undefined;
    h.onBeforeOpen?.(backoffMs > baseRetry);
    const sock = openSocket(typeof pathOrGetter === "function" ? pathOrGetter() : pathOrGetter);
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      backoffMs = baseRetry;
      h.onOpen?.(openedOnce);
      openedOnce = true;
    };
    sock.onmessage = (e) => {
      if (ws !== sock) return;
      window.clearTimeout(unanswered);
      unanswered = undefined;
      try {
        const parsed = JSON.parse(e.data);
        if (h.pingOnResume && parsed?.pong) return;
        h.onMessage(parsed);
      } catch {}
    };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      ws = undefined;
      if (stopped) return;
      if (h.onClose?.(e.code)) return;
      const wait = backoffMs;
      backoffMs = Math.min(backoffMs * factor, maxRetry);
      retry = window.setTimeout(open, wait);
    };
  };

  open();

  const back = () => {
    if (stopped || document.visibilityState !== "visible") return;
    if (retry !== undefined) return open();
    if (!ws || ws.readyState !== WebSocket.OPEN || unanswered !== undefined) return;
    if (!send({ type: "ping" })) return open();
    unanswered = window.setTimeout(() => {
      const dead = ws;
      open();
      dead?.close();
    }, 2500);
  };
  const stopListening = h.pingOnResume ? onComingBack(back) : undefined;

  return {
    send,
    isConnected: () => Boolean(ws && ws.readyState === WebSocket.OPEN),
    close() {
      stopped = true;
      stopListening?.();
      window.clearTimeout(retry);
      window.clearTimeout(unanswered);
      try {
        ws?.close();
      } catch {}
      ws = undefined;
    },
    reconnect() {
      if (stopped) return;
      window.clearTimeout(retry);
      const prev = ws;
      ws = undefined;
      try {
        prev?.close();
      } catch {}
      open();
    },
  };
}
