import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function importInMemoryFile(
  page: Page,
  name: string,
  content: string,
  mimeType = 'application/xml'
): Promise<void> {
  const fileInput = page.locator('input[type="file"][accept*=".xliff"]');
  await fileInput.setInputFiles({
    name,
    mimeType,
    buffer: Buffer.from(content, 'utf-8'),
  });
}

test.describe('Hermes CAT — Core UI E2E Flows', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header')).toBeVisible();
  });

  test('imports XLIFF with inline tags, edits with CodeMirror atomic tags, confirms via Ctrl+Enter, and exports with empty-segment modal', async ({
    page,
  }) => {
    const sampleXliff = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="sample.html" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="1">
        <source>Click <g id="1">Save</g> now<x id="2"/>.</source>
        <target></target>
      </trans-unit>
      <trans-unit id="2">
        <source>Welcome back.</source>
        <target></target>
      </trans-unit>
      <trans-unit id="3">
        <source>Leave this untranslated.</source>
        <target></target>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    await importInMemoryFile(page, 'e2e-inline.xliff', sampleXliff);

    // Wait for all 3 segments to appear
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();
    await expect(page.locator('[data-segment-source-id="seg-2"]')).toBeVisible();
    await expect(page.locator('[data-segment-source-id="seg-3"]')).toBeVisible();

    // Activate segment 1: CodeMirror 6 mounts ONLY on the single active row
    await page.locator('[data-segment-target-id="seg-1"]').click();
    const cmContent1 = page.locator('.cm-content[data-segment-target-id="seg-1"]');
    await expect(cmContent1).toBeVisible();
    await expect(cmContent1).toBeFocused();
    await expect(page.locator('.cm-editor')).toHaveCount(1);

    // Type text + insert inline tags via Ctrl+, (Hermes default insert_next_tag)
    await page.keyboard.type('Şimdi ');
    await page.keyboard.press('Control+,'); // inserts <g id="1">
    await expect(
      page.locator('.cm-editor [data-atomic-tag="<g id=\\"1\\">"]')
    ).toBeVisible();

    await page.keyboard.type('Kaydet');
    await page.keyboard.press('Control+,'); // inserts </g>
    await page.keyboard.type(' tıklayın');
    await page.keyboard.press('Control+,'); // inserts <x id="2"/>
    await expect(
      page.locator('.cm-editor [data-atomic-tag="<x id=\\"2\\"/>"]')
    ).toBeVisible();

    // Verify atomic Backspace removes the entire <x id="2"/> tag in one keystroke
    await page.keyboard.press('Backspace');
    await expect(
      page.locator('.cm-editor [data-atomic-tag="<x id=\\"2\\"/>"]')
    ).toHaveCount(0);

    // Re-insert <x id="2"/> and finish sentence
    await page.keyboard.press('Control+,');
    await page.keyboard.type('.');
    await expect(
      page.locator('.cm-editor [data-atomic-tag="<x id=\\"2\\"/>"]')
    ).toHaveCount(1);

    // Confirm segment 1 with Ctrl+Enter -> focus must move automatically to segment 2
    await page.keyboard.press('Control+Enter');
    const cmContent2 = page.locator('.cm-content[data-segment-target-id="seg-2"]');
    await expect(cmContent2).toBeVisible();
    await expect(cmContent2).toBeFocused();
    await expect(page.locator('.cm-editor')).toHaveCount(1);

    // Type translation for segment 2 and confirm -> focus moves to segment 3
    await page.keyboard.type('Tekrar hoş geldiniz.');
    await page.keyboard.press('Control+Enter');
    const cmContent3 = page.locator('.cm-content[data-segment-target-id="seg-3"]');
    await expect(cmContent3).toBeVisible();
    await expect(cmContent3).toBeFocused();

    // Export in original format -> segment 3 is empty so EmptySegmentsExportModal must appear
    await page
      .locator('header')
      .getByRole('button', { name: 'Dışa Aktar', exact: true })
      .click();
    await page
      .getByRole('menuitem', { name: /Orijinal Formatında Dışa Aktar \(\.xliff\)/i })
      .click();

    const emptyModal = page.getByRole('alertdialog');
    await expect(emptyModal).toBeVisible();
    await expect(emptyModal).toContainText('1 segment henüz çevrilmedi');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      emptyModal.getByRole('button', { name: /Boş bırak/i }).click(),
    ]);

    expect(download.suggestedFilename()).toBe('e2e-inline-ceviri.xliff');
    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    const exportedXml = await readFile(downloadPath!, 'utf-8');

    // Verify real XML inline tags (not escaped), translated seg 2, and empty seg 3
    expect(exportedXml).toContain('<g id="1">Kaydet</g>');
    expect(exportedXml).toContain('<x id="2"/>');
    expect(exportedXml).not.toContain('&lt;g');
    expect(exportedXml).toContain('Tekrar hoş geldiniz.');
    expect(exportedXml).not.toContain('<target>Leave this untranslated.</target>');
    expect(exportedXml).toContain('state="new"');
  });

  test('virtualizes 250-segment TXT file and reliably scrolls + transfers keyboard focus via Ctrl+G and Ctrl+Enter', async ({
    page,
  }) => {
    const lines = Array.from(
      { length: 250 },
      (_, idx) => `Source paragraph number ${idx + 1} for virtualization test.`
    );
    const largeTxt = lines.join('\n\n');

    await importInMemoryFile(page, 'large-250.txt', largeTxt, 'text/plain');

    // Confirm paragraph mode in TxtImportModal
    const txtDialog = page.getByRole('dialog');
    await expect(txtDialog).toBeVisible();
    await expect(txtDialog).toContainText('250 segment');
    await txtDialog.getByRole('button', { name: /İçe Aktar \(250 segment\)/i }).click();
    await expect(txtDialog).toBeHidden();

    // Verify virtualization: far fewer than 250 rows exist in the DOM at once
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();
    const mountedCount = await page.locator('[data-segment-source-id]').count();
    expect(mountedCount).toBeGreaterThan(0);
    expect(mountedCount).toBeLessThan(45);

    // Focus segment 1, then press Ctrl+G to jump to unmounted segment 180
    await page.locator('[data-segment-target-id="seg-1"]').click();
    await expect(
      page.locator('.cm-content[data-segment-target-id="seg-1"]')
    ).toBeFocused();

    await page.keyboard.press('Control+g');
    const goToDialog = page.getByRole('dialog');
    await expect(goToDialog).toBeVisible();
    await goToDialog.locator('#goto-segment-input').fill('180');
    await goToDialog.getByRole('button', { name: /^Git$/i }).click();
    await expect(goToDialog).toBeHidden();

    // Segment 180 must mount into the virtual viewport AND receive live keyboard focus
    await expect(page.locator('[data-segment-source-id="seg-180"]')).toContainText(
      'Source paragraph number 180'
    );
    const cmContent180 = page.locator(
      '.cm-content[data-segment-target-id="seg-180"]'
    );
    await expect(cmContent180).toBeVisible();
    await expect(cmContent180).toBeFocused();

    // Type directly without clicking and confirm -> focus transfers cleanly to 181
    await page.keyboard.type('Satır yüz seksen çevirisi.');
    await expect(cmContent180).toContainText('Satır yüz seksen çevirisi.');

    await page.keyboard.press('Control+Enter');
    const cmContent181 = page.locator(
      '.cm-content[data-segment-target-id="seg-181"]'
    );
    await expect(cmContent181).toBeVisible();
    await expect(cmContent181).toBeFocused();
  });

  test('runs deterministic QA and highlights the target segment when an issue is clicked', async ({
    page,
  }) => {
    const qaXliff = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="qa.html" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="1">
        <source>Order total is 42 items.</source>
        <target>Sipariş toplamı öğedir.</target>
      </trans-unit>
      <trans-unit id="2">
        <source>Thank you.</source>
        <target>Teşekkürler.</target>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    await importInMemoryFile(page, 'qa-check.xliff', qaXliff);
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();

    await page.getByRole('button', { name: /^Denetle$/i }).click();

    // Right QA panel should flag the missing number "42" for segment #1
    const qaPanel = page.locator('aside').last();
    await expect(qaPanel).toContainText('42');
    await expect(qaPanel).toContainText('#1');

    // Clicking the QA issue navigates/focuses back to segment 1 cleanly
    await qaPanel.getByText('#1').first().click();
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();
  });

  test('switches Studio Light to Classic Dark in Settings and persists across reload', async ({
    page,
  }) => {
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'light');

    await page.getByRole('button', { name: 'Ayarlar' }).click();
    const themeGroup = page.getByRole('radiogroup', { name: 'Görünüm teması' });
    await expect(themeGroup).toBeVisible();

    await themeGroup.getByRole('radio', { name: /Koyu/i }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');
  });

  test('keyboard Enter activates TxtImportModal cancel, QA card actions, and ProjectTabs delete without parent event swallowing', async ({
    page,
  }) => {
    // 1. TxtImportModal: pressing Enter while focused on "İptal" must cancel, not import
    await importInMemoryFile(
      page,
      'cancel-check.txt',
      'First paragraph.\n\nSecond paragraph.',
      'text/plain'
    );
    const txtDialog = page.getByRole('dialog');
    await expect(txtDialog).toBeVisible();
    const cancelBtn = txtDialog.getByRole('button', { name: 'İptal' });
    await cancelBtn.focus();
    await expect(cancelBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(txtDialog).toBeHidden();
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toHaveCount(0);

    // 2. QaReportPanel: pressing Enter on inner "Yoksay" button must ignore the issue
    const qaXliff = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="kbd.html" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="1">
        <source>Order total is 42 items.</source>
        <target>Sipariş toplamı öğedir.</target>
      </trans-unit>
    </body>
  </file>
</xliff>`;
    await importInMemoryFile(page, 'kbd-qa.xliff', qaXliff);
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();
    await page.getByRole('button', { name: /^Denetle$/i }).click();

    const qaPanel = page.locator('aside').last();
    const ignoreBtn = qaPanel.getByRole('button', { name: 'Yoksay' }).first();
    await expect(ignoreBtn).toBeVisible();
    await ignoreBtn.focus();
    await expect(ignoreBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(qaPanel).toContainText('Yoksayılanlar (1)');

    // 3. ProjectTabs: pressing Enter on sibling delete button must delete that tab
    await page.getByRole('button', { name: 'Yeni proje oluştur' }).click();
    const tabList = page.getByRole('tablist', { name: 'Projeler' });
    await expect(tabList.getByRole('tab')).toHaveCount(2);

    const deleteNewProjBtn = page.getByRole('button', {
      name: /Yeni Proje 2 projesini sil/i,
    });
    await deleteNewProjBtn.focus();
    await expect(deleteNewProjBtn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tabList.getByRole('tab')).toHaveCount(1);
  });

  test('isolates CodeMirror undo history across project tabs sharing seg-1', async ({
    page,
  }) => {
    const xliffA = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="a.html" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="1">
        <source>Alpha source.</source>
        <target></target>
      </trans-unit>
    </body>
  </file>
</xliff>`;
    const xliffB = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="b.html" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      <trans-unit id="1">
        <source>Beta source.</source>
        <target>Beta başlangıç.</target>
      </trans-unit>
    </body>
  </file>
</xliff>`;

    await importInMemoryFile(page, 'proj-a.xliff', xliffA);
    await page.locator('[data-segment-target-id="seg-1"]').click();
    const cmA = page.locator('.cm-content[data-segment-target-id="seg-1"]');
    await expect(cmA).toBeFocused();
    await page.keyboard.type('Alfa gizli çeviri.');
    await expect(cmA).toContainText('Alfa gizli çeviri.');

    // Import second file (creates & selects second project tab while seg-1 was active in CodeMirror)
    await importInMemoryFile(page, 'proj-b.xliff', xliffB);
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toContainText(
      'Beta source.'
    );

    await page.locator('[data-segment-target-id="seg-1"]').click();
    const cmB = page.locator('.cm-content[data-segment-target-id="seg-1"]');
    await expect(cmB).toBeFocused();
    await expect(cmB).toContainText('Beta başlangıç.');

    // Pressing Ctrl+Z in Project B must NEVER leak Project A's translation into Project B
    await page.keyboard.press('Control+z');
    await expect(cmB).toContainText('Beta başlangıç.');
    await expect(cmB).not.toContainText('Alfa gizli çeviri.');
  });
});
