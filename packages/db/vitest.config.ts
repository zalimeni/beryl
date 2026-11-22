import { defineConfig } from 'vitest/config';

// Most tests load the migrated database from a dump that the global setup
// builds once (see src/global-setup.ts). schema.test.ts is its own project
// with no global setup, so it keeps applying every migration from zero.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'dump',
          include: ['src/**/*.test.ts'],
          exclude: ['src/schema.test.ts'],
          globalSetup: ['./src/global-setup.ts'],
        },
      },
      {
        test: {
          name: 'from-zero',
          include: ['src/schema.test.ts'],
        },
      },
    ],
  },
});
