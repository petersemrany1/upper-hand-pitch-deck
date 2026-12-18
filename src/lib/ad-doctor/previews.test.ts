import { attachPosters, savedClip, savedPoster } from "./captured.server";
import posters from "./posters.server.json";
import { expect, test } from "bun:test";
import { artwork, creativeImage, readCovers } from "./previews";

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
test("Generic thumbnails are restricted to Ads Manager frame and image paths", () => {
  for (const path of ["t15.5256-10", "t45.1600-4"]) {
    const url = "https://scontent.xx.fbcdn.net/v/" + path + "/actual.jpg";
    expect(creativeImage(url)).toBe(url);
  }
  expect(
    creativeImage("https://scontent.xx.fbcdn.net/v/t1.2-1/logo.png"),
  ).toBeUndefined();
  expect(
    creativeImage("https://bad.example/v/t15.5256-10/wrong.jpg"),
  ).toBeUndefined();
  expect(creativeImage(car)).toBeUndefined();
});
test("In-portal stills cover verified uploads without sending any clips on the leaderboard", () => {
  let count = 0,
    clips = 0;
  for (const b of ["hair", "legal", "partners"] as const) {
    for (const [id, entry] of Object.entries(posters[b])) {
      const ad = { id, ...entry };
      const result = savedPoster(b, ad)!;
      expect(result.thumbnail).toMatch(/^data:image\/(png|jpeg|webp);base64,/);
      expect(Object.keys(result).sort()).toEqual(["hasClip", "thumbnail"]);
      expect(savedPoster(b, { id, creative: "0", video: "0" })).toBeUndefined();
      expect(savedPoster(b, { ...ad, changed: true })).toBeUndefined();
      if (result.hasClip) {
        expect(savedClip(b, ad)).toMatch(/^data:video\/mp4;base64,/);
        clips++;
      }
      count++;
    }
  }
  expect(count).toBe(40);
  expect(clips).toBe(4);
});
test("Reused footage matches in the same business only. Replaced ad, different account or ad ID alone cannot retrieve the old video", () => {
  const original = { id: "120252481130760748", video: "1459127209085490" };
  expect(savedPoster("hair", { ...original, id: "42" })).toEqual(
    savedPoster("hair", original),
  );
  expect(savedClip("legal", original)).toBeUndefined();
  expect(savedClip("hair", { id: original.id })).toBeUndefined();
  expect(
    savedClip("hair", { ...original, video: "30058676440405430" }),
  ).toBeUndefined();
});

test("The public row IDs choose the saved artwork even when Meta withheld its story cover", () => {
  const ad = {
    id: "120252481130760748",
    video: "1459127209085490",
    creative: "5",
    thumbnail: undefined,
  };
  const changed = { ...ad, changed: true };
  const other = { ...ad, video: "4" };
  const ads = [ad, changed, other];
  attachPosters("hair", ads);
  expect(ads[0]).toMatchObject({
    hasClip: true,
    thumbnail: expect.stringMatching(/^data:image\/jpeg;base64,/),
  });
  expect(ads[1].thumbnail).toBeUndefined();
  expect(ads[2].thumbnail).toBeUndefined();
});
