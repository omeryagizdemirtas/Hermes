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

  test('measures mixed 1-line and multi-line virtualized rows without overlap across panel toggle, viewport resize, and multiline editing', async ({
    page,
  }) => {
    const longParagraph =
      'This is an intentionally long multi-line localization segment that wraps across four to five lines inside the side-by-side CAT editor viewport so we can verify that TanStack Virtual measures its exact rendered border-box height and never allows the bottom lines of this segment to overlap the immediately following segment row.';
    const longTurkish =
      'Bu, yan yana CAT editör görünümünde dört ila beş satıra sarılacak şekilde bilinçli olarak uzun hazırlanmış çok satırlı bir yerelleştirme segmentidir; böylece TanStack Virtual ölçüm mekanizmasının gerçek yüksekliği hesaplayıp alt satırların sonraki segmentin üstüne taşmamasını sağladığını doğrulayabiliriz.';

    const units = [
      { id: 1, src: 'Short heading.', tgt: 'Kısa başlık.' },
      { id: 2, src: longParagraph, tgt: longTurkish },
      { id: 3, src: 'Save changes.', tgt: 'Değişiklikleri kaydet.' },
      { id: 4, src: 'Cancel action.', tgt: 'İşlemi iptal et.' },
      { id: 5, src: 'Delete item.', tgt: 'Öğeyi sil.' },
      { id: 6, src: 'Open settings.', tgt: 'Ayarları aç.' },
      { id: 7, src: 'Export report.', tgt: 'Raporu dışa aktar.' },
      { id: 8, src: 'Confirm translation.', tgt: 'Çeviriyi onayla.' },
      { id: 9, src: 'Check glossary.', tgt: 'Terimceyi kontrol et.' },
      { id: 10, src: longParagraph + ' ' + longParagraph.slice(0, 110), tgt: longTurkish + ' ' + longTurkish.slice(0, 110) },
      { id: 11, src: 'Next segment right after long row.', tgt: 'Uzun satırdan hemen sonraki segment.' },
      { id: 12, src: 'Short row 12.', tgt: 'Kısa satır 12.' },
      { id: 13, src: 'Short row 13.', tgt: 'Kısa satır 13.' },
      { id: 14, src: 'Short row 14.', tgt: 'Kısa satır 14.' },
      { id: 15, src: 'Short row 15.', tgt: 'Kısa satır 15.' },
    ];

    const mixedXliff = `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file original="mixed-heights.html" source-language="en-US" target-language="tr-TR" datatype="plaintext">
    <body>
      ${units
        .map(
          (u) => `<trans-unit id="${u.id}">
        <source>${u.src}</source>
        <target>${u.tgt}</target>
      </trans-unit>`
        )
        .join('\n      ')}
    </body>
  </file>
</xliff>`;

    await importInMemoryFile(page, 'mixed-heights.xliff', mixedXliff);
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();
    await expect(page.locator('[data-segment-source-id="seg-2"]')).toBeVisible();

    const assertNoRowOverlaps = async (contextLabel: string) => {
      await expect
        .poll(
          async () => {
            return page.evaluate(() => {
              const rows = Array.from(
                document.querySelectorAll<HTMLElement>('[data-index]')
              )
                .map((el) => {
                  const rect = el.getBoundingClientRect();
                  return {
                    index: Number(el.getAttribute('data-index')),
                    top: rect.top,
                    bottom: rect.bottom,
                    height: rect.height,
                  };
                })
                .sort((a, b) => a.index - b.index);

              const overlaps: string[] = [];
              for (let i = 0; i < rows.length - 1; i++) {
                const prev = rows[i];
                const next = rows[i + 1];
                if (next.index === prev.index + 1 && prev.bottom > next.top + 1) {
                  overlaps.push(
                    `#${prev.index + 1}(bottom=${prev.bottom.toFixed(1)}) > #${next.index + 1}(top=${next.top.toFixed(1)})`
                  );
                }
              }
              return { count: rows.length, overlaps };
            });
          },
          { message: `Row overlaps detected during: ${contextLabel}` }
        )
        .toMatchObject({ overlaps: [] });
    };

    // 1. Initial render: zero overlap & compact 1-line row height (<= 96px)
    await assertNoRowOverlaps('initial-render');
    const initialHeights = await page.evaluate(() => {
      const r1 = document.querySelector<HTMLElement>('[data-index="0"]')?.getBoundingClientRect().height ?? 0;
      const r2 = document.querySelector<HTMLElement>('[data-index="1"]')?.getBoundingClientRect().height ?? 0;
      const r3 = document.querySelector<HTMLElement>('[data-index="2"]')?.getBoundingClientRect().height ?? 0;
      return { r1, r2, r3 };
    });
    expect(initialHeights.r1).toBeGreaterThan(36);
    expect(initialHeights.r1).toBeLessThanOrEqual(96);
    expect(initialHeights.r3).toBeLessThanOrEqual(96);
    expect(initialHeights.r2).toBeGreaterThan(initialHeights.r1 + 40);

    // 2. Collapse & re-open the right QA/TM panel (triggers layout width change + remeasure)
    await page.getByRole('button', { name: 'Hata Raporu / TM panelini daralt' }).click();
    await assertNoRowOverlaps('right-panel-collapsed');

    await page.getByRole('button', { name: 'Sağ paneli aç' }).click();
    await assertNoRowOverlaps('right-panel-reopened');

    // 3. Narrow viewport width so text wraps onto more lines (ResizeObserver remeasure)
    await page.setViewportSize({ width: 960, height: 800 });
    await assertNoRowOverlaps('narrowed-viewport-960');

    // 4. Jump to long segment #10 and verify #10 -> #11 -> #12 -> #13 -> #15 have zero overlap
    await page.keyboard.press('Control+g');
    const goToDialog = page.getByRole('dialog');
    await expect(goToDialog).toBeVisible();
    await goToDialog.locator('#goto-segment-input').fill('10');
    await goToDialog.getByRole('button', { name: /^Git$/i }).click();
    await expect(goToDialog).toBeHidden();
    await expect(page.locator('[data-segment-source-id="seg-10"]')).toBeVisible();
    await assertNoRowOverlaps('jumped-to-long-seg-10');

    // 5. Type extra newlines inside active CodeMirror 6 segment #10 and verify #11 shifts down cleanly
    const cm10 = page.locator('.cm-content[data-segment-target-id="seg-10"]');
    await expect(cm10).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.type('Ek satır 1');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Ek satır 2');
    await assertNoRowOverlaps('multiline-edit-in-seg-10');

    // Restore default viewport and verify short rows (#12, #13) remain compact
    await page.setViewportSize({ width: 1440, height: 900 });
    await assertNoRowOverlaps('restored-viewport-1440');
    const seg12Height = await page.evaluate(
      () => document.querySelector<HTMLElement>('[data-index="11"]')?.getBoundingClientRect().height ?? 0
    );
    expect(seg12Height).toBeGreaterThan(36);
    expect(seg12Height).toBeLessThanOrEqual(96);
  });

  test('cockpit layout reserves >= 68% viewport height for segment grid at 1280x720 with live Context tab and StatusBar telemetry', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole('button', { name: /Örnek/i }).first().click();
    await expect(page.locator('[data-segment-source-id="seg-1"]')).toBeVisible();

    // Default right panel tab is live "Bağlam" (not empty QA state)
    const contextTab = page.getByRole('tab', { name: /Bağlam/i });
    await expect(contextTab).toHaveAttribute('aria-selected', 'true');

    // Single-row EditorToolbar & >= 68% viewport height for the segment grid viewport
    const metrics = await page.evaluate(() => {
      const grid = document.querySelector<HTMLElement>(
        '[data-testid="segment-grid-viewport"]'
      );
      const toolbar = document.querySelector<HTMLElement>(
        '[data-testid="editor-toolbar"]'
      );
      const rows = Array.from(
        document.querySelectorAll<HTMLElement>('[data-index]')
      )
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            index: Number(el.getAttribute('data-index')),
            top: r.top,
            bottom: r.bottom,
          };
        })
        .sort((a, b) => a.index - b.index);
      const overlaps: string[] = [];
      for (let i = 0; i < rows.length - 1; i++) {
        if (
          rows[i + 1].index === rows[i].index + 1 &&
          rows[i].bottom > rows[i + 1].top + 1
        ) {
          overlaps.push(`${rows[i].index}->${rows[i + 1].index}`);
        }
      }
      return {
        gridHeight: grid?.getBoundingClientRect().height ?? 0,
        toolbarHeight: toolbar?.getBoundingClientRect().height ?? 0,
        viewportHeight: window.innerHeight,
        overlaps,
      };
    });

    expect(metrics.toolbarHeight).toBeLessThanOrEqual(42);
    expect(metrics.gridHeight / metrics.viewportHeight).toBeGreaterThanOrEqual(
      0.68
    );
    expect(metrics.overlaps).toEqual([]);

    // Bottom StatusBar shows progress %, word count, and active shortcut profile
    const statusBar = page.locator('[data-testid="cockpit-status-bar"]');
    await expect(statusBar).toBeVisible();
    await expect(
      statusBar.locator('[data-testid="statusbar-progress"]')
    ).toContainText('%0');
    await expect(
      statusBar.locator('[data-testid="statusbar-words"]')
    ).toContainText('kelime');
    await expect(
      statusBar.locator('[data-testid="statusbar-shortcut-profile"]')
    ).toContainText('Hermes');
  });

  test('typing a second sentence in a plain-text project stays in its own segment', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Örnek/ }).first().click();
    const target = (id: string) =>
      page.locator(`[data-segment-target-id="${id}"]`).first();
    const secondBefore = await target('seg-2').innerText();

    await target('seg-1').click();
    await page.locator('.cm-content[data-segment-target-id="seg-1"]').waitFor();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Kon');

    await expect(target('seg-1')).toHaveText(/geldiniz\. Kon$/);
    await expect(target('seg-2')).toHaveText(secondBefore);

    // Clearing a target must not pull the next translation up
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Delete');
    await expect(target('seg-2')).toHaveText(secondBefore);
  });
});
