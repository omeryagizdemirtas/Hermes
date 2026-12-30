import { useEffect, useState } from 'react';
import { ArrowLeft, Plus, Trash2, Undo2 } from 'lucide-react';
import type { LiveDocsState } from '../../hooks/useLiveDocs';
import type { TmMemoriesApi } from '../../hooks/useTmMemories';
import {
  getLiveDocPairs,
  type LiveDoc,
} from '../../services/liveDocsService';
import type { LanguageCode } from '../../types/qa';
import { isCompletePair, rowsFromPairs, type AlignRow } from '../../utils/liveAlign';
import { ConfirmDialog } from '../ConfirmDialog';
import { AlignmentTable } from './AlignmentTable';
import { DocMemorySelect } from './DocMemorySelect';
import { NewAlignmentForm } from './NewAlignmentForm';

interface LiveDocsViewProps {
  liveDocs: LiveDocsState;
  tmMemories: TmMemoriesApi;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
}

/** The table scrolls by itself, so the page fills the window exactly. */
const FULL_HEIGHT =
  'hm-page flex h-[calc(100vh-var(--hm-shell-offset)-64px)] flex-col gap-3';

function DocumentPairs({ doc, onBack }: { doc: LiveDoc; onBack: () => void }) {
  const [rows, setRows] = useState<AlignRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getLiveDocPairs(doc.id).then(
      (pairs) => {
        if (cancelled) return;
        setRows(
          rowsFromPairs(
            pairs.map((p) => ({ source: p.source_text, target: p.target_text }))
          )
        );
      },
      () => {
        if (!cancelled) setFailed(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [doc.id]);

  return (
    <div className={FULL_HEIGHT}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="LiveDocs listesine dön"
          className="hm-btn hm-btn-icon"
        >
          <ArrowLeft aria-hidden="true" />
        </button>
        <h2 className="hm-page-title min-w-0 truncate">{doc.name}</h2>
        <span className="shrink-0 text-ui tabular-nums text-fg-muted">
          {doc.pair_count} çift
        </span>
      </div>
      {rows ? (
        <AlignmentTable
          rows={rows}
          sourceLang={doc.source_lang as LanguageCode}
          targetLang={doc.target_lang as LanguageCode}
        />
      ) : (
        <p className="text-ui text-fg-muted">
          {failed ? 'Belgenin çiftleri okunamadı.' : 'Yükleniyor...'}
        </p>
      )}
    </div>
  );
}

/** Reference corpus: list of documents, new alignment and its preview. */
export function LiveDocsView({
  liveDocs,
  tmMemories,
  sourceLang,
  targetLang,
}: LiveDocsViewProps) {
  const { documents, draft } = liveDocs;
  const [isAdding, setIsAdding] = useState(false);
  const [openDoc, setOpenDoc] = useState<LiveDoc | null>(null);
  const [pendingDelete, setPendingDelete] = useState<LiveDoc | null>(null);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  if (draft) {
    const complete = draft.rows.filter(isCompletePair).length;
    const skipped = draft.rows.length - complete;
    const discard = () => {
      setIsDiscarding(false);
      liveDocs.setDraft(null);
    };
    return (
      <div className={FULL_HEIGHT}>
        <div className="hm-page-head">
          <div className="min-w-0">
            <h2 className="hm-page-title">Hizalamayı kontrol edin</h2>
            <p className="hm-page-desc">
              {draft.name}: {complete} çift kaydedilecek
              {skipped > 0 && `, bir tarafı boş ${skipped} satır atlanacak`}. Kayan
              satırların üzerine gelip kaydırın, bölün veya birleştirin.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={draft.history.length === 0}
              onClick={liveDocs.undoDraftEdit}
              className="hm-btn"
            >
              <Undo2 aria-hidden="true" />
              Geri al
            </button>
            <button
              type="button"
              onClick={() =>
                draft.history.length > 0 ? setIsDiscarding(true) : discard()
              }
              className="hm-btn"
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={complete === 0 || isSaving}
              onClick={() => {
                setIsSaving(true);
                void liveDocs.saveDraft().then((saved) => {
                  setIsSaving(false);
                  if (saved) setIsAdding(false);
                });
              }}
              className="hm-btn hm-btn-primary"
            >
              {isSaving ? 'Kaydediliyor...' : "LiveDocs'a kaydet"}
            </button>
          </div>
        </div>
        <AlignmentTable
          rows={draft.rows}
          sourceLang={draft.sourceLang}
          targetLang={draft.targetLang}
          onEdit={liveDocs.editDraft}
        />
        <ConfirmDialog
          isOpen={isDiscarding}
          title="Hizalamadan vazgeçilsin mi?"
          description="Bu önizlemede yaptığınız düzeltmeler silinir."
          confirmLabel="Düzeltmeleri sil"
          onCancel={() => setIsDiscarding(false)}
          onConfirm={discard}
        />
      </div>
    );
  }

  if (openDoc) {
    return <DocumentPairs doc={openDoc} onBack={() => setOpenDoc(null)} />;
  }

  return (
    <div className="hm-page space-y-5">
      <div className="hm-page-head">
        <div>
          <div className="flex items-baseline gap-2.5">
            <h2 className="hm-page-title">
              {isAdding ? 'Referans belge ekle' : 'LiveDocs'}
            </h2>
            {!isAdding && (
              <span className="text-ui font-medium tabular-nums text-fg-muted">
                {documents.length} belge
              </span>
            )}
          </div>
          <p className="hm-page-desc">
            {isAdding
              ? 'Cümleler otomatik eşleştirilir; kaydetmeden önce sonucu kontrol edersiniz.'
              : 'Eski çevirileriniz referans olarak burada durur. Çeviri belleğine karışmaz ve bu bilgisayardan çıkmaz; yalnızca Ayarlar’da AI bağlamına eklemeyi açarsanız seçtiğiniz AI sağlayıcısına gönderilir.'}
          </p>
        </div>
        {!isAdding && (
          <button
            type="button"
            onClick={() => setIsAdding(true)}
            className="hm-btn hm-btn-primary"
          >
            <Plus aria-hidden="true" />
            Belge ekle
          </button>
        )}
      </div>

      {isAdding ? (
        <NewAlignmentForm
          defaultSourceLang={sourceLang}
          defaultTargetLang={targetLang}
          memories={tmMemories.memories}
          defaultMemoryId={tmMemories.memoryIds[0]}
          onReady={liveDocs.setDraft}
          onCancel={() => setIsAdding(false)}
        />
      ) : documents.length === 0 ? (
        <div className="px-6 py-14 text-center">
          <p className="text-body font-semibold text-fg">Henüz referans belge yok</p>
          <p className="hm-page-desc mx-auto">
            Bir belgeyi çevirisiyle birlikte ekleyin. Benzer cümleler çalışırken
            Bağlam panelinde, önceki ve sonraki cümlesiyle görünür.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="hm-table">
            <thead>
              <tr>
                <th>Belge</th>
                <th className="w-52">Bellek</th>
                <th className="w-28">Dil çifti</th>
                <th className="w-24">Çift</th>
                <th className="w-36">Eklenme</th>
                <th className="w-14 text-center">Sil</th>
              </tr>
            </thead>
            <tbody>
              {documents.map((doc) => (
                <tr key={doc.id}>
                  <td>
                    <button
                      type="button"
                      onClick={() => setOpenDoc(doc)}
                      title="Çiftleri göster"
                      className="hm-link text-left"
                    >
                      {doc.name}
                    </button>
                  </td>
                  <td>
                    <DocMemorySelect
                      value={doc.memory_id ?? null}
                      memories={tmMemories.memories}
                      label={`${doc.name} belgesinin belleği`}
                      onChange={(id) => void liveDocs.setDocumentMemory(doc, id)}
                      className="w-full"
                    />
                  </td>
                  <td className="text-fg-secondary">
                    {doc.source_lang} → {doc.target_lang}
                  </td>
                  <td className="tabular-nums text-fg-secondary">{doc.pair_count}</td>
                  <td className="tabular-nums text-fg-muted">
                    {new Date(doc.created_at).toLocaleDateString('tr-TR', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </td>
                  <td className="text-center">
                    <button
                      type="button"
                      onClick={() => setPendingDelete(doc)}
                      aria-label={`${doc.name} belgesini sil`}
                      title="Belgeyi sil"
                      className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        isOpen={pendingDelete !== null}
        title="Referans belge silinsin mi?"
        description={
          <>
            <strong className="text-fg">{pendingDelete?.name}</strong> ve{' '}
            {pendingDelete?.pair_count} çifti LiveDocs'tan kalıcı olarak silinir. Çeviri
            belleği etkilenmez.
          </>
        }
        confirmLabel="Belgeyi sil"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void liveDocs.removeDocument(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
