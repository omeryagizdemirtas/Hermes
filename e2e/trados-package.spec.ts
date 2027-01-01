import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { tradosPackage } from './fixtures-trados';

test('opens a Trados package and sends a return package back', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type="file"][accept*=".sdlppx"]').setInputFiles({
    name: 'Demo.sdlppx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(await tradosPackage()),
  });
  await expect(page.getByText('"Demo" paketi açıldı: 3 dosya, 3 segment.')).toBeVisible();
  await expect(page.getByRole('tab', { name: /Demo/ })).toBeVisible();

  // Saved with the project
  await page.waitForTimeout(700);
  await page.reload();
  await page.getByRole('button', { name: /İçe \/ Dışa/ }).first().click();
  await expect(page.getByText('Ajansın notu: Cuma gününe')).toBeVisible();
  await expect(page.getByText(/1 çeviri belleği, 1 başvuru dosyası/)).toBeVisible();

  await page.getByRole('button', { name: 'Dışa Aktar', exact: true }).click();
  await page.getByRole('menuitem', { name: /Trados dönüş paketi/ }).click();
  const dialog = page.getByRole('alertdialog', { name: /Dönüş paketi yine de/ });
  await expect(dialog).toContainText('2 segment çevrilmedi');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Dönüş paketi oluştur' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('Demo.sdlrpx');
  const zip = await JSZip.loadAsync(readFileSync(await file.path()));
  expect(await zip.file('Demo.sdlproj')!.async('string')).toContain(
    'PackageType="ReturnPackage"'
  );
  expect(zip.file('tr-TR/Guide.docx.sdlxliff')).not.toBeNull();
});
