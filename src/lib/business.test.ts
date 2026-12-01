import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { rememberView, rememberedView } from "./business";

describe("portal-wide business choice", () => {
  const original = (globalThis as { window?: unknown }).window;
  afterAll(() => {
    (globalThis as { window?: unknown }).window = original;
  });
  beforeEach(() => {
    const store = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    };
  });

  test("nothing picked yet leaves the page default", () => {
    expect(rememberedView(true)).toBeNull();
  });

  test("Legal picked on one page carries to every page until Hair is picked", () => {
    rememberView("legal");
    expect(rememberedView(true)).toBe("legal");
    expect(rememberedView(false)).toBe("legal");
    rememberView("hair");
    expect(rememberedView(true)).toBe("hair");
  });

  test("Both only carries to pages with a Both view; others keep the last single pick", () => {
    rememberView("legal");
    rememberView("both");
    expect(rememberedView(true)).toBe("both");
    expect(rememberedView(false)).toBe("legal");
  });
});
