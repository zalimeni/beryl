// Write the Edge Function's copies of the core files. Run from any folder:
//   pnpm --filter @beryl/core vendor:functions
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VENDOR_TARGETS, vendorCopy } from './vendor';

const srcDir = fileURLToPath(new URL('../../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
for (const target of VENDOR_TARGETS) {
  const outDir = join(repoRoot, target.dir);
  await mkdir(outDir, { recursive: true });
  for (const file of target.files) {
    const text = await readFile(join(srcDir, file.source), 'utf8');
    await writeFile(join(outDir, file.copy), vendorCopy(file.source, text, target.files));
    console.log(`wrote ${target.dir}/${file.copy}`);
  }
}
