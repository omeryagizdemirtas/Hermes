import { expect, test, type Page } from '@playwright/test';

const xliff = (name: string, target: string) => ({
  name,
  mimeType: 'application/xml',
  buffer: Buffer.from(
    `<?xml version="1.0"?><xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2"><file original="a" source-language="en-US" target-language="${target}" datatype="plaintext"><body><trans-unit id="1"><source>Text of ${name}.</source><target></target></trans-unit></body></file></xliff>`
  ),
});
const json = { name: 'z.json', mimeType: 'application/json', buffer: Buffer.from('{"k":"Plain"}') };
const input = (page: Page) => page.locator('input[type="file"][accept*=".xliff"]');
const targetLang = (page: Page) => page.getByLabel('Hedef dil', { exact: true });
const sources = (page: Page) => page.locator('[data-segment-source-id]');

test('a file brings its own languages', async ({ page }) => {
  await page.goto('/');
  await expect(targetLang(page)).toHaveValue('TR');
  await input(page).setInputFiles(xliff('a.xliff', 'de-DE'));
  await expect(page.getByText('(1 segment, İngilizce → Almanca)')).toBeVisible();
  await expect(targetLang(page)).toHaveValue('DE');
});

test('files in different languages are only put together after a question', async ({ page }) => {
  await page.goto('/');
  const files = [xliff('a.xliff', 'de-DE'), xliff('b.xliff', 'fr-FR')];
  const choose = async (name: RegExp) => {
    await input(page).setInputFiles(files);
    await page.getByRole('dialog').getByRole('button', { name }).click();
  };
  await choose(/tek proje/i);
  const question = page.getByRole('dialog').or(page.getByRole('alertdialog'));
  await expect(question).toContainText('Proje İngilizce → Almanca dilinde.');
  await expect(question).toContainText('b.xliff: İngilizce → Fransızca');
  await expect(question).not.toContainText('a.xliff');
  await page.screenshot({ path: test.info().outputPath('question.png') });
  await question.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(question).toHaveCount(0);
  await expect(sources(page)).toHaveCount(0);

  await choose(/tek proje/i);
  await question.getByRole('button', { name: 'Yine de devam et' }).click();
  await expect(sources(page)).toHaveCount(2);
  await expect(targetLang(page)).toHaveValue('DE');
});

test('separate projects each get the languages of their own file', async ({ page }) => {
  await page.goto('/');
  await input(page).setInputFiles([xliff('a.xliff', 'de-DE'), xliff('b.xliff', 'fr-FR'), json]);
  await page.getByRole('dialog').getByRole('button', { name: /ayrı/i }).click();
  // The file without languages keeps the pair that was open
  await expect(sources(page)).toHaveText(/Plain/);
  await expect(targetLang(page)).toHaveValue('TR');
  await page.getByText('b.xliff').first().click();
  await expect(targetLang(page)).toHaveValue('FR');
  await page.getByText('a.xliff').first().click();
  await expect(targetLang(page)).toHaveValue('DE');
});
