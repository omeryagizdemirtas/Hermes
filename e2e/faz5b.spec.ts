import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const XLIFF = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="m.txt" source-language="en-US" target-language="tr-TR" datatype="plaintext"><body>
    <trans-unit id="1"><source>Check the power supply before use.</source><target>Kullanmadan önce güç kaynağı kontrol edilmelidir.</target></trans-unit>
    <trans-unit id="2"><source>The power supply is not included.</source><target>Kutuda güç kaynağı bulunmaz.</target></trans-unit>
    <trans-unit id="3"><source>Replace the <g id="1">power supply</g> after 24 months.</source><target></target></trans-unit>
    <trans-unit id="4"><source>Close the window.</source><target>Pencereyi kapatın.</target></trans-unit>
  </body></file>
</xliff>`;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

const target = (page: Page, n: number) =>
  page.getByRole('textbox', { name: `Hedef segment ${n}`, exact: true });

async function open(page: Page) {
  await page.goto('/');
  await page.locator('input[type="file"][accept*=".xliff"]').setInputFiles({
    name: 'ui.xliff',
    mimeType: 'application/xml',
    buffer: Buffer.from(XLIFF),
  });
  await expect(target(page, 4)).toHaveText('Pencereyi kapatın.');
}

/** Dictionary sites never see a request from the tests. */
async function stubDictionaries(context: BrowserContext) {
  await context.route(/tureng\.com|sozluk\.gov\.tr|iate\.europa\.eu|linguee\.com|ornek\.test/, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>stub</title>' })
  );
}

test.describe('web dictionaries', () => {
  test('Ctrl+F3 searches the word at the caret in one or all sources', async ({ page, context }) => {
    await stubDictionaries(context);
    await open(page);
    await target(page, 4).click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Control+F3');

    const dialog = page.getByRole('dialog', { name: 'Web sözlüklerinde ara' });
    await expect(dialog.getByLabel('Aranacak metin')).toHaveValue('Pencereyi');
    await expect(dialog.getByText('Türkçe çifti yok')).toBeVisible();

    await dialog.getByLabel('Aranacak metin').fill('pencere');
    const single = context.waitForEvent('page');
    await page.keyboard.press('Alt+2');
    await expect.poll(async () => (await single).url()).toBe('https://sozluk.gov.tr/?ara=pencere');
    await expect(dialog).toHaveCount(0);

    await page.bringToFront();
    await page.keyboard.press('Control+F3');
    const before = context.pages().length;
    await page.keyboard.press('Enter');
    await expect.poll(() => context.pages().length).toBe(before + 3);
    const urls = context.pages().slice(before).map((p) => p.url()).join(' ');
    for (const host of ['tureng.com', 'sozluk.gov.tr', 'iate.europa.eu']) {
      expect(urls).toContain(host);
    }
  });

  test('NDA mode sends nothing out and says why', async ({ page, context }) => {
    const outside: string[] = [];
    context.on('request', (r) => {
      if (!r.url().startsWith('http://127.0.0.1') && /^https?:/.test(r.url())) outside.push(r.url());
    });
    await stubDictionaries(context);
    await open(page);
    await page.getByRole('button', { name: /NDA/ }).first().click();
    await target(page, 4).click();
    await page.keyboard.press('Control+F3');
    await expect(page.getByRole('alert')).toContainText('NDA modu açık');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(context.pages()).toHaveLength(1);
    expect(outside).toEqual([]);
  });

  test('sources can be added, switched, ordered and removed', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    const list = page.getByRole('list', { name: 'Web sözlüğü kaynakları' });
    await page.getByLabel('Yeni kaynağın adı').fill('Örnek');
    await page.getByLabel('Yeni kaynağın adresi').fill('https://ornek.test/');
    await page.getByLabel('Yeni kaynağın adresi').press('Enter');
    await expect(page.getByRole('alert')).toContainText('{query}');
    await page.getByLabel('Yeni kaynağın adresi').fill('https://ornek.test/?q={query}');
    await page.getByLabel('Yeni kaynağın adresi').press('Enter');
    await expect(list.getByRole('listitem')).toHaveCount(5);
    await list.getByRole('button', { name: 'Örnek: yukarı taşı' }).click();
    await list.getByRole('switch', { name: 'Tureng' }).click();

    await page.reload();
    await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await expect(list.getByRole('listitem').nth(3)).toContainText('Örnek');
    await expect(list.getByRole('switch', { name: 'Tureng' })).toHaveAttribute('aria-checked', 'false');
    await list.getByRole('button', { name: 'Örnek: sil' }).click();
    await expect(list.getByRole('listitem')).toHaveCount(4);
  });
});

test.describe('predictive typing', () => {
  const ghost = (page: Page) => page.getByTestId('ghost-completion');

  /** Puts the first two translations into the TM, then opens segment 3. */
  async function learnAndOpen(page: Page) {
    await open(page);
    for (const n of [1, 2]) {
      await target(page, n).click();
      await page.keyboard.press('Control+Enter');
    }
    await target(page, 3).click();
    await expect(target(page, 3)).toBeFocused();
    await page.waitForTimeout(400); // phrases are looked up when the segment opens
  }

  test('offers a TM phrase, Tab takes it and Esc drops it', async ({ page }) => {
    await learnAndOpen(page);
    await page.keyboard.type('Eski güç ');
    await expect(ghost(page)).toHaveAttribute('data-ghost', 'kaynağı');
    // Shown, but not part of the translation
    await expect(target(page, 3)).toHaveText('Eski güç ');
    await page.keyboard.press('Escape');
    await expect(ghost(page)).toHaveCount(0);
    await expect(target(page, 3)).toHaveText('Eski güç ');

    await page.keyboard.type('ka');
    await expect(ghost(page)).toHaveAttribute('data-ghost', 'ynağı');
    await page.keyboard.press('Tab');
    await expect(target(page, 3)).toHaveText('Eski güç kaynağı');
    await expect(target(page, 3)).toBeFocused();
    await page.keyboard.press('Backspace');
    await expect(ghost(page)).toHaveCount(0);
    // One step back undoes the deletion, the next one only the accepted part
    await page.keyboard.press('Control+z');
    await expect(target(page, 3)).toHaveText('Eski güç kaynağı');
    await page.keyboard.press('Control+z');
    await expect(target(page, 3)).toHaveText('Eski güç ka');
  });

  test('does not get in the way of Ctrl+Enter or of tags', async ({ page }) => {
    await learnAndOpen(page);
    await page.keyboard.type('güç ');
    await expect(ghost(page)).toHaveAttribute('data-ghost', 'kaynağı');
    await page.keyboard.press('Control+Enter');
    await expect(target(page, 4)).toBeFocused();
    await expect(target(page, 3)).toHaveText('güç');

    await target(page, 3).click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+,');
    await expect(page.locator('.cm-content [data-atomic-tag]')).toHaveCount(1);
    await page.keyboard.type('güç ');
    await expect(ghost(page)).toHaveAttribute('data-ghost', 'kaynağı');
    await page.keyboard.press('Tab');
    await expect(page.locator('.cm-content [data-atomic-tag]')).toHaveCount(1);
    await expect(target(page, 3)).toContainText('güç kaynağı');
  });

  test('can be switched off', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await page.getByRole('switch', { name: 'Öngörülü yazım' }).click();
    await page.getByRole('button', { name: 'Ayarları Kaydet' }).click();
    await learnAndOpen(page);
    await page.keyboard.type('Eski güç ka');
    await page.waitForTimeout(200);
    await expect(ghost(page)).toHaveCount(0);
  });
});

test.describe('segment screenshots', () => {
  const panel = (page: Page) => page.getByRole('region', { name: 'Ekran görüntüleri' });
  const thumb = (page: Page) =>
    panel(page).getByRole('button', { name: /Ekran görüntüsünü büyüt/ });

  /** Pastes or drops a file as the browser would. */
  async function give(page: Page, how: 'paste' | 'drop', selector: string, name: string) {
    await page.evaluate(
      ({ how, selector, name, b64 }) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const data = new DataTransfer();
        data.items.add(new File([bytes], name, { type: 'image/png' }));
        const init = { bubbles: true, cancelable: true };
        document.querySelector(selector)!.dispatchEvent(
          how === 'paste'
            ? new ClipboardEvent('paste', { ...init, clipboardData: data })
            : new DragEvent('drop', { ...init, dataTransfer: data })
        );
      },
      { how, selector, name, b64: PNG.toString('base64') }
    );
  }

  test('add, enlarge, share, reload, remove and undo', async ({ page }) => {
    await open(page);
    await target(page, 1).click();
    await page.getByLabel('Ekran görüntüsü seç').setInputFiles({
      name: 'ayarlar.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await expect(thumb(page).locator('img')).toBeVisible();

    await thumb(page).click();
    const box = page.getByRole('dialog', { name: 'ayarlar.png' });
    await box.getByLabel('Gösterildiği segmentler').fill('1, 9');
    await box.getByRole('button', { name: 'Uygula' }).click();
    await expect(box.getByRole('alert')).toContainText('1 ile 4');
    await box.getByLabel('Gösterildiği segmentler').fill('1 2-3');
    await box.getByRole('button', { name: 'Uygula' }).click();
    await expect(box.getByLabel('Gösterildiği segmentler')).toHaveValue('1-3');
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(page.getByRole('img', { name: 'Ekran görüntüsü var' })).toHaveCount(3);

    // The project holds a name, not the picture
    await page.waitForTimeout(700);
    const saved = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    expect(saved).toContain('ayarlar.png');
    expect(saved).not.toContain(PNG.toString('base64').slice(0, 40));

    await page.reload();
    await target(page, 3).click();
    await expect(thumb(page).locator('img')).toBeVisible();
    await expect(panel(page)).toContainText('3 segmentte ortak');
    await panel(page).getByRole('button', { name: /Görseli kaldır/ }).click();
    await expect(thumb(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Geri Al' }).click();
    await expect(thumb(page).locator('img')).toBeVisible();
  });

  test('paste goes to the open segment, drop to the one under the pointer', async ({ page }) => {
    await open(page);
    await target(page, 4).click();
    await give(page, 'paste', '.cm-content', 'pano.png');
    await expect(thumb(page).locator('img')).toHaveAttribute('alt', 'pano.png');
    // The text editor must not take the paste as well
    await expect(target(page, 4)).toHaveText('Pencereyi kapatın.');

    await give(page, 'drop', '[data-segment-row]:first-child, [data-segment-row]', 'surukle.png');
    await expect(thumb(page).locator('img')).toHaveAttribute('alt', 'surukle.png');
    await expect(page.getByRole('img', { name: 'Ekran görüntüsü var' })).toHaveCount(2);
  });

  test('deletes the stored picture once nothing shows it', async ({ page }) => {
    await page.clock.install();
    await open(page);
    await target(page, 4).click();
    await give(page, 'paste', '.cm-content', 'pano.png');
    await expect(thumb(page).locator('img')).toBeVisible();
    const stored = () =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open('hermes_images', 1);
            open.onsuccess = () => {
              const request = open.result.transaction('images').objectStore('images').count();
              request.onsuccess = () => {
                open.result.close();
                resolve(request.result);
              };
            };
          })
      );
    expect(await stored()).toBe(1);
    await page.clock.runFor(16_000);
    expect(await stored()).toBe(1);
    await panel(page).getByRole('button', { name: /Görseli kaldır/ }).click();
    await page.clock.runFor(16_000);
    await expect.poll(stored).toBe(0);
  });
});

test.describe('live preview window', () => {
  const toggle = (page: Page) => page.getByRole('button', { name: 'Canlı önizleme penceresi' });

  test('follows edits, the active segment and the theme, then closes cleanly', async ({ page }) => {
    await open(page);
    const opening = page.waitForEvent('popup');
    await toggle(page).click();
    const preview = await opening;
    await expect(preview.getByText('Pencereyi kapatın.')).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    // Read-only: nothing to type into, nothing to press
    await expect(preview.locator('input, textarea, button, [contenteditable="true"]')).toHaveCount(0);

    await target(page, 4).click();
    await expect(preview.locator('[aria-current="true"]')).toHaveText('Pencereyi kapatın.');
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Lütfen.');
    await expect(preview.locator('[aria-current="true"]')).toHaveText('Pencereyi kapatın. Lütfen.');

    await page.evaluate(() => localStorage.setItem('hermes_theme', 'light'));
    await expect(preview.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Ayarlar', exact: true }).click();
    await page.getByRole('radio', { name: /Koyu/ }).click();
    await expect(preview.locator('html')).toHaveAttribute('data-theme', 'dark');

    // A preview that is reloaded catches up
    await preview.reload();
    await expect(preview.getByText('Pencereyi kapatın. Lütfen.')).toBeVisible();

    await page.locator('nav').getByRole('button', { name: /Editör/ }).first().click();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    const closed = preview.waitForEvent('close');
    await toggle(page).click();
    await closed;
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  });

  test('does not outlive the editor', async ({ page }) => {
    await open(page);
    const opening = page.waitForEvent('popup');
    await toggle(page).click();
    const preview = await opening;
    await expect(preview.getByText('Pencereyi kapatın.')).toBeVisible();
    const closed = preview.waitForEvent('close');
    await page.goto('about:blank');
    await closed;
  });

  test('opened on its own it explains itself', async ({ page }) => {
    await page.goto('/?view=preview');
    await expect(page.getByText('Editöre bağlanılamadı')).toBeVisible();
  });
});

test('a long document fits the toolbar at 1280 and Ctrl+G replaces the number', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const units = Array.from(
    { length: 1200 },
    (_, i) =>
      `<trans-unit id="${i}"><source>Step ${i + 1}.</source><target>${i % 9 ? `Adım ${i + 1}.` : ''}</target></trans-unit>`
  ).join('');
  await page.locator('input[type="file"][accept*=".xliff"]').setInputFiles({
    name: 'long.xliff',
    mimeType: 'application/xml',
    buffer: Buffer.from(XLIFF.replace(/<body>[\s\S]*<\/body>/, `<body>${units}</body>`)),
  });
  await expect(target(page, 2)).toHaveText('Adım 2.');
  for (const name of ['Çeviri', 'Revizyon', 'Son Okuma']) {
    await page
      .getByRole('group', { name: 'Çalışma modu' })
      .getByRole('button', { name, exact: true })
      .click();
    const overlaps = await page.getByTestId('editor-toolbar').evaluate((bar) => {
      const boxes = [...bar.querySelectorAll('button, select')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .sort((a, b) => a.left - b.left);
      return boxes.some((r, i) => i > 0 && r.left < boxes[i - 1].right - 0.5);
    });
    expect(overlaps, name).toBe(false);
  }
  await page.getByRole('button', { name: 'Çeviri', exact: true }).click();
  await target(page, 2).click();
  await page.keyboard.press('Control+g');
  await expect(page.getByLabel(/Segment numarası/)).toBeFocused();
  await page.keyboard.type('900');
  await page.keyboard.press('Enter');
  await expect(target(page, 900)).toBeFocused();
});

test('a failure while loading shows an error screen, not a blank window', async ({ page }) => {
  await page.route(/\/src\/App\.tsx/, (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Beklenmeyen bir hata oluştu');
  await page.unroute(/\/src\/App\.tsx/);
  await page.getByRole('button', { name: 'Yeniden Yükle' }).click();
  await expect(page.getByRole('button', { name: 'Ayarlar', exact: true })).toBeVisible();
});
