// Write the starter buy-as migration. Run from any folder:
//   pnpm --filter @beryl/core catalog:buy-as
// The migration is frozen once merged; see buy-as.ts.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUY_AS_STARTER } from './buy-as';
import { BUY_AS_MIGRATION, renderBuyAsSql } from './buy-as-sql';

const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

await writeFile(join(repoRoot, BUY_AS_MIGRATION), renderBuyAsSql(BUY_AS_STARTER));
console.log(`wrote ${BUY_AS_MIGRATION}`);
