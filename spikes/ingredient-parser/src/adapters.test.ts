import { describe, expect, it } from "vitest";
import { CANDIDATES } from "./adapters.js";

describe.each(CANDIDATES)("candidate $id", (candidate) => {
  it("reads a plain line", async () => {
    const parsed = await candidate.parse("2 tbsp olive oil");
    expect(parsed.quantity).toBe(2);
    expect(parsed.unit).toBe("tbsp");
    expect(parsed.item?.toLowerCase()).toContain("olive oil");
  });

  it("reads a range and a unicode fraction", async () => {
    expect((await candidate.parse("2-3 carrots")).quantity).toEqual([2, 3]);
    expect((await candidate.parse("½ tsp salt")).quantity).toBe(0.5);
  });

  it("copes with an empty line", async () => {
    const outcome = await Promise.resolve()
      .then(() => candidate.parse(""))
      .then(() => "returned", () => "threw");
    // Finding: ingredient-parser-ts throws a TypeError on "". Callers must drop blank lines first.
    expect(outcome).toBe(candidate.id === "ts" ? "threw" : "returned");
  });
});
