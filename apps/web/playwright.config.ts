import { defineConfig, devices } from '@playwright/test';

// Browser tests for a deployed Beryl. They run against a Vercel preview that
// points at a Supabase preview branch, never at production. See
// docs/testing.md.
//
// Every value comes from the environment, so none is in the repo:
//   E2E_BASE_URL                    the site to test (default: local dev server)
//   VERCEL_AUTOMATION_BYPASS_SECRET Vercel "Protection Bypass for Automation"
//   E2E_CHROME_PATH                 optional: use this Chrome, not Playwright's
//   E2E_ALLOW_WRITES                "true" to run the journeys that sign in
//
// The test people's passwords have public test defaults in e2e/people.ts.

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const chromePath = process.env.E2E_CHROME_PATH;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  outputDir: './e2e-results/artifacts',
  // The journeys write to one shared database, so they run one at a time.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [['list'], ['junit', { outputFile: './e2e-results/junit.xml' }]]
    : [['list']],
  use: {
    baseURL,
    // Traces record request headers, so they would hold the bypass secret.
    // Never turn them on in CI: the workflow uploads this output (#409).
    trace: 'off',
    screenshot: 'only-on-failure',
    // The site sends every request to its own origin, so the bypass header
    // goes nowhere else. Vercel documents this setup for Playwright.
    extraHTTPHeaders: bypassSecret
      ? {
          'x-vercel-protection-bypass': bypassSecret,
          'x-vercel-set-bypass-cookie': 'true',
        }
      : {},
  },
  projects: [
    {
      name: 'mobile',
      use: {
        ...devices['Pixel 7'],
        ...(chromePath ? { launchOptions: { executablePath: chromePath } } : {}),
      },
    },
  ],
});
