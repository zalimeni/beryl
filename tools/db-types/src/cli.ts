import { writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { generateTypes, outputFile } from './generate';

const source = await generateTypes();
await writeFile(outputFile, source);
console.log(`Wrote ${relative(process.cwd(), outputFile)}.`);
