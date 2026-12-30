import { useCallback, useState } from 'react';
import { ArrowUp, Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { PROJECT_LIST, type GlossaryApi } from '../hooks/useGlossary';
import type { LanguageCode, Termbase } from '../types/qa';
import { ConfirmDialog } from './ConfirmDialog';
import { NameDialog } from './FormDialog';
import { TermListEditor } from './TermListEditor';

interface GlossaryViewProps {
  glossary: GlossaryApi;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
}

/** The project's own terms and the shared termbases it can be linked to. */
export function GlossaryView({ glossary, sourceLang, targetLang }: GlossaryViewProps) {
  const { selected, listId, linked, termbases } = glossary;
  const [dialog, setDialog] = useState<'new' | 'rename' | 'delete' | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);

  const unlinked = termbases.filter((t) => !linked.includes(t));
  const usedBy = selected ? glossary.projectsLinkedTo(selected.id) : [];
  const fits = !selected || glossary.fitsProject(selected);

  const item = (id: string, name: string, count: number, pair?: string) => (
    <button
      type="button"
      aria-current={id === listId ? 'true' : undefined}
      onClick={() => glossary.select(id)}
      className={`hm-menu-item min-w-0 flex-1 text-left ${
        id === listId ? 'bg-accent-soft font-medium' : ''
      }`}
    >
      <span className="min-w-0 flex-1 truncate" title={name}>
        {name}
      </span>
      <span className="shrink-0 text-meta font-normal tabular-nums text-fg-muted">
        {pair ? `${pair} · ${count}` : count}
      </span>
    </button>
  );
  const pairOf = (t: Termbase) =>
    glossary.fitsProject(t) ? undefined : `${t.sourceLang}→${t.targetLang}`;

  return (
    <div className="hm-page space-y-5">
      <div className="hm-page-head">
        <div>
          <h2 className="hm-page-title">Sözlükçe</h2>
          <p className="hm-page-desc">
            Editörde vurgulanan ve QA denetiminde aranan onaylı ve yasaklı terimler.
            Ortak bir terimcedeki değişiklik, bağlı olduğu bütün projelerde geçerlidir.
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Terimceler" className="min-w-0 space-y-3">
          <div className="flex">
            {item(PROJECT_LIST, 'Bu proje', glossary.projectTermCount)}
          </div>
          {linked.length > 0 && (
            <div>
              <p className="hm-label px-2">Bu projeye bağlı</p>
              <ol aria-label="Bağlı terimceler" className="space-y-0.5">
                {linked.map((t, i) => (
                  <li key={t.id} className="flex items-center">
                    {item(t.id, t.name, t.terms.length)}
                    {i > 0 && (
                      <button
                        type="button"
                        onClick={() => glossary.raiseLinked(t.id)}
                        aria-label={`${t.name} terimcesini yukarı taşı`}
                        title="Çakışan terimlerde üstteki terimce geçerlidir"
                        className="hm-btn hm-btn-icon hm-btn-sm"
                      >
                        <ArrowUp aria-hidden="true" />
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {unlinked.length > 0 && (
            <div>
              <p className="hm-label px-2">Diğer terimceler</p>
              <ul className="space-y-0.5">
                {unlinked.map((t) => (
                  <li key={t.id} className="flex">
                    {item(t.id, t.name, t.terms.length, pairOf(t))}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <button
            type="button"
            onClick={() => setDialog('new')}
            className="hm-btn hm-btn-sm"
          >
            <Plus aria-hidden="true" />
            Yeni ortak terimce
          </button>
        </nav>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate text-section font-semibold text-fg">
                {selected?.name ?? 'Bu proje'}
              </h3>
              <p className="mt-0.5 text-meta text-fg-muted">
                {!selected
                  ? 'Yalnızca bu projede geçerli. Bağlı terimcelerle çakışırsa bunlar kullanılır.'
                  : `${selected.sourceLang} → ${selected.targetLang} · ${
                      usedBy.length > 0
                        ? `Bağlı projeler: ${usedBy.join(', ')}`
                        : 'Hiçbir projeye bağlı değil'
                    }`}
              </p>
            </div>
            {selected && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  aria-pressed={linked.includes(selected)}
                  disabled={!fits}
                  title={
                    fits
                      ? undefined
                      : `Bu proje ${sourceLang} → ${targetLang}; terimcenin dil çifti farklı`
                  }
                  onClick={() =>
                    glossary.setLinked(selected.id, !linked.includes(selected))
                  }
                  className={`hm-btn hm-btn-sm ${
                    linked.includes(selected) ? '' : 'hm-btn-tonal'
                  }`}
                >
                  <Link2 aria-hidden="true" />
                  {linked.includes(selected) ? 'Bağlantıyı kaldır' : 'Bu projeye bağla'}
                </button>
                <button
                  type="button"
                  onClick={() => setDialog('rename')}
                  className="hm-btn hm-btn-sm"
                >
                  <Pencil aria-hidden="true" />
                  Yeniden adlandır
                </button>
                <button
                  type="button"
                  onClick={() => setDialog('delete')}
                  className="hm-btn hm-btn-sm hm-btn-danger"
                >
                  <Trash2 aria-hidden="true" />
                  Terimceyi sil
                </button>
              </div>
            )}
          </div>

          <TermListEditor
            key={listId}
            terms={glossary.terms}
            isShared={selected !== null}
            moveTargets={glossary.moveTargets}
            onAdd={(term) => void glossary.addTerm(term, listId)}
            onEdit={glossary.editTerm}
            onDelete={glossary.deleteTerms}
            onAddMany={(terms) => void glossary.addMany(terms, 'toplu olarak')}
            onMove={(ids, toId) => void glossary.moveTerms(ids, toId)}
            onImport={(file, format) => void glossary.importFile(file, format)}
            onExport={(format) => void glossary.exportFile(format)}
          />
        </div>
      </div>

      {dialog === 'new' && (
        <NameDialog
          title="Yeni ortak terimce"
          submitLabel="Oluştur"
          label="Terimce adı"
          placeholder="Müşteri veya alan adı"
          hint={`Dil çifti ${sourceLang} → ${targetLang} olur ve bu projeye bağlanır.`}
          onSave={glossary.createTermbase}
          onClose={closeDialog}
        />
      )}
      {dialog === 'rename' && selected && (
        <NameDialog
          title="Terimceyi yeniden adlandır"
          submitLabel="Kaydet"
          label="Terimce adı"
          placeholder="Müşteri veya alan adı"
          initialName={selected.name}
          onSave={(name) => glossary.renameTermbase(selected.id, name)}
          onClose={closeDialog}
        />
      )}
      <ConfirmDialog
        isOpen={dialog === 'delete' && selected !== null}
        title={`“${selected?.name}” silinsin mi?`}
        description={`${selected?.terms.length} terim silinir ve ${
          usedBy.length > 0 ? `şu projelerde artık kullanılmaz: ${usedBy.join(', ')}` : 'hiçbir proje etkilenmez'
        }. Bu işlem geri alınamaz.`}
        confirmLabel="Terimceyi sil"
        onConfirm={() => {
          closeDialog();
          if (selected) void glossary.deleteTermbase(selected.id);
        }}
        onCancel={closeDialog}
      />
    </div>
  );
}
