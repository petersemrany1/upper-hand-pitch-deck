// This worker handles call alerts only. The CRM continues to load from the network.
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
  const url = business ? "/crm?biz=" + business : "/crm";
  const name =
    business === "legal" ? "Law firm" : business === "hair" ? "Clinic" : "CRM";
  event.waitUntil(
    self.registration.showNotification(
      message.test ? "CRM call alerts are on" : name + " calling",
      {
        body: message.test
          ? "Tap to open your CRM."
          : "You have an incoming CRM call. Tap to open the CRM.",
        icon: "/crm-icon-192.png",
        tag: message.test ? "crm-test" : message.tag || "crm-call",
        data: { url },
      },
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url;
  const url = new URL(
    ["/crm?biz=hair", "/crm?biz=legal"].includes(path) ? path : "/crm",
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
