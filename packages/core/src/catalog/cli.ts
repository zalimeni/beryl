// Write the starter catalog migration. Run from any folder:
//   pnpm --filter @beryl/core catalog:sql
// The migration is frozen once merged; see starter-catalog.ts.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STARTER_CATALOG } from './starter-catalog';
import { STARTER_CATALOG_MIGRATION, renderStarterCatalogSql } from './starter-catalog-sql';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

await writeFile(
  join(repoRoot, STARTER_CATALOG_MIGRATION),
  renderStarterCatalogSql(STARTER_CATALOG),
);
console.log(`wrote ${STARTER_CATALOG_MIGRATION}`);
