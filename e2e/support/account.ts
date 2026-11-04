import { expect, type Page } from '@playwright/test';

/** Meets the CMS password policy: 12+ characters with upper, lower, digit and symbol. */
export const PASSWORD = 'E2e-Account-Pass1!';

/**
 * A fresh address per test, so the suite re-runs against the same stack (registered users are left in
 * the database) and each test finds only its own mail in smtp4dev.
 */
export function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

/** Registers `email` and asserts the "check your email" confirmation page. */
export async function register(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/Identity/Account/Register');
  await page.locator('input[name="Input.Email"]').fill(email);
  await page.locator('input[name="Input.Password"]').fill(password);
  await page.locator('input[name="Input.ConfirmPassword"]').fill(password);
  await page.locator('#registerSubmit').click();
  await expect(page).toHaveURL(/\/Identity\/Account\/RegisterConfirmation/);
  await expect(page.getByText('Please check your email to confirm your account.')).toBeVisible();
}

/** Submits the login form; the caller asserts the outcome. */
export async function submitLogin(page: Page, email: string, password = PASSWORD): Promise<void> {
  await page.goto('/Identity/Account/Login');
  await page.locator('input[name="Input.Email"]').fill(email);
  await page.locator('input[name="Input.Password"]').fill(password);
  await page.locator('#login-submit').click();
}

/** Logs in and asserts the session works: the account's Manage profile page opens. */
export async function login(page: Page, email: string, password = PASSWORD): Promise<void> {
  await submitLogin(page, email, password);
  await page.waitForURL((url) => !url.pathname.startsWith('/Identity/Account/Login'));
  await expectSignedIn(page);
}

export async function expectSignedIn(page: Page): Promise<void> {
  const response = await page.goto('/Identity/Account/Manage');
  expect(response?.status(), 'Manage page status').toBe(200);
  await expect(page).toHaveURL(/\/Identity\/Account\/Manage/);
  await expect(page.getByRole('heading', { name: 'Profile' })).toBeVisible();
}

/** Opens an email confirmation link and asserts it confirmed the address. */
export async function confirm(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await expect(page.getByText('Thank you for confirming your email.')).toBeVisible();
}
