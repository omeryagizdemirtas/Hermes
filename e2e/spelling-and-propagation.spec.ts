import { expect, test, type Page } from '@playwright/test';

async function importXliff(page: Page, units: Array<[string, string]>) {
  const body = units
    .map(
      ([source, target], i) =>
        `<trans-unit id="${i + 1}"><source>${source}</source><target>${target}</target></trans-unit>`
    )
    .join('\n');
  await page.locator('input[type="file"][accept*=".xliff"]').setInputFiles({
    name: 'paket-2b.xliff',
    mimeType: 'application/xml',
    buffer: Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="a.html" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>${body}</body>
  </file>
</xliff>`,
      'utf-8'
    ),
  });
  await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();
}
const target = (page: Page, n: number) =>
  page.locator(`[data-segment-target-id="seg-${n}"]`).first();
const editor = (page: Page, n: number) =>
  page.locator(`.cm-content[data-segment-target-id="seg-${n}"]`);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('header')).toBeVisible();
});

test('checks spelling offline, loading the dictionary only when QA runs', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  const dictionaryRequests = () => requests.filter((url) => url.endsWith('.bin'));

  await importXliff(page, [
    ['Save the &lt;b&gt;changes&lt;/b&gt; to SKU-92A.', 'Degişiklikleri SKU-92A için kaydedin: https://ornekk.com/syfa'],
    ['Everyone is waiting.', 'Herkez bekliyor.'],
    ['Open the flurbox.', 'Zırtlağı açın.'],
  ]);
  expect(dictionaryRequests()).toEqual([]);

  await page.getByRole('button', { name: /^Denetle$/i }).click();
  const panel = page.locator('aside').last();
  await expect(panel).toContainText('Yazım hatası: "Degişiklikleri"');
  await expect(panel).toContainText('Yazım hatası: "Herkez"');
  await expect(panel).toContainText('Yazım hatası: "Zırtlağı"');
  await expect(panel.getByText(/Yazım hatası:/)).toHaveCount(3);
  expect(dictionaryRequests()).toHaveLength(1);
  const { origin } = new URL(page.url());
  expect(requests.filter((url) => /^https?:/.test(url) && !url.startsWith(origin))).toEqual([]);

  // Correct a word
  await panel
    .getByRole('button', { name: '"Herkez" yerine "Herkes" yaz' })
    .click();
  await expect(target(page, 2)).toContainText('Herkes bekliyor.');

  // Accept a word in this project
  const card = panel.locator('div.cursor-pointer', { hasText: '"Zırtlağı"' });
  await card.getByRole('button', { name: 'Projeye ekle' }).click();
  await expect(card).toHaveCount(0);

  // Switch the check off and on
  const toggle = panel.getByRole('switch', { name: 'Yazım Denetimi' });
  await toggle.click();
  await expect(panel.getByText(/Yazım hatası:/)).toHaveCount(0);
  await toggle.click();
  await expect(panel).toContainText('Yazım hatası: "Degişiklikleri"');
  await expect(panel).toContainText('Uygulandı'); // The corrected word

  // The project word is listed in Settings
  await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Proje sözlüğü' })).toContainText(
    'Zırtlağı'
  );
});

test('asks where to apply a changed translation of a repeated segment', async ({
  page,
}) => {
  await importXliff(page, [
    ['Save', ''],
    ['Open', ''],
    ['Save', ''],
    ['Save', ''],
    ['Save', ''],
  ]);

  // The first translation fills the repeats and marks them
  await target(page, 1).click();
  await expect(editor(page, 1)).toBeFocused();
  await page.keyboard.type('Kaydet');
  await page.keyboard.press('Control+Enter');
  await expect(editor(page, 2)).toBeFocused();
  await expect(target(page, 3)).toContainText('Kaydet');
  await expect(page.getByText('Tekrardan yayıldı')).toHaveCount(3);

  // Lock segment 5, then change segment 3
  await page.locator('#seg-5').click();
  await page.locator('#seg-5').getByRole('button', { name: /kilitle/i }).click();
  await target(page, 3).click();
  await expect(editor(page, 3)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Sakla');
  await page.keyboard.press('Control+Enter');

  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Tüm tekrarlara uygula (2 segment)');
  await expect(dialog).toContainText('1 kilitli tekrar değiştirilmez');
  await expect(
    dialog.getByRole('button', { name: /Yalnızca bu segmente uygula/ })
  ).toBeFocused();

  // Esc confirms nothing and returns to the text
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(editor(page, 3)).toBeFocused();
  await expect(target(page, 1)).toContainText('Kaydet');

  // Keyboard only: all repeats, except the locked one
  await page.keyboard.press('Control+Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(
    dialog.getByRole('button', { name: /Tüm tekrarlara uygula/ })
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(target(page, 1)).toContainText('Sakla');
  await expect(target(page, 4)).toContainText('Sakla');
  await expect(target(page, 5)).toContainText('Kaydet');
  await expect(editor(page, 4)).toBeFocused();

  // This segment only
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Kayda al');
  await page.keyboard.press('Control+Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('1');
  await expect(dialog).toBeHidden();
  await expect(target(page, 4)).toContainText('Kayda al');
  await expect(target(page, 3)).toContainText('Sakla');
});
