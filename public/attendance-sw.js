// Only opaque, account-scoped alert IDs leave the signed-in page.
const valid = (id) =>
  typeof id === "string" &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    /* Show the generic notice. */
  }
  const reply = valid(payload?.reply) ? payload.reply : null;
  event.waitUntil(
    self.registration.showNotification("BOLD · Attendance", {
      body: payload?.test
        ? "Reply alerts are on for this device."
        : "New appointment reply. Tap to view it securely.",
      icon: "/prominent-app-192.png",
      tag: reply || "attendance-test",
      data: { reply },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const id = event.notification.data?.reply;
  const reply = valid(id) ? id : null;
  const url = new URL("/attendance-manager", self.location.origin);
  if (reply) url.searchParams.set("reply", reply);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const tab = windows.find(
        (w) =>
          new URL(w.url).origin === url.origin &&
          new URL(w.url).pathname === url.pathname,
      );
      if (tab) {
        try {
          await tab.focus();
          if (reply) tab.postMessage({ type: "attendance-reply", reply });
          return;
        } catch {
          /* Open a new window if this one has closed. */
        }
      }
      return self.clients.openWindow(url.href);
    })(),
  );
});
