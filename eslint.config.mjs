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
  prettier,
]);
