import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { PORTAL_BRAND, portalHead } from "../legal-host";

const asset = (path: string) =>
  readFileSync(new URL("../../../public" + path, import.meta.url));

test("BOLD phone apps keep separate install identities and use the Prominent spotlight", () => {
  const spotlight = readFileSync(new URL("../../legal/assets/prominent-spotlight-icon.png", import.meta.url));
  expect(asset(PORTAL_BRAND.logo).equals(spotlight)).toBe(true);
  expect(portalHead().links).toEqual([
    { rel: "apple-touch-icon", sizes: "180x180", href: "/prominent-app-180.png" },
  ]);
  for (const [file, id, name] of [
    ["crm", "/crm", "BOLD CRM"],
    ["attendance", "/attendance-manager", "BOLD Attendance Manager"],
  ]) {
    const app = JSON.parse(asset("/" + file + ".webmanifest").toString());
    expect(app).toMatchObject({ id, name, start_url: id, display: "standalone" });
    expect(app.icons.map((icon: { src: string }) => icon.src)).toEqual([
      "/prominent-app-192.png",
      "/prominent-app-512.png",
    ]);
  }
  for (const size of [180, 192, 512]) {
    const png = asset("/prominent-app-" + size + ".png");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
    // Earlier installations may still request either previous set of icons.
    expect(asset("/bold-app-" + size + ".png").equals(png)).toBe(true);
    if (size !== 180) expect(asset("/crm-icon-" + size + ".png").equals(png)).toBe(true);
  }
});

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
    expect(notifications.at(-1)?.options.icon).toBe("/prominent-app-192.png");
    expect(notifications.at(-1)?.name).toStartWith("BOLD");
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
    expect(alerts[0]!.options.icon).toBe("/prominent-app-192.png");
    expect(alerts[0]!.title).toStartWith("BOLD");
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
