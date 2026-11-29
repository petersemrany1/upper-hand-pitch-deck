import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

test("a lock-screen notification opens the right CRM and cannot navigate off-site", async () => {
  const handlers = new Map();
  const notifications: Array<{ name: string; options: NotificationOptions }> =
    [];
  const opened: string[] = [];
  const origin = "https://crm.example.test";
  const self = {
    location: { origin },
    addEventListener: (name: string, handler: Function) =>
      handlers.set(name, handler),
    registration: {
      showNotification: (name: string, options: NotificationOptions) =>
        notifications.push({ name, options }),
    },
    clients: {
      matchAll: async () => [],
      openWindow: async (url: string) => opened.push(url),
    },
  };
  runInContext(
    readFileSync(
      new URL("../../../public/crm-call-sw.js", import.meta.url),
      "utf8",
    ),
    createContext({ self, URL }),
  );
  let done: Promise<unknown>;
  const waitUntil = (p: Promise<unknown>) => {
    done = p;
  };
  for (const business of ["hair", "legal"]) {
    handlers.get("push")({
      data: { json: () => ({ business, tag: "synthetic-call" }) },
      waitUntil,
    });
    await done!;
    expect(notifications.at(-1)?.options.data.url).toBe("/crm?biz=" + business);
    handlers.get("notificationclick")({
      notification: { ...notifications.at(-1)?.options, close() {} },
      waitUntil,
    });
    await done!;
    expect(opened.at(-1)).toBe(origin + "/crm?biz=" + business);
  }
  handlers.get("notificationclick")({
    notification: { data: { url: "https://unrelated.example/" }, close() {} },
    waitUntil,
  });
  await done!;
  expect(opened.at(-1)).toBe(origin + "/crm");
});
