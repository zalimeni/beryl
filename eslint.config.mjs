import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const webFiles = ['apps/web/**/*.{js,jsx,mjs,ts,tsx}'];

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '**/.next/**',
    '**/dist/**',
    '**/coverage/**',
    '**/next-env.d.ts',
    // Spikes are standalone, throwaway packages with their own tooling.
    'spikes/**',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: webFiles,
    extends: [nextVitals, nextTypescript],
    settings: { next: { rootDir: 'apps/web' } },
  },
  {
    // E2E specs must get `test` from ./helpers, which adds the bypass
    // headers for the base origin only (#480).
    files: ['apps/web/e2e/**/*.e2e.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@playwright/test',
              importNames: ['test', 'expect', 'default'],
              message: 'Import test and expect from ./helpers.',
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  prettier,
]);
