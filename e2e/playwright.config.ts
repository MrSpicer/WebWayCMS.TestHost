import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end suite for the TestHost: four sites on two tenants, on five hosts (support/sites.ts). It asserts what the content
 * seeded by `contentseed/` and `Fixtures/` renders, so it must run against a stack booted on a FRESH database
 * (`./scripts/StartIntegrationHost.sh`, which drops the DB volume unless `-p` is passed). Every test is read-only except the
 * `*.write.spec.ts` files, which run in the `writes` project after all read-only tests, and the `*.exclusive.spec.ts` files,
 * which run after those. Both sweep what they create, so the suite can be run again on the same stack.
 * Account emails are read from the stack's smtp4dev mail catcher (`SMTP4DEV_URL`, default http://localhost:45852).
 * COVERAGE.md says which spec tests which feature.
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:45847',
    trace: 'retain-on-failure',
  },
  projects: [
    // Logs the seeded admin in once per admin host name and saves the sessions (the login endpoint is
    // rate-limited and the account locks after 5 failures, so never log in per test).
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
      testIgnore: [/\.(write|exclusive|last)\.spec\.ts/, /phone\.spec\.ts/],
    },
    // The public pages at phone size, still in Chromium.
    {
      name: 'phone',
      use: { ...devices['Pixel 7'] },
      dependencies: ['setup'],
      testMatch: /phone\.spec\.ts/,
    },
    // Specs that create, publish and delete content: only after every read-only spec, which asserts the
    // seeded state exactly (page lists, navbar), has finished.
    {
      name: 'writes',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['chromium', 'phone'],
      testMatch: /\.write\.spec\.ts/,
    },
    // Specs that put the installation in a state other specs assert it isn't in (a tenant that fails, another default
    // site): one at a time.
    {
      name: 'exclusive',
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['writes'],
      testMatch: /\.exclusive\.spec\.ts/,
    },
    // Only a full run has called every MCP tool, so this one fails after part of the suite.
    {
      name: 'last',
      dependencies: ['exclusive'],
      testMatch: /\.last\.spec\.ts/,
    },
  ],
});
