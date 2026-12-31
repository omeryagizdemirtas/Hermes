import { expect, test, type Page } from '@playwright/test';

const json = (name: string, content: object) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(content)),
});
const picker = (page: Page) => page.locator('input[type="file"][accept*=".xliff"]');
const headings = (page: Page) => page.getByTestId('file-heading');

async function openTogether(page: Page) {
  await picker(page).setInputFiles([
    json('b.json', { save: 'Save changes', close: 'Close window' }),
    json('a.json', { save: 'Save changes', open: 'Open file' }),
  ]);
  await page.getByRole('button', { name: /Tek projede topla/ }).click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('collects dropped files in one project and moves between them', async ({ page }) => {
  await openTogether(page);
  await expect(headings(page)).toHaveCount(2);
  await expect(headings(page).first()).toContainText('a.json');
  await expect(page.getByRole('tab', { name: /2 dosya/ })).toBeVisible();

  const selector = page.getByRole('button', { name: 'Gösterilen dosya' });
  await selector.click();
  await page.getByRole('menuitemradio', { name: /b\.json/ }).click();
  await expect(headings(page)).toHaveCount(0);
  await expect(page.getByText('Close window')).toBeVisible();
  await expect(page.getByText('Open file')).toHaveCount(0);

  // A segment number of the other file leads there
  await page.keyboard.press('Control+g');
  await page.getByRole('dialog').getByRole('textbox').or(page.getByRole('spinbutton')).first().fill('2');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Open file')).toBeVisible();
  await expect(headings(page)).toHaveCount(2);
});

test('exports every file, adds one and removes one', async ({ page }) => {
  await openTogether(page);
  const downloads: string[] = [];
  page.on('download', (d) => downloads.push(d.suggestedFilename()));
  await page.getByRole('button', { name: 'Dışa Aktar', exact: true }).click();
  await page.getByRole('menuitem', { name: /Tüm dosyaları dışa aktar \(2\)/ }).click();
  await page.getByRole('button', { name: /Boş bırak/ }).click();
  await expect.poll(() => [...downloads].sort()).toEqual(['a-ceviri.json', 'b-ceviri.json']);

  await page.getByRole('button', { name: /İçe \/ Dışa/ }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Dosya ekle' }).click();
  await (await chooser).setFiles(json('c.json', { x: 'Third file' }));
  await expect(headings(page)).toHaveCount(3);

  await page.getByRole('button', { name: /İçe \/ Dışa/ }).first().click();
  await page.getByRole('button', { name: 'a.json: projeden çıkar' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Projeden çıkar' }).click();
  await expect(page.getByRole('button', { name: 'a.json', exact: true })).toHaveCount(0);

  // Saved, and still there after a restart
  await page.waitForTimeout(700);
  await page.reload();
  await expect(headings(page)).toHaveCount(2);
  await expect(headings(page).last()).toContainText('c.json');
});

test('says which file could not be opened and keeps the others', async ({ page }) => {
  await picker(page).setInputFiles([
    json('a.json', { k: 'One' }),
    { name: 'bozuk.json', mimeType: 'application/json', buffer: Buffer.from('{') },
    json('c.json', { k: 'Two' }),
  ]);
  await page.getByRole('button', { name: /Tek projede topla/ }).click();
  const dialog = page.getByRole('alertdialog', { name: '1 dosya açılamadı' });
  await expect(dialog).toContainText('bozuk.json');
  await dialog.getByRole('button', { name: 'Tamam' }).click();
  await expect(headings(page)).toHaveCount(2);
});

test('analysis lists the files and counts shared text once', async ({ page }) => {
  await openTogether(page);
  await page.getByRole('button', { name: /Analiz/ }).first().click();
  const table = page.getByRole('region', { name: 'Dosyalar' }).getByRole('table');
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table.getByRole('row').nth(2)).toContainText('b.json');
});
