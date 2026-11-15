// Write the Edge Function's copies of the core files. Run from any folder:
//   pnpm --filter @beryl/core vendor:functions
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VENDOR_DIR, VENDORED_FILES, vendorCopy } from './vendor';

const srcDir = fileURLToPath(new URL('../../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const outDir = join(repoRoot, VENDOR_DIR);

await mkdir(outDir, { recursive: true });
for (const file of VENDORED_FILES) {
  const text = await readFile(join(srcDir, file.source), 'utf8');
  await writeFile(join(outDir, file.copy), vendorCopy(file.source, text));
  console.log(`wrote ${VENDOR_DIR}/${file.copy}`);
}
