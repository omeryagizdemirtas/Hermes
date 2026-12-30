import { expect, test, type Page } from '@playwright/test';

const XLIFF = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="m.txt" source-language="en-US" target-language="tr-TR" datatype="plaintext"><body>
    <trans-unit id="1"><source>The file was saved.</source><target>Dosya kaydedildi.</target></trans-unit>
    <trans-unit id="2"><source>Open <g id="1">Settings</g> now.</source><target>Şimdi <g id="1">Ayarlar</g> sayfasını açın.</target></trans-unit>
    <trans-unit id="3"><source>Close the window.</source><target>Pencereyi kapatın.</target></trans-unit>
  </body></file>
</xliff>`;

const mode = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Çalışma modu' }).getByRole('button', { name, exact: true });
const target = (page: Page, n: number) =>
  page.getByRole('textbox', { name: `Hedef segment ${n}`, exact: true });

async function open(page: Page) {
  await page.goto('/');
  await page.locator('input[type="file"][accept*=".xliff"]').setInputFiles({
    name: 'modes.xliff',
    mimeType: 'application/xml',
    buffer: Buffer.from(XLIFF),
  });
  await expect(target(page, 3)).toHaveText('Pencereyi kapatın.');
}

/** Replaces the whole text of the open editor. */
async function retype(page: Page, n: number, text: string) {
  await target(page, n).click();
  await expect(target(page, n)).toHaveClass(/cm-content/);
  await page.keyboard.press('Control+a');
  await page.keyboard.type(text);
}

test('the mode selector adds no strip and switches between the three modes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page);
  await expect(mode(page, 'Çeviri')).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Çeviri', 'Revizyon', 'Son Okuma']) {
    await mode(page, name).click();
    await expect(mode(page, name)).toHaveAttribute('aria-pressed', 'true');
    const toolbar = page.getByTestId('editor-toolbar');
    const box = await toolbar.boundingBox();
    expect(box?.height).toBe(36);
    // Nothing is pushed out of the row
    expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const grid = await page.getByTestId('segment-grid-viewport').boundingBox();
    expect(grid?.height ?? 0).toBeGreaterThanOrEqual(720 * 0.7);
  }
  await expect(page.locator('[data-segment-source-id]')).toHaveCount(0);
  await mode(page, 'Çeviri').click();
  await expect(page.locator('[data-segment-source-id]').first()).toBeVisible();
});

test('Son Okuma: an edit reaches the grid, the TM and the revision marks', async ({ page }) => {
  await open(page);
  await mode(page, 'Son Okuma').click();
  const sentence = page.getByRole('button', { name: /Şimdi Ayarlar sayfasını açın\./ });
  await sentence.click();
  const editor = target(page, 2);
  await expect(editor).toBeFocused();
  // The tags are hidden while reading but protected in the editor
  await expect(page.getByTestId('proofreading-active').locator('[data-atomic-tag]')).toHaveCount(2);

  await expect(page.getByTestId('source-peek')).toHaveCount(0);
  await page.keyboard.press('Alt+k');
  await expect(page.getByTestId('source-peek')).toContainText('Settings');

  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Teşekkürler.');
  await page.keyboard.press('Control+Enter');
  await expect(target(page, 3)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /açın\. Teşekkürler\./ })).toBeVisible();

  await mode(page, 'Çeviri').click();
  await expect(target(page, 2)).toHaveText(/açın\. Teşekkürler\.$/);
  await expect(
    page.getByRole('button', { name: 'Segment #2 onaylandı — taslağa almak için tıklayın' })
  ).toBeVisible();
  const tm = await page.evaluate(() => localStorage.getItem('hermes_tm_fallback_v1') ?? '');
  expect(tm).toContain('<g id=\\"1\\">Ayarlar</g> sayfasını açın. Teşekkürler.');
  expect(JSON.parse(tm)).toHaveLength(1);

  await mode(page, 'Revizyon').click();
  await expect(target(page, 2).locator('ins')).toContainText('Teşekkürler.');
});

test('Son Okuma: leaving a sentence without a shortcut also saves it', async ({ page }) => {
  await open(page);
  await mode(page, 'Son Okuma').click();
  await page.getByRole('button', { name: /Dosya kaydedildi/ }).click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Tamam.');
  await page.keyboard.press('F1');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('hermes_tm_fallback_v1') ?? ''))
    .toContain('Dosya kaydedildi. Tamam.');
});

test('Revizyon: marks changes, accepts one, rejects one and records the review', async ({ page }) => {
  await open(page);
  await mode(page, 'Revizyon').click();
  await retype(page, 1, 'Belge kaydedildi.');
  await expect(page.getByTestId('tracked-change-preview').locator('del')).toContainText('Dosya');
  // Reviews and moves to the very next segment
  await page.keyboard.press('Control+Alt+Enter');
  await expect(target(page, 2)).toBeFocused();
  await expect(target(page, 1).locator('del')).toContainText('Dosya');
  await expect(target(page, 1).locator('ins')).toContainText('Belge');
  await expect(
    page.getByRole('button', { name: 'Segment #1 durum: revizyon onaylı' })
  ).toBeVisible();
  await expect(page.getByTestId('statusbar-reviewed')).toHaveText('1/3 revize');

  await retype(page, 3, 'Camı kapatın.');
  await target(page, 2).click();
  await page.getByRole('button', { name: 'Segment 3 değişikliğini reddet' }).click();
  await expect(target(page, 3)).toHaveText('Pencereyi kapatın.');
  await page.getByRole('button', { name: 'Segment 1 değişikliğini kabul et' }).click();
  await expect(target(page, 1)).toHaveText('Belge kaydedildi.');
  await expect(target(page, 1).locator('ins, del')).toHaveCount(0);
});

test('Revizyon: Ctrl+Alt+Enter stops at segments that are already approved', async ({ page }) => {
  await open(page);
  await target(page, 1).click();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+Alt+Enter');
  await mode(page, 'Revizyon').click();
  await target(page, 1).click();
  await page.keyboard.press('Control+Alt+Enter');
  await expect(target(page, 2)).toBeFocused();
  await page.keyboard.press('Control+Alt+Enter');
  await expect(target(page, 3)).toBeFocused();
});

test('Revizyon: all changes can be rejected together, after a question', async ({ page }) => {
  await open(page);
  await mode(page, 'Revizyon').click();
  await retype(page, 1, 'Bir.');
  await retype(page, 3, 'Üç.');
  await page.getByRole('button', { name: '2 değişiklik' }).click();
  await page.getByRole('menuitem', { name: 'Tümünü reddet' }).click();
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await expect(dialog).toContainText('2 segmentte');
  await dialog.getByRole('button', { name: 'Tümünü reddet' }).click();
  await expect(target(page, 1)).toHaveText('Dosya kaydedildi.');
  await expect(page.locator('ins, del')).toHaveCount(0);
});
