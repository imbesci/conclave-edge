/* Conclave web push service worker: displays push notifications and routes open tabs in-app on click. */

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Conclave", body: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Conclave";
  const body = typeof data.body === "string" ? data.body : "";
  const link = typeof data.link === "string" && data.link.startsWith("/") && !data.link.startsWith("//")
    ? data.link
    : "/notifications";
  const tag = typeof data.tag === "string" && data.tag ? data.tag : "conclave";
  const requireInteraction = Boolean(data.urgent);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      renotify: Boolean(data.urgent),
      requireInteraction,
      data: { link },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawLink = event.notification.data && event.notification.data.link;
  const targetPath =
    typeof rawLink === "string" && rawLink.startsWith("/") && !rawLink.startsWith("//")
      ? rawLink
      : "/notifications";
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      const sameOrigin = clients.filter((c) => {
        try {
          return new URL(c.url).origin === self.location.origin;
        } catch {
          return false;
        }
      });
      const target =
        sameOrigin.find((c) => c.focused) ||
        sameOrigin.find((c) => c.visibilityState === "visible") ||
        sameOrigin[0];

      if (target) {
        const focusPromise =
          "focus" in target ? target.focus().catch(() => target) : Promise.resolve(target);
        return focusPromise.then((focused) => {
          const receiver = focused || target;
          if (receiver && typeof receiver.postMessage === "function") {
            receiver.postMessage({ type: "conclave:navigate", link: targetPath });
          }
          return receiver;
        });
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
