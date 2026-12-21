import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end suite for the TestHost. It asserts what the content seeded by `contentseed/` and
 * `Fixtures/` renders through the host's views, so it must run against a stack booted on a FRESH
 * database (`./scripts/StartIntegrationHost.sh`, which drops the DB volume unless `-p` is passed).
 * Every test is read-only except the `*.write.spec.ts` files, which run in the `writes` project after
 * all read-only tests, and the `*.exclusive.spec.ts` files, which run after those. Both sweep what they create, so the suite can be re-run against the same stack.
 * `account.write.spec.ts` reads the account emails from the stack's smtp4dev mail catcher
 * (`SMTP4DEV_URL`, default http://localhost:45852).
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
    // Logs the seeded admin in once and saves the session for admin.spec.ts (the login endpoint is
    // rate-limited and the account locks after 5 failures, so never log in per test).
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
      testIgnore: /\.(write|exclusive)\.spec\.ts/,
    },
    // Specs that create, publish and delete content: only after every read-only spec, which asserts the
    // seeded state exactly (page lists, navbar), has finished.
    {
      name: 'writes',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['chromium'],
      testMatch: /\.write\.spec\.ts/,
    },
    // Specs that put the installation in a state other specs assert it isn't in (a tenant that fails).
    {
      name: 'exclusive',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['writes'],
      testMatch: /\.exclusive\.spec\.ts/,
    },
  ],
});
