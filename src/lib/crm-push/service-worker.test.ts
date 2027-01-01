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
    addEventListener: (name: string, handler: unknown) =>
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

test("phone replies stay private and open the right BOLD view", async () => {
  const origin = "https://portal.example.test";
  const reply = "f67df41b-8f15-440c-ad3b-65a3a8ddc145";
  for (const [file, business, path] of [
    ["attendance-sw", "hair", "/attendance-manager?reply=" + reply],
    ["crm-call-sw", "legal", "/crm?biz=legal&tab=inbox&firm=" + reply],
    ["crm-call-sw", "hair", "/inbox?thread=" + reply],
  ]) {
    const handlers = new Map();
    const alerts: { title: string; options: NotificationOptions }[] = [];
    const opened: string[] = [];
    const self = {
      location: { origin },
      addEventListener: (name: string, fn: unknown) => handlers.set(name, fn),
      registration: {
        showNotification: (title: string, options: NotificationOptions) =>
          alerts.push({ title, options }),
      },
      clients: {
        matchAll: async () => [],
        openWindow: (url: string) => opened.push(url),
      },
    };
    runInContext(
      readFileSync(
        new URL(`../../../public/${file}.js`, import.meta.url),
        "utf8",
      ),
      createContext({ self, URL }),
    );
    let done: Promise<unknown>;
    const waitUntil = (p: Promise<unknown>) => {
      done = p;
    };
    handlers.get("push")({
      data: {
        json: () => ({
          business,
          reply,
          name: "private name",
          body: "private text",
        }),
      },
      waitUntil,
    });
    await done!;
    expect(JSON.stringify(alerts)).not.toContain("private");
    expect(alerts[0]!.title).not.toContain("calling");
    handlers.get("notificationclick")({
      notification: { ...alerts[0]!.options, close() {} },
      waitUntil,
    });
    await done!;
    expect(opened[0]).toBe(origin + path);
    handlers.get("notificationclick")({
      notification: {
        data: {
          reply: "https://invalid.example",
          url: "https://invalid.example",
        },
        close() {},
      },
      waitUntil,
    });
    await done!;
    expect(opened[1]).toBe(
      origin + (file === "attendance-sw" ? "/attendance-manager" : "/crm"),
    );
  }
});
