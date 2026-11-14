import { describe, expect, it } from "vitest";
import { loadFixtures } from "./evaluate.js";
import { normalizeUnit } from "./units.js";

describe.each(["dev", "holdout"] as const)("%s fixtures", (set) => {
  const fixtures = loadFixtures(set);

  it("has unique ids and raw lines", () => {
    expect(new Set(fixtures.map((f) => f.id)).size).toBe(fixtures.length);
    expect(new Set(fixtures.map((f) => f.raw)).size).toBe(fixtures.length);
  });

  it("uses well-formed fields", () => {
    for (const f of fixtures) {
      const quantityOk = f.quantity === null || typeof f.quantity === "number" || (Array.isArray(f.quantity) && f.quantity.length === 2 && f.quantity[0] <= f.quantity[1]);
      expect(quantityOk, f.id).toBe(true);
      expect(typeof f.shape, f.id).toBe("string");
      if (f.shape === "header") expect([f.quantity, f.unit, f.item, f.note], f.id).toEqual([null, null, null, null]);
      else expect(f.item, f.id).toBeTruthy();
    }
  });

  it("writes every unit in canonical form", () => {
    // Units outside the table are allowed on purpose (they probe unsupported units),
    // but a known unit must be spelled canonically.
    for (const f of fixtures) {
      if (f.unit !== null && normalizeUnit(f.unit) !== null) expect(normalizeUnit(f.unit), f.id).toBe(f.unit);
    }
  });
});

describe("fixture sets together", () => {
  const dev = loadFixtures("dev");
  const holdout = loadFixtures("holdout");

  it("has at least 150 lines in total", () => {
    expect(dev.length + holdout.length).toBeGreaterThanOrEqual(150);
  });

  it("keeps the holdout lines out of the design set", () => {
    const devRaw = new Set(dev.map((f) => f.raw));
    expect(holdout.filter((f) => devRaw.has(f.raw))).toEqual([]);
  });

  it("covers the shapes the issue asks for", () => {
    const shapes = new Set([...dev, ...holdout].map((f) => f.shape));
    for (const shape of ["int", "fraction", "mixed", "unicode", "decimal", "range", "count", "size", "package", "prep", "no-qty", "alternative", "header", "metric", "abbrev", "plural", "messy"]) {
      expect(shapes.has(shape), shape).toBe(true);
    }
  });
});
