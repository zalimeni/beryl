import { describe, expect, it } from "vitest";
import { parseHandRolled } from "./handrolled.js";

type Row = [raw: string, quantity: number | [number, number] | null, unit: string | null, item: string | null, note?: string | null];

describe("parseHandRolled", () => {
  const rows: Row[] = [
    ["2 cups all-purpose flour", 2, "cup", "all-purpose flour"],
    ["1 1/2 cups milk", 1.5, "cup", "milk"],
    ["1½ cups flour", 1.5, "cup", "flour"],
    ["¾ cup sugar", 0.75, "cup", "sugar"],
    [".5 tsp salt", 0.5, "tsp", "salt"],
    ["2-3 cloves garlic", [2, 3], "clove", "garlic"],
    ["2 to 3 cups spinach", [2, 3], "cup", "spinach"],
    ["1 or 2 jalapenos", [1, 2], null, "jalapenos"],
    ["2–3 sprigs thyme", [2, 3], "sprig", "thyme"],
    ["2 eggs", 2, null, "eggs"],
    ["1 large onion", 1, null, "onion", "large"],
    ["1 (14 oz) can chickpeas, drained", 1, "can", "chickpeas", "drained"],
    ["1 15-ounce can black beans", 1, "can", "black beans"],
    ["1 x 400g tin coconut milk", 1, "can", "coconut milk"],
    ["2 tbsp olive oil, divided", 2, "tbsp", "olive oil", "divided"],
    ["2 cups chopped onion", 2, "cup", "onion", "chopped"],
    ["1 tbsp freshly grated ginger", 1, "tbsp", "ginger", "freshly grated"],
    ["salt, to taste", null, null, "salt", "to taste"],
    ["Salt to taste", null, null, "salt", "to taste"],
    ["oil for greasing the pan", null, null, "oil", "for greasing the pan"],
    ["500g chicken breast", 500, "g", "chicken breast"],
    ["25 g/1 oz butter", 25, "g", "butter"],
    ["8 fl. oz. cream", 8, "fl oz", "cream"],
    ["1 cup (240 ml) milk", 1, "cup", "milk"],
    ["a pinch of salt", 1, "pinch", "salt"],
    ["pinch of nutmeg", 1, "pinch", "nutmeg"],
    ["half an onion", 0.5, null, "onion"],
    ["one 14-oz can tomatoes", 1, "can", "tomatoes"],
    ["- 1 cup flour", 1, "cup", "flour"],
    ["1 cup plus 2 tbsp flour", 1, "cup", "flour", "plus 2 tbsp"],
    ["2 tablespoons of sugar", 2, "tbsp", "sugar"],
  ];

  it.each(rows)("parses %j", (raw, quantity, unit, item, note) => {
    const parsed = parseHandRolled(raw);
    expect(parsed.header).toBe(false);
    expect(parsed.quantity).toEqual(quantity);
    expect(parsed.unit).toBe(unit);
    expect(parsed.item).toBe(item);
    if (note !== undefined) expect(parsed.note).toBe(note);
  });

  it.each(["For the sauce:", "FOR THE FILLING", "Marinade:", "To serve:"])("detects the header %j", (raw) => {
    expect(parseHandRolled(raw)).toMatchObject({ header: true, item: null, quantity: null });
  });

  it("does not call a normal line a header", () => {
    expect(parseHandRolled("fresh basil, for serving").header).toBe(false);
  });

  it("never throws on odd input", () => {
    for (const raw of ["", "   ", "-", "()", "1", "1/0 cup salt", "💥", ",,,"]) {
      expect(() => parseHandRolled(raw)).not.toThrow();
    }
  });

  it("documents known gaps", () => {
    // These are wrong on purpose. The flag rule is what catches them. See flag.test.ts.
    expect(parseHandRolled("4 boneless, skinless chicken thighs").item).toBe("boneless");
    expect(parseHandRolled("1-1/2 cups sugar").quantity).toEqual([1, 0.5]);
  });
});
