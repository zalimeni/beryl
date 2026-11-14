import { describe, expect, it } from "vitest";
import { flagReasons, type FlagReason } from "./flag.js";
import { parseHandRolled } from "./handrolled.js";
import type { Parsed } from "./types.js";

const reasonsFor = (raw: string, parsed: Parsed = parseHandRolled(raw)): FlagReason[] => flagReasons(raw, parsed);

describe("flagReasons", () => {
  it.each(["2 cups flour", "1 (14 oz) can chickpeas, drained", "salt, to taste", "2-3 cloves garlic", "1 x 400g tin coconut milk", "2 cups flour, plus extra for dusting"])("accepts %j", (raw) => {
    expect(reasonsFor(raw)).toEqual([]);
  });

  it("never flags a header", () => {
    expect(reasonsFor("For the sauce:")).toEqual([]);
  });

  it("flags a line with no item", () => {
    expect(reasonsFor("2 cups", { quantity: 2, unit: "cup", item: null, note: null, header: false })).toContain("no-item");
  });

  it("flags digits left in the item", () => {
    expect(reasonsFor("juice of 1 lemon")).toContain("digit-in-item");
    expect(reasonsFor("1 lb 2 oz potatoes", { quantity: 1, unit: "lb", item: "2 oz potatoes", note: null, header: false })).toContain("digit-in-item");
  });

  it("flags a quantity that was written but not read", () => {
    expect(reasonsFor("one onion", { quantity: null, unit: null, item: "one onion", note: null, header: false })).toContain("quantity-missing");
  });

  it("flags a short or dotted token that is not a known unit", () => {
    expect(reasonsFor("1 t. vanilla")).toContain("unknown-unit");
    expect(reasonsFor("2 inch piece ginger")).toContain("unknown-unit");
    expect(reasonsFor("1 egg")).not.toContain("unknown-unit");
  });

  it("flags alternatives and lines with several items", () => {
    expect(reasonsFor("2 tbsp butter or olive oil")).toContain("alternative");
    expect(reasonsFor("butter/margarine")).toContain("alternative");
    expect(reasonsFor("salt and pepper")).toContain("multi-item");
  });

  it("does not treat a number range as an alternative", () => {
    expect(reasonsFor("1 or 2 jalapenos")).not.toContain("alternative");
    expect(reasonsFor("2 to 3 cups spinach")).not.toContain("alternative");
  });

  it("flags compound amounts but not 'plus more'", () => {
    expect(reasonsFor("1 cup plus 2 tbsp flour")).toContain("compound-amount");
    expect(reasonsFor("1 cup + 2 tablespoons milk")).toContain("compound-amount");
    expect(reasonsFor("2 tsp salt, plus more to taste")).not.toContain("compound-amount");
  });

  it("flags impossible quantities", () => {
    expect(reasonsFor("1-1/2 cups sugar")).toContain("bad-quantity");
    expect(reasonsFor("0 cups sugar")).toContain("bad-quantity");
  });
});
