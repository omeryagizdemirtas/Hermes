import { expect, test, type Page } from '@playwright/test';

const SOURCE = `Maintenance agreement
The supplier inspects the pump twice a year. The report is sent within 5 days.
The customer keeps the room clean.`;
const TARGET = `Bakım sözleşmesi
Tedarikçi pompayı yılda iki kez denetler. Rapor 5 gün içinde gönderilir.
Müşteri odayı temiz tutar.`;

const file = (name: string, text: string) => ({
  name,
  mimeType: 'text/plain',
  buffer: Buffer.from(text, 'utf-8'),
});

async function openLiveDocs(page: Page) {
  await page.getByRole('button', { name: 'LiveDocs', exact: true }).click();
}

test('aligns two documents, corrects them and shows matches in the editor', async ({ page }) => {
  await page.goto('/');
  await openLiveDocs(page);
  await page.getByRole('button', { name: 'Belge ekle' }).click();
  await page.getByLabel('Kaynak belge dosyası').setInputFiles(file('Bakim.txt', SOURCE));
  await page.getByLabel('Hedef belge dosyası').setInputFiles(file('Bakim-TR.txt', TARGET));
  await page.getByRole('button', { name: 'Hizala', exact: true }).click();

  const rows = page.getByTestId('alignment-row');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(2)).toContainText('The report is sent within 5 days.');
  await expect(rows.nth(2)).toContainText('Rapor 5 gün içinde gönderilir.');

  // One click shifts a side, joins two pairs or takes a pair out; undo restores
  await rows.nth(1).hover();
  await page.getByRole('button', { name: 'Hedef 2: aşağı kaydır' }).click();
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(2)).toContainText('Tedarikçi pompayı');
  await expect(page.getByText(/satırı kontrol edin/)).toBeVisible();
  await page.getByRole('button', { name: 'Geri al' }).click();
  await expect(rows).toHaveCount(4);
  await rows.nth(1).hover();
  await page.getByRole('button', { name: '2. çifti alttakiyle birleştir' }).click();
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', { name: 'Kaynak 2: böl' }).click();
  await page.getByRole('button', { name: 'Hedef 2: böl' }).click();
  await expect(rows).toHaveCount(4);
  await rows.nth(0).hover();
  await page.getByRole('button', { name: '1. çifti çıkar' }).click();
  await expect(rows).toHaveCount(3);

  // The unsaved alignment survives a look at another page
  await page.getByRole('button', { name: 'Sözlükçe', exact: true }).click();
  await openLiveDocs(page);
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', { name: "LiveDocs'a kaydet" }).click();
  await expect(page.getByRole('cell', { name: 'Bakim', exact: true })).toBeVisible();

  // Editor: the match with its neighbours and document
  await page.getByRole('button', { name: /^Editör$/ }).click();
  await page.locator('input[type="file"][accept*=".xliff"]').setInputFiles({
    name: 'yeni.xliff',
    mimeType: 'application/xml',
    buffer: Buffer.from(`<?xml version="1.0"?><xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
      <file original="a" source-language="en" target-language="tr" datatype="plaintext"><body>
      <trans-unit id="1"><source>The report is sent within 7 days.</source><target></target></trans-unit>
      </body></file></xliff>`),
  });
  const target = page.locator('[data-segment-target-id="seg-1"]').first();
  await target.click();
  const panel = page.getByRole('region', { name: 'LiveDocs eşleşmeleri' });
  await expect(panel).toContainText('Bakim');
  await expect(panel).toContainText('Tedarikçi pompayı yılda iki kez denetler.');
  await expect(panel).toContainText('Müşteri odayı temiz tutar.');
  expect(await page.evaluate(() => localStorage.getItem('hermes_tm_fallback_v1'))).toBeNull();

  // F3 also searches the reference documents, with Turkish casing
  await page.keyboard.press('F3');
  await page.getByPlaceholder(/Bellekte ara/).fill('MÜŞTERİ');
  await expect(panel.locator('mark')).toHaveText('Müşteri');
  await page.getByRole('button', { name: 'Aramayı temizle' }).click();

  await panel.getByRole('button', { name: /için uygula/ }).click();
  await expect(target).toHaveText('Rapor 5 gün içinde gönderilir.');
});

test('a document bound to a client memory stays out of other projects', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Çeviri Belleği', exact: true }).click();
  await page.getByRole('button', { name: 'Yeni bellek' }).click();
  await page.getByLabel('Bellek adı').fill('Acme');
  await page.getByRole('button', { name: 'Oluştur', exact: true }).click();

  await openLiveDocs(page);
  await page.getByRole('button', { name: 'Belge ekle' }).click();
  await expect(page.getByLabel('Bellek', { exact: true })).toHaveValue('1');
  await page.getByLabel('Bellek', { exact: true }).selectOption({ label: 'Acme' });
  await page.getByLabel('Kaynak metin').fill(SOURCE);
  await page.getByLabel('Hedef metin').fill(TARGET);
  await page.getByLabel('Belge adı').fill('Bakım');
  await page.getByRole('button', { name: 'Hizala', exact: true }).click();
  await page.getByRole('button', { name: "LiveDocs'a kaydet" }).click();
  const memory = page.getByLabel('Bakım belgesinin belleği');
  await expect(memory.locator('option:checked')).toHaveText('Acme');

  const panel = page.getByRole('region', { name: 'LiveDocs eşleşmeleri' });
  const search = page.getByPlaceholder(/Bellekte ara/);
  await page.getByRole('button', { name: /^Editör$/ }).click();
  await page.keyboard.press('F3');
  await search.fill('pompayı');
  await expect(page.getByText('Çeviri belleğinde bu ifadeyi içeren kayıt bulunamadı.')).toBeVisible();
  await expect(panel).toHaveCount(0);

  await openLiveDocs(page);
  await memory.selectOption({ label: 'Tüm projeler' });
  await page.getByRole('button', { name: /^Editör$/ }).click();
  await page.keyboard.press('F3');
  await search.fill('pompayı');
  await expect(panel.locator('mark')).toHaveText('pompayı');
});

test('takes the pairs of a TMX as they are and deletes a document after a question', async ({ page }) => {
  await page.goto('/');
  await openLiveDocs(page);
  await page.getByRole('button', { name: 'Belge ekle' }).click();
  await page.getByRole('button', { name: 'İki dilli dosya', exact: true }).click();
  await page.locator('input[aria-label="İki dilli dosya"]').setInputFiles(
    file(
      'eski.tmx',
      `<tmx version="1.4"><header srclang="en"/><body><tu><tuv xml:lang="en"><seg>Hello</seg></tuv><tuv xml:lang="tr"><seg>Merhaba</seg></tuv></tu></body></tmx>`
    )
  );
  await page.getByRole('button', { name: 'Önizle' }).click();
  await expect(page.getByTestId('alignment-row')).toHaveCount(1);
  await page.getByRole('button', { name: "LiveDocs'a kaydet" }).click();
  await page.getByRole('button', { name: 'eski', exact: true }).click();
  await expect(page.getByTestId('alignment-row')).toContainText('Merhaba');
  await page.getByRole('button', { name: 'LiveDocs listesine dön' }).click();
  await page.getByRole('button', { name: 'eski belgesini sil' }).click();
  await page.getByRole('button', { name: 'Belgeyi sil', exact: true }).click();
  await expect(page.getByText('Henüz referans belge yok')).toBeVisible();
});
