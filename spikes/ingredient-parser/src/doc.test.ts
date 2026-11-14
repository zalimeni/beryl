import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderReport } from "./report.js";

describe("docs/spikes/ingredient-parser.md", () => {
  it("contains every table that `pnpm eval` prints, word for word", async () => {
    const doc = readFileSync(fileURLToPath(new URL("../../../docs/spikes/ingredient-parser.md", import.meta.url)), "utf8");
    const { tables } = await renderReport(["dev", "holdout"]);
    expect(tables.length).toBeGreaterThan(0);
    for (const table of tables) {
      expect(doc, `table is missing or changed:\n${table}\nRun "pnpm eval" and paste the new tables into the page.`).toContain(table);
    }
  });
});
