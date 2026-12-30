import { expect, test, type Page } from '@playwright/test';

const SOURCES = ['The merger price is confidential.', 'The merger price is confidential today.'];

async function importXliff(page: Page, name: string) {
  const body = SOURCES.map(
    (s, i) => `<trans-unit id="${i + 1}"><source>${s}</source><target></target></trans-unit>`
  ).join('');
  await page.locator('input[type="file"][accept*=".xliff"]').setInputFiles({
    name: `${name}.xliff`,
    mimeType: 'application/xml',
    buffer: Buffer.from(
      `<?xml version="1.0"?><xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2"><file original="a" source-language="en-US" target-language="tr-TR" datatype="plaintext"><body>${body}</body></file></xliff>`
    ),
  });
  await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();
}

const section = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('button', { name: new RegExp(`^${name}`) }).first();

async function openSegment(page: Page, n: number) {
  await page.locator(`[data-segment-target-id="seg-${n}"]`).first().click();
  await expect(page.locator(`.cm-content[data-segment-target-id="seg-${n}"]`)).toBeFocused();
}

test('a sentence of one client never shows up in the project of another', async ({ page }) => {
  await page.goto('/');
  await section(page, 'Çeviri Belleği').click();
  await page.getByRole('button', { name: 'Yeni bellek' }).click();
  await page.getByLabel('Bellek adı').fill('Acme Hukuk');
  await page.getByRole('button', { name: 'Oluştur', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Acme Hukuk' })).toBeVisible();

  await section(page, 'Editör').click();
  await importXliff(page, 'acme');
  await openSegment(page, 1);
  const contextTab = page.getByRole('tab', { name: /Bağlam/ });
  if (await contextTab.count()) await contextTab.click();
  const main = page.getByLabel('Projenin ana belleği');
  await main.selectOption({ label: 'Acme Hukuk' });
  await openSegment(page, 1);
  await page.keyboard.type('Birleşme bedeli gizlidir.');
  await page.keyboard.press('Control+Enter');
  await openSegment(page, 2);
  const apply = page.getByRole('button', { name: 'Uygula', exact: true });
  await expect(apply).toHaveCount(1);
  await expect(page.getByText(/Acme Hukuk · /).first()).toBeVisible();

  // The same project linked to the general memory only: gone from suggestions and search
  await main.selectOption({ label: 'Genel' });
  await expect(apply).toHaveCount(0);
  await page.getByPlaceholder(/Bellekte ara/).fill('merger');
  await expect(page.getByText('bu ifadeyi içeren kayıt bulunamadı')).toBeVisible();

  // As a reference it can be read, but its entries cannot be deleted from here
  await page.getByRole('button', { name: 'Referans ekle' }).click();
  await page.getByRole('checkbox', { name: /Acme Hukuk/ }).check();
  await expect(page.getByText('Birleşme bedeli gizlidir.').last()).toBeVisible();
  await expect(page.getByRole('button', { name: 'TM kaydını sil' })).toHaveCount(0);
});

test('entries move to a new memory by project, and a used memory cannot be deleted', async ({ page }) => {
  await page.goto('/');
  await importXliff(page, 'acme');
  await openSegment(page, 1);
  await page.keyboard.type('Birleşme bedeli gizlidir.');
  await page.keyboard.press('Control+Enter');

  await section(page, 'Çeviri Belleği').click();
  await page.getByRole('button', { name: 'Kayıt taşı' }).click();
  await page.getByRole('dialog').getByRole('checkbox').first().check();
  await page.getByLabel('Bellek adı').fill('Acme');
  await page.getByRole('button', { name: '1 kaydı taşı' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const list = page.getByRole('navigation', { name: 'Bellekler' });
  await expect(list.getByRole('button', { name: /^Genel\s*0$/ })).toBeVisible();
  await list.getByRole('button', { name: /^Acme\s*1$/ }).click();
  await expect(page.getByRole('cell', { name: 'Birleşme bedeli gizlidir.' })).toBeVisible();
  await page.getByRole('button', { name: 'Belleği sil' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Belleği sil' }).click();
  await expect(list.getByRole('button')).toHaveCount(2); // Genel + Yeni bellek
});
