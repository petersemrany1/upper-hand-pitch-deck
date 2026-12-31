import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BizChip } from "./bits";
import { ScriptTab } from "./ScriptTab";

for (const [business, short, full, visit, other] of [
  ["hair", "Hair", "Hair transplant", "hair transplant consultation", "family law consultation"],
  ["legal", "Legal", "Family Law", "family law consultation", "hair transplant consultation"],
] as const) {
  test(`${short} has a readable label and the corresponding script even without colour`, () => {
    for (const expanded of [false, true]) {
      const badge = renderToStaticMarkup(<BizChip business={business} full={expanded} />);
      expect(badge).toContain(`data-at-business="${business}"`);
      expect(badge).toContain("<svg");
      expect(badge).toContain(`>${expanded ? full : short}</span>`);
    }
    const page = renderToStaticMarkup(<ScriptTab initialBusiness={business} />);
    expect(page).toContain(`data-at-business="${business}" aria-pressed="true"`);
    expect(page).toContain(visit);
    expect(page).not.toContain(other);
  });
}
