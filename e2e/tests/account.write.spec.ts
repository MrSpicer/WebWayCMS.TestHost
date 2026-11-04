import { expect, test } from '@playwright/test';

import { confirm, login, PASSWORD, register, submitLogin, uniqueEmail } from '../support/account';
import { linkFrom, waitForMails } from '../support/mail';

// Account email flows end to end: the CMS sends through the stack's smtp4dev mail catcher
// (docker-compose.yml `Smtp__*`), and each test reads its own mail through the smtp4dev REST API.
// Every test registers a fresh address and the users are left in the database, so the suite re-runs
// against the same stack. It runs in the `writes` project with no saved session (anonymous). The stack
// raises the auth rate limit (`AuthRateLimiting__PermitLimit`); at the CMS default of 5 requests per
// minute per endpoint family these logins would get 429s.

const CONFIRM_SUBJECT = 'Confirm your email';
const RESET_SUBJECT = 'Reset Password';

test.describe('account emails', () => {
  test('register, confirm by email, then log in', async ({ page }) => {
    const email = uniqueEmail();
    await register(page, email);

    const [mail] = await waitForMails(email, CONFIRM_SUBJECT);
    await confirm(page, await linkFrom(mail));

    await login(page, email);
  });

  test('an unconfirmed account cannot log in', async ({ page }) => {
    const email = uniqueEmail();
    await register(page, email);

    await submitLogin(page, email);

    await expect(page).toHaveURL(/\/Identity\/Account\/Login/);
    await expect(page.getByText('Invalid login attempt.')).toBeVisible();
    const manage = await page.goto('/Identity/Account/Manage');
    expect(manage?.url(), 'Manage redirects an anonymous visitor to login').toMatch(/\/Identity\/Account\/Login/);
  });

  test('resend email confirmation sends a second working link', async ({ page }) => {
    const email = uniqueEmail();
    await register(page, email);
    await waitForMails(email, CONFIRM_SUBJECT);

    await page.goto('/Identity/Account/ResendEmailConfirmation');
    await page.locator('input[name="Input.Email"]').fill(email);
    await page.getByRole('button', { name: 'Resend' }).click();
    await expect(page.getByText('Verification email sent. Please check your email.')).toBeVisible();

    const mails = await waitForMails(email, CONFIRM_SUBJECT, 2);
    expect(mails).toHaveLength(2);
    await confirm(page, await linkFrom(mails[0]));

    await login(page, email);
  });

  test('forgot password emails a reset link that sets a new password', async ({ page }) => {
    const email = uniqueEmail();
    const newPassword = 'E2e-Reset-Pass2?';
    await register(page, email);
    const [confirmation] = await waitForMails(email, CONFIRM_SUBJECT);
    await confirm(page, await linkFrom(confirmation));

    await page.goto('/Identity/Account/ForgotPassword');
    await page.locator('input[name="Input.Email"]').fill(email);
    await page.getByRole('button', { name: 'Reset Password' }).click();
    await expect(page).toHaveURL(/\/Identity\/Account\/ForgotPasswordConfirmation/);

    const [reset] = await waitForMails(email, RESET_SUBJECT);
    await page.goto(await linkFrom(reset));
    await page.locator('input[name="Input.Email"]').fill(email);
    await page.locator('input[name="Input.Password"]').fill(newPassword);
    await page.locator('input[name="Input.ConfirmPassword"]').fill(newPassword);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page).toHaveURL(/\/Identity\/Account\/ResetPasswordConfirmation/);

    await submitLogin(page, email, PASSWORD);
    await expect(page.getByText('Invalid login attempt.')).toBeVisible();
    await login(page, email, newPassword);
  });
});
