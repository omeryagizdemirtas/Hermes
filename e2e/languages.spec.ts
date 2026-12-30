import { expect, test, type Page } from '@playwright/test';

const XLIFF = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="m.txt" source-language="en-US" target-language="ar" datatype="plaintext"><body>
    <trans-unit id="1"><source>The file was saved.</source><target>تم حفظ الملف.</target></trans-unit>
    <trans-unit id="2"><source>Open <g id="1">Settings</g> in Hermes 2 now.</source><target>افتح <g id="1">الإعدادات</g> في Hermes 2 الآن.</target></trans-unit>
  </body></file>
</xliff>`;

const target = (page: Page, n: number) =>
  page.getByRole('textbox', { name: `Hedef segment ${n}`, exact: true });

test('an Arabic target is written from right to left', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type="file"][accept*=".xliff"]').setInputFiles({
    name: 'arabic.xliff',
    mimeType: 'application/xml',
    buffer: Buffer.from(XLIFF),
  });
  await expect(target(page, 2)).toContainText('افتح');
  await page.getByLabel('Hedef dil', { exact: true }).selectOption('AR');
  await expect(target(page, 1)).toHaveCSS('direction', 'rtl');
  await expect(page.locator('[data-segment-source-id] [dir]').first()).toHaveCSS('direction', 'ltr');

  // The open editor keeps the direction, and typing goes to the end of the sentence
  await target(page, 1).click();
  await expect(target(page, 1)).toHaveClass(/cm-content/);
  await expect(target(page, 1)).toHaveCSS('direction', 'rtl');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' شكرا');
  await expect(target(page, 1)).toHaveText('تم حفظ الملف. شكرا');
  await page.screenshot({ path: test.info().outputPath('grid.png') });

  await page
    .getByRole('group', { name: 'Çalışma modu' })
    .getByRole('button', { name: 'Son Okuma', exact: true })
    .click();
  await expect(page.locator('.hm-doc').first()).toHaveCSS('direction', 'rtl');
  await page.screenshot({ path: test.info().outputPath('proofreading.png') });
});

test('the language list names every language', async ({ page }) => {
  await page.goto('/');
  const target = page.getByLabel('Hedef dil', { exact: true });
  await expect(target.locator('option')).toHaveCount(24);
  await target.selectOption({ label: 'Korece (KO)' });
  await expect(target).toHaveValue('KO');
  await page.reload();
  await expect(target).toHaveValue('KO');
});
