import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { capture, writeOutputs, type Status } from './capture';

/** The only thing this tool ever prints: an index, a category, and a status. */
const log = (index: number, category: string, status: Status): void => {
  console.log(`#${index} ${category} ${status}`);
};

async function main(): Promise<void> {
  // pnpm runs scripts inside the package folder. INIT_CWD is where the command was typed.
  const base = process.env.INIT_CWD ?? process.cwd();
  const [path, outName = 'captured'] = process.argv.slice(2);
  const outDir = resolve(base, outName);
  const text = path ? readFileSync(resolve(base, path), 'utf8') : process.env.FIXTURE_CAPTURE_URLS;
  if (!text) {
    console.error('no URL list: pass a file path or set FIXTURE_CAPTURE_URLS');
    process.exit(1);
  }
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    // Never echo the text: it holds addresses.
    console.error('the URL list is not valid JSON');
    process.exit(1);
  }
  const result = await capture(input, {
    fetchFn: fetch,
    sleep: (ms) => sleep(ms),
    log,
    random: () => randomInt(0, 2 ** 31) / 2 ** 31,
    pauseMs: 4000,
  });
  writeOutputs(outDir, result);
  console.log(
    `done: ${result.summary.structures} structures, ${result.summary.ingredientLines} lines`,
  );
}

void main();
