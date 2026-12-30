import { expect, test } from '@playwright/test';

test('DeepL can be chosen for pre-translation and NDA projects stay blocked', async ({ page }) => {
  await page.goto('/');
  const openAiSettings = async () => {
    await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await page.getByRole('tab', { name: /AI & API/ }).click();
  };
  await openAiSettings();
  const engine = page.getByRole('radiogroup', { name: 'Ön çeviri motoru' });
  await expect(engine.getByRole('radio', { name: /Seçili AI/ })).toBeChecked();
  await expect(page.getByLabel('DeepL API anahtarı')).toHaveCount(0);
  await engine.getByRole('radio', { name: /^DeepL/ }).click();
  await expect(page.getByLabel('DeepL API anahtarı')).toBeVisible();
  await page.getByRole('button', { name: 'Ayarları Kaydet' }).click();

  await page.reload();
  await openAiSettings();
  await expect(engine.getByRole('radio', { name: /^DeepL/ })).toBeChecked();

  await page.getByRole('button', { name: /^Editör$/ }).click();
  await expect(page.getByText(/Öneri almak için/)).toBeVisible();
  await page.getByRole('button', { name: /NDA Modu/ }).click();
  await expect(page.getByText(/NDA modu aktif/)).toBeVisible();
});
