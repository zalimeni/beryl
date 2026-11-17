// Write the catalog file for the parser eval from the starter catalog migration and the
// migrations that grow it:
//   pnpm --filter @beryl/core catalog:json <path>
// Then: pnpm --filter @beryl/core eval --catalog <path>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderCatalogJson } from './json';
import { CATALOG_GROWTH_MIGRATIONS, STARTER_CATALOG_MIGRATION } from './starter-catalog-sql';

const target = process.argv[2];
if (!target) {
  console.error('usage: catalog:json <path>');
  process.exit(1);
}
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const sqls = [STARTER_CATALOG_MIGRATION, ...CATALOG_GROWTH_MIGRATIONS].map((file) =>
  readFileSync(join(repoRoot, file), 'utf8'),
);
writeFileSync(target, renderCatalogJson(...sqls));
console.log(`wrote ${target}`);
