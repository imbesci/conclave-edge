import { notificationsApi } from "@/lib/notifications/notifications-api";

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const pad = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob((base64Url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return "";
  let bin = "";
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const pushSupported = (): boolean =>
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;
const PUSH_OWNER_KEY = "conclave_push_owner";
const pushOwner = (): string | null => {
  try {
    return localStorage.getItem(PUSH_OWNER_KEY);
  } catch {
    return null;
  }
};
const setPushOwner = (principalId: string | null): void => {
  try {
    if (principalId) localStorage.setItem(PUSH_OWNER_KEY, principalId);
    else localStorage.removeItem(PUSH_OWNER_KEY);
  } catch {}
};

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  try {
    return (
      (await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription()) ?? null
    );
  } catch {
    return null;
  }
}
const madeForAnotherKey = (sub: PushSubscription, vapidPublicKey: string): boolean => {
  const key = sub.options?.applicationServerKey;
  return Boolean(key) && arrayBufferToBase64Url(key) !== vapidPublicKey.replace(/=+$/, "");
};

export async function currentPushEndpoint(me: string, vapidPublicKey: string | null): Promise<string | null> {
  const sub = await currentSubscription();
  if (!sub) return null;
  if (!vapidPublicKey || !madeForAnotherKey(sub, vapidPublicKey)) return sub.endpoint;
  if (Notification.permission !== "granted") return null;
  return enableBrowserPush(me, vapidPublicKey).catch(() => null);
}

export async function dropPushOfOthers(me: string): Promise<void> {
  const owner = pushOwner();
  if (!owner || owner === me) return;
  await (await currentSubscription())?.unsubscribe().catch(() => false);
  setPushOwner(null);
}

export async function enableBrowserPush(me: string, vapidPublicKey: string): Promise<string> {
  if (!pushSupported()) throw new Error("This browser does not support push notifications.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") {
    throw new Error(
      perm === "denied"
        ? "Notifications are blocked for this site in your browser settings."
        : "Browser notification permission was dismissed.",
    );
  }
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && madeForAnotherKey(sub, vapidPublicKey)) {
    await notificationsApi.removePush(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(vapidPublicKey) as BufferSource,
    });
  }
  const ua = navigator.userAgent;
  const device = ua.includes("Edg")
    ? "Edge"
    : ua.includes("Chrome")
      ? "Chrome"
      : ua.includes("Firefox")
        ? "Firefox"
        : ua.includes("Safari")
          ? "Safari"
          : "Browser";
  await notificationsApi.addPush({
    endpoint: sub.endpoint,
    p256dh: arrayBufferToBase64Url(sub.getKey("p256dh")),
    auth: arrayBufferToBase64Url(sub.getKey("auth")),
    device,
  });
  setPushOwner(me);
  return sub.endpoint;
}

export async function disableBrowserPush(): Promise<void> {
  const sub = await currentSubscription();
  setPushOwner(null);
  if (!sub) return;
  await notificationsApi.removePush(sub.endpoint).catch(() => undefined);
  await sub.unsubscribe();
}
