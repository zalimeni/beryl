// Write the starter tables migration. Run from any folder:
//   pnpm --filter @beryl/core catalog:starter-tables
// The migration is frozen once merged; see starter-tables-sql.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUY_AS_MIGRATION } from './buy-as-sql';
import { CATALOG_GROWTH_MIGRATIONS, STARTER_CATALOG_MIGRATION } from './starter-catalog-sql';
import {
  CATALOG_ALIAS_MIGRATIONS,
  STARTER_TABLES_MIGRATION,
  mergeStarterList,
  renderStarterTablesSql,
} from './starter-tables-sql';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (file: string): string => readFileSync(join(repoRoot, file), 'utf8');

const headFile = fileURLToPath(new URL('./starter-tables.sql', import.meta.url));
const resetFunctionFile = fileURLToPath(new URL('./reset-function.sql', import.meta.url));

const rows = mergeStarterList(
  read(STARTER_CATALOG_MIGRATION),
  CATALOG_GROWTH_MIGRATIONS.map(read),
  CATALOG_ALIAS_MIGRATIONS.map(read),
  read(BUY_AS_MIGRATION),
);
writeFileSync(
  join(repoRoot, STARTER_TABLES_MIGRATION),
  renderStarterTablesSql(
    rows,
    readFileSync(headFile, 'utf8'),
    readFileSync(resetFunctionFile, 'utf8'),
  ),
);
console.log(`wrote ${STARTER_TABLES_MIGRATION}`);
