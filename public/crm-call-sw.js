// Only CRM links built here may be opened. The app always loads from the network.
const validId = (id) =>
  typeof id === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() || {};
  } catch {
    /* Allow a generic alert. */
  }
  const business =
    message.business === "legal" || message.business === "hair"
      ? message.business
      : null;
  const reply = business && validId(message.reply) ? message.reply : null;
  const url = reply
    ? business === "hair"
      ? "/inbox?thread=" + reply
      : "/crm?biz=legal&tab=inbox&firm=" + reply
    : business
      ? "/crm?biz=" + business
      : "/crm";
  const name =
    business === "legal" ? "Law firm" : business === "hair" ? "Clinic" : "CRM";
  event.waitUntil(
    self.registration.showNotification(
      message.test
        ? "BOLD · CRM test"
        : reply
          ? "BOLD · CRM reply"
          : "BOLD · " + name + " calling",
      {
        body: message.test
          ? "Tap to open your CRM."
          : reply
            ? "Tap to open the new message."
            : "You have an incoming CRM call. Tap to open the CRM.",
        icon: "/prominent-app-192.png",
        tag: message.test ? "crm-test" : message.tag || "crm-call",
        data: { url },
      },
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url;
  const direct =
    typeof path === "string" &&
    ["/inbox?thread=", "/crm?biz=legal&tab=inbox&firm="].some(
      (prefix) => path.startsWith(prefix) && validId(path.slice(prefix.length)),
    );
  const url = new URL(
    direct || ["/crm?biz=hair", "/crm?biz=legal"].includes(path)
      ? path
      : "/crm",
    self.location.origin,
  );
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const existing = windows.find((client) => client.url === url.href);
      if (existing) return existing.focus();
      return self.clients.openWindow(url.href);
    })(),
  );
});
