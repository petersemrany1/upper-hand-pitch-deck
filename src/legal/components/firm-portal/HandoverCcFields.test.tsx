import { afterAll, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { act, useState } from "react";
import { parseHandoverCc } from "@/legal/lib/handover-recipients";
import { HandoverCcFields } from "./HandoverCcFields";

const browser = new Window();
const globals = {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
};
const previous = Object.getOwnPropertyDescriptors(globalThis);
for (const [name, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}
const { createRoot } = await import("react-dom/client");
afterAll(() => {
  for (const name of Object.keys(globals)) {
    if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
    else Reflect.deleteProperty(globalThis, name);
  }
  return browser.happyDOM.close();
});

test("preserves saved CCs while adding, pasting and removing recipients", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  let values: string[] = [];
  function Form() {
    const [emails, setEmails] = useState(["existing@example.test"]);
    values = emails;
    return <HandoverCcFields emails={emails} onChange={setEmails} />;
  }
  const root = createRoot(container);
  await act(async () => root.render(<Form />));
  try {
    const add = () =>
      [...container.querySelectorAll("button")].find((button) =>
        button.textContent?.includes("Add another person"),
      )!;
    await act(async () => add().click());
    expect(values).toEqual(["existing@example.test", ""]);
    const clipboard = new browser.DataTransfer();
    clipboard.setData(
      "text",
      "First@example.test;second@example.test\nthird@example.test",
    );
    const paste = new browser.ClipboardEvent("paste", {
      bubbles: true,
      cancelable: true,
      clipboardData: clipboard,
    });
    await act(async () => {
      container
        .querySelectorAll("input")[1]!
        .dispatchEvent(paste as unknown as Event);
    });
    expect(values).toEqual([
      "existing@example.test",
      "First@example.test",
      "second@example.test",
      "third@example.test",
    ]);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="Remove CC email 1"]')!
        .click(),
    );
    expect(parseHandoverCc(values)).toEqual([
      "first@example.test",
      "second@example.test",
      "third@example.test",
    ]);
    await act(async () => add().click());
    expect(parseHandoverCc(values)).toHaveLength(3);
    expect(() => parseHandoverCc([...values, "wrong-address"])).toThrow(
      "Check this CC email address",
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
