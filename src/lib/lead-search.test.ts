import { describe, expect, test } from "bun:test";
import { conversationMatches, leadSearchFilter, phoneDigits, rankLeadHits } from "./lead-search";

describe("leadSearchFilter", () => {
  test("needs at least two letters or four digits", () => {
    expect(leadSearchFilter("j")).toBeNull();
    expect(leadSearchFilter("041")).toBeNull();
  });
  test("one word searches first and last name", () => {
    expect(leadSearchFilter("Jake")).toBe("first_name.ilike.*jake*,last_name.ilike.*jake*");
  });
  test("first and last name must both match, either way round", () => {
    expect(leadSearchFilter("jake betridge")).toBe(
      "and(first_name.ilike.*jake*,last_name.ilike.*bet*),and(first_name.ilike.*bet*,last_name.ilike.*jake*),first_name.ilike.*jake betridge*",
    );
  });
  test("phone numbers match however they are typed", () => {
    expect(phoneDigits("0412 345 678")).toBe("412345678");
    expect(phoneDigits("+61 412 345")).toBe("412345");
    expect(leadSearchFilter("0412 345")).toBe("phone.ilike.*412345*");
  });
  test("strips characters that would break the filter", () => {
    expect(leadSearchFilter("o'neil, (x)")).toBe(
      "and(first_name.ilike.*o*,last_name.ilike.*nei*),and(first_name.ilike.*nei*,last_name.ilike.*o*),first_name.ilike.*o neil x*",
    );
  });
});

describe("rankLeadHits", () => {
  const rows = [
    { id: "1", first_name: "Jake", last_name: "Smith", phone: "+61400000001" },
    { id: "2", first_name: "Jake", last_name: "Betridge", phone: "+61400000002" },
    { id: "3", first_name: "Jake", last_name: "Betridge", phone: "0400000002" },
    { id: "4", first_name: "Jake Betridge", last_name: null, phone: "+61400000004" },
    { id: "5", first_name: "No", last_name: "Phone", phone: null },
  ];
  test("keeps only full-name matches, one per number, exact first", () => {
    expect(rankLeadHits(rows, "jake betridge", []).map((h) => h.id)).toEqual(["2", "4"]);
  });
  test("skips numbers that already have a conversation", () => {
    expect(rankLeadHits(rows, "jake", ["0400000002"]).map((h) => h.id)).toEqual(["1", "4"]);
  });
  test("forgives a small spelling slip, after exact matches", () => {
    const typo = [
      { id: "6", first_name: "Jake", last_name: "Bettridge", phone: "+61411486428" },
      { id: "7", first_name: "Jake", last_name: "Betts", phone: "+61400000007" },
      ...rows,
    ];
    expect(rankLeadHits(typo, "jake betridge", []).map((h) => h.id)).toEqual(["2", "4", "6"]);
    expect(rankLeadHits(typo, "betridge", []).map((h) => h.id)).toEqual(["2", "4", "6"]);
    expect(rankLeadHits(typo, "jake bet", []).map((h) => h.id)).toEqual(["6", "7", "2", "4"]);
  });
  test("matches by number", () => {
    expect(rankLeadHits(rows, "0400 000 004", []).map((h) => h.name)).toEqual(["Jake Betridge"]);
  });
});

test("conversationMatches mirrors the server's search", () => {
  const c = { name: "Ed Muntz", phone: "+61422869700", organisation: null, preview: "Hi Ed" };
  expect(conversationMatches(c, "muntz")).toBe(true);
  expect(conversationMatches(c, "869700")).toBe(true);
  expect(conversationMatches(c, "betridge")).toBe(false);
});
