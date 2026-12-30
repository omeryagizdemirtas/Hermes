import { expect, test } from '@playwright/test';

test('the backup tab says that the browser cannot back up', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
  await page.getByRole('tab', { name: 'Yedekleme' }).click();
  await expect(page.getByText('yalnızca Hermes masaüstü uygulamasında')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ayarları Kaydet' })).toHaveCount(0);
});
