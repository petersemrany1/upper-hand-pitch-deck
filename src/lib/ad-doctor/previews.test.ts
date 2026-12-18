import { expect, test } from "bun:test";
import { artwork, previewFrame, readCovers } from "./previews";

const car = "https://scontent.example.fbcdn.net/car.jpg",
  other = "https://scontent.example.fbcdn.net/other.jpg",
  hash = "f".repeat(32);
test("Only verified artwork can replace the page avatar", () => {
  for (const bad of [
    car + "?access_token=bad",
    "https://bad.example/a",
    "https://scontent.fbcdn.net/v/t39.30808-1/profile.jpg",
    "https://graph.facebook.com/131/picture",
  ])
    expect(artwork(bad)).toBeUndefined();
  expect(artwork(car)).toBe(car);
});
test("Match by exact video even when uploads are in different order and pages, then by thumbnail hash", async () => {
  const values = await readCovers(
    "act_55",
    [
      { video: "9", hash },
      { video: "8" },
      { video: "13", hash },
      { video: "87" },
    ],
    async (path, q) => {
      if (path === "act_55/adimages")
        return { data: [{ hash, url_256: other }] };
      if (path !== "act_55/advideos") throw Error("wrong scope");
      return q.after
        ? {
            data: [
              {
                id: "9",
                picture: other,
                thumbnails: { data: [{ uri: car, is_preferred: true }] },
              },
            ],
          }
        : {
            data: [{ id: "8", picture: other }],
            paging: { next: "yes", cursors: { after: "a" } },
          };
    },
  );
  expect(values).toEqual([car, other, other, null]);
});
test("Reduced Meta permissions cannot break the leaderboard", async () => {
  expect(
    await readCovers(
      "act_55",
      [{ video: "88", hash }, { video: "12" }],
      async (_, q) => {
        if (q.fields !== "id,picture") throw Error("no permissions");
        return { data: [{ id: "12", picture: car }] };
      },
    ),
  ).toEqual([null, car]);
});
test("Only the Meta iframe preview is embedded, never API keys or supplied HTML", () => {
  const src = "https://www.facebook.com/ads/api/preview_iframe.php?d=abcd";
  expect(previewFrame('<iframe src="' + src + '&amp;t=x"></iframe>')).toBe(
    src + "&t=x",
  );
  for (const bad of [
    src + "&access_token=bad",
    src.replace(".com", ".com.fake"),
    src.replace("preview_iframe", "unknown"),
    "javascript:alert(1)",
  ])
    expect(previewFrame('<iframe src="' + bad + '">')).toBeUndefined();
});
