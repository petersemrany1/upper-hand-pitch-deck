// Local fake transport only. Never sends a message.
import { mock } from "bun:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
const win = new Window({
  settings: {
    disableJavaScriptFileLoading: true,
    disableCSSFileLoading: true,
    disableIframePageLoading: true,
  },
});
const doc = win.document;
Object.assign(globalThis, {
  window: win,
  document: doc,
  HTMLElement: win.HTMLElement,
  Node: win.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
});
const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
let sent = 0,
  preview = 0;
function endpoint(team: string) {
  return async ({ data }) => {
    assert.equal(data.leadId, team);
    if (data.action === "review") {
      preview++;
      return {
        state: "review",
        draft: {
          phone: "+61491570006",
          image: undefined,
          proof: "fixture",
          sent: sent > 0,
          body: "fixture",
          number: "AA-1000",
        },
      };
    }
    assert.equal(data.action, "send");
    assert.equal(data.proof, "fixture");
    sent++;
    return { state: "sent" };
  };
}
mock.module("@tanstack/react-start", () => ({ useServerFn: (fn) => fn }));
mock.module("@/lib/booking-pass/hair.functions", () => ({
  hairPassFn: endpoint("hair"),
}));
mock.module("@/legal/lib/booking.functions", () => ({
  legalPassFn: endpoint("legal"),
}));
const { BookingPassButton } =
  await import("../src/components/BookingPassButton");
const root = createRoot(doc.body.appendChild(doc.createElement("main")));
const button = (text: string) =>
  [...doc.querySelectorAll("button")].find((el) => el.textContent === text)!;
const tap = async (text: string) => act(async () => button(text).click());
for (const service of ["hair", "legal"] as const) {
  sent = 0;
  preview = 0;
  await act(async () =>
    root.render(
      <BookingPassButton key={service} service={service} leadId={service} />,
    ),
  );
  assert.equal(preview, 0);
  let opened = 0;
  const show = () =>
    root.render(
      <BookingPassButton
        key={service}
        service={service}
        leadId={service}
        autoOpen
        onAutoOpened={() => opened++}
      />,
    );
  await act(async () => show());
  await act(async () => show());
  assert.equal(opened, 1);
  assert.equal(preview, 1);
  assert.equal(sent, 0);
  assert.equal(doc.querySelector("dialog")!.open, true);
  assert(doc.body.textContent.includes("+61491570006"));
  assert(button("Send booking pass").disabled);
  await tap("Cancel");
  assert.equal(sent, 0);
  await act(async () => show());
  assert.equal(doc.querySelector("dialog")!.open, false);
  await tap("Review booking pass");
  await act(async () =>
    doc.querySelector("img")!.dispatchEvent(new win.Event("load")),
  );
  assert(!button("Send booking pass").disabled);
  await act(async () => {
    button("Send booking pass").click();
    button("Send booking pass").click();
  });
  assert.equal(sent, 1);
  assert(doc.body.textContent.includes("accepted for sending"));
  await tap("Close");
  await tap("View booking pass · Sent");
  assert.equal(button("Send booking pass"), undefined);
  await tap("Close");
  console.log(
    service,
    "UI passed cancel, review, image load gate, double click, close and reopen without resending.",
  );
}
await act(async () => root.unmount());
await win.happyDOM.close();
