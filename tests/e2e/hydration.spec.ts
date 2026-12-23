import { expect, test } from '@playwright/test';

test('login hidrata quando a ColorZilla marca o body', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.addInitScript(() => {
    function markBody() {
      if (!document.body) return false;
      document.body.setAttribute('cz-shortcut-listen', 'true');
      return true;
    }

    if (markBody()) return;
    const observer = new MutationObserver(() => {
      if (markBody()) observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
  });

  const response = await page.goto('/login');
  expect(response?.status()).toBe(200);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('body')).toHaveAttribute('cz-shortcut-listen', 'true');
  await page.getByRole('button', { name: 'Mostrar senha', exact: true }).click();
  await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('type', 'text');
  expect(errors).toEqual([]);
});
