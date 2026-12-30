import { expect, test, type Page } from '@playwright/test';

async function importXliff(page: Page, name: string, target = '') {
  await page.locator('input[type="file"][accept*=".xliff"]').setInputFiles({
    name: `${name}.xliff`,
    mimeType: 'application/xml',
    buffer: Buffer.from(
      `<?xml version="1.0"?><xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2"><file original="a" source-language="en-US" target-language="tr-TR" datatype="plaintext"><body><trans-unit id="1"><source>The party signs the contract.</source><target>${target}</target></trans-unit></body></file></xliff>`
    ),
  });
  await expect(page.getByRole('tab', { name: new RegExp(name) }).or(page.getByText(`${name}.xliff`).first()).first()).toBeVisible();
  await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();
}

const section = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('button', { name: new RegExp(`^${name}`) }).first();
const matched = (page: Page) => page.getByRole('region', { name: 'Eşleşen sözlükçe terimleri' });

async function addTerm(page: Page, source: string, target: string) {
  await page.getByLabel('Kaynak terim', { exact: false }).first().fill(source);
  await page.getByLabel('Hedef terim').fill(target);
  await page.getByRole('button', { name: 'Terim Ekle', exact: true }).click();
  await expect(page.getByRole('cell', { name: target, exact: true })).toBeVisible();
}

async function createTermbase(page: Page, name: string) {
  await page.getByRole('button', { name: 'Yeni ortak terimce' }).click();
  await page.getByLabel('Terimce adı').fill(name);
  await page.getByRole('button', { name: 'Oluştur', exact: true }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

test('a correction reaches every linked project, and an unlinked one sees nothing', async ({ page }) => {
  await page.goto('/');
  await importXliff(page, 'acme-bir');
  await section(page, 'Sözlükçe').click();
  await createTermbase(page, 'Acme terimleri');
  await addTerm(page, 'contract', 'Mukavele');
  await section(page, 'Editör').click();
  await expect(matched(page)).toContainText('Mukavele');
  await expect(matched(page)).toContainText('Acme terimleri');

  // A file opened next to it starts without the other client's terms
  await importXliff(page, 'baska-musteri');
  await expect(matched(page)).toHaveCount(0);

  await section(page, 'Sözlükçe').click();
  await page.getByRole('navigation', { name: 'Terimceler' }).getByRole('button', { name: /^Acme terimleri/ }).click();
  await page.getByRole('button', { name: 'Bu projeye bağla' }).click();
  await page.getByRole('button', { name: 'Terimi düzenle' }).click();
  await page.getByLabel('Hedef terim').fill('Sözleşme');
  await page.getByRole('button', { name: 'Değişikliği kaydet' }).click();
  await section(page, 'Editör').click();
  await expect(matched(page)).toContainText('Sözleşme');

  await page.getByText('acme-bir').first().click();
  await expect(matched(page)).toContainText('Sözleşme');
  await expect(matched(page)).not.toContainText('Mukavele');
  await page.reload();
  await expect(matched(page)).toContainText('Sözleşme');
});

test('project terms move to a termbase, and the quick add can choose it', async ({ page }) => {
  await page.goto('/');
  await importXliff(page, 'acme');
  await section(page, 'Sözlükçe').click();
  await addTerm(page, 'party', 'Taraf');
  await createTermbase(page, 'Acme terimleri');
  const lists = page.getByRole('navigation', { name: 'Terimceler' });
  await lists.getByRole('button', { name: /^Bu proje/ }).click();
  await page.getByLabel('Tüm terimleri seç').check();
  await page.getByLabel('Seçili terimleri taşı').selectOption({ label: 'Acme terimleri' });
  await expect(lists.getByRole('button', { name: /^Bu proje\s*0$/ })).toBeVisible();
  await expect(lists.getByRole('button', { name: /^Acme terimleri\s*1$/ })).toBeVisible();

  await section(page, 'Editör').click();
  await page.locator('[data-segment-target-id="seg-1"]').first().click();
  await expect(page.locator('.cm-content[data-segment-target-id="seg-1"]')).toBeFocused();
  await page.keyboard.press('Control+e');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/Kaynak Terim/).fill('contract');
  await dialog.getByLabel(/Hedef Karşılık/).fill('Sözleşme');
  await dialog.getByLabel('Nereye eklensin?').selectOption({ label: 'Acme terimleri' });
  await dialog.getByRole('button', { name: 'Sözlükçeye Ekle' }).click();
  await expect(matched(page)).toContainText('Sözleşme');
  await section(page, 'Sözlükçe').click();
  await expect(lists.getByRole('button', { name: /^Acme terimleri\s*2$/ })).toBeVisible();

  await lists.getByRole('button', { name: /^Acme terimleri/ }).click();
  await page.getByRole('button', { name: 'Terimceyi sil' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('acme');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Terimceyi sil' }).click();
  await expect(lists.getByRole('button', { name: /^Acme/ })).toHaveCount(0);
});
