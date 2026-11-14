import { describe, expect, it } from "vitest";
import { itemKey, itemLenientMatch, noteKey, quantityEqual, score } from "./score.js";
import type { Fixture, Parsed } from "./types.js";

describe("quantityEqual", () => {
  it.each([
    [2, 2, true],
    [2, [2, 2], true],
    [[1, 2], [1, 2], true],
    [[1, 2], [1, 3], false],
    [0.6667, 2 / 3, true],
    [null, null, true],
    [null, 0, false],
    [1, null, false],
  ] as const)("%j vs %j is %s", (a, b, expected) => {
    expect(quantityEqual(a as never, b as never)).toBe(expected);
  });
});

describe("itemKey", () => {
  it("ignores case, punctuation, ampersands and plural endings", () => {
    expect(itemKey("Salt & Pepper")).toBe(itemKey("salt and pepper"));
    expect(itemKey("Eggs")).toBe(itemKey("egg"));
    expect(itemKey("berries")).toBe(itemKey("berry"));
  });
  it("returns null for empty text", () => {
    expect(itemKey("")).toBeNull();
    expect(itemKey(null)).toBeNull();
  });
});

describe("noteKey", () => {
  it("compares notes as sets of words", () => {
    expect(noteKey("finely chopped")).toBe(noteKey("Chopped, finely"));
    expect(noteKey(null)).toBe("");
  });
});

describe("itemLenientMatch", () => {
  it("accepts leading modifiers and trailing comma text", () => {
    expect(itemLenientMatch("onion", "large onion")).toBe(true);
    expect(itemLenientMatch("olive oil", "olive oil, divided")).toBe(true);
  });
  it("rejects a different item", () => {
    expect(itemLenientMatch("onion", "onion powder")).toBe(false);
    expect(itemLenientMatch("onion", null)).toBe(false);
  });
});

describe("score", () => {
  const fixture: Fixture = { id: "t1", raw: "2 tbsp olive oil, divided", quantity: 2, unit: "tbsp", item: "olive oil", note: "divided", shape: "prep" };
  const good: Parsed = { quantity: 2, unit: "tablespoon", item: "Olive Oil", note: "divided", header: false };

  it("accepts a right parse with different unit spelling and case", () => {
    expect(score(fixture, good)).toMatchObject({ quantity: true, unit: true, item: true, line: true, lineWithNote: true });
  });

  it("separates line from line-with-note", () => {
    expect(score(fixture, { ...good, note: null })).toMatchObject({ line: true, lineWithNote: false });
  });

  it("marks a wrong unit as wrong", () => {
    expect(score(fixture, { ...good, unit: null })).toMatchObject({ unit: false, line: false });
  });

  it("requires the header flag to match", () => {
    const header: Fixture = { id: "t2", raw: "For the sauce:", quantity: null, unit: null, item: null, note: null, shape: "header" };
    const blank: Parsed = { quantity: null, unit: null, item: null, note: null, header: false };
    expect(score(header, { ...blank, header: true }).line).toBe(true);
    expect(score(header, blank).line).toBe(false);
  });
});

describe("unit comparison", () => {
  const base: Fixture = { id: "u1", raw: "1 knob butter", quantity: 1, unit: "knob", item: "butter", note: null, shape: "hard" };
  const parsed: Parsed = { quantity: 1, unit: "knob", item: "butter", note: null, header: false };

  it("matches the same unknown unit, ignoring plural", () => {
    expect(score(base, parsed).unit).toBe(true);
    expect(score(base, { ...parsed, unit: "knobs" }).unit).toBe(true);
  });

  it("does not match two different unknown units", () => {
    expect(score(base, { ...parsed, unit: "cube" }).unit).toBe(false);
  });

  it("does not match a unit with no unit", () => {
    expect(score(base, { ...parsed, unit: null }).unit).toBe(false);
  });
});
