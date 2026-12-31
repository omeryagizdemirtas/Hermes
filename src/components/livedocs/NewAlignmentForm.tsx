import { useRef, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import type { AlignmentDraft } from '../../hooks/useLiveDocs';
import { LANGUAGE_OPTIONS, type LanguageCode, type TmMemory } from '../../types/qa';
import { alignSentences, type AlignSide } from '../../utils/liveAlign';
import {
  alignmentProblem,
  BILINGUAL_ACCEPT,
  REFERENCE_ACCEPT,
  rowsFromBilingualFile,
  unitsFromFile,
  unitsFromText,
} from '../../utils/referenceDocs';
import { DocMemorySelect } from './DocMemorySelect';

interface NewAlignmentFormProps {
  defaultSourceLang: LanguageCode;
  defaultTargetLang: LanguageCode;
  memories: TmMemory[];
  defaultMemoryId: number;
  onReady: (draft: AlignmentDraft) => void;
  onCancel: () => void;
}

type SideInput = { file: File | null; text: string };

function FileButton({
  label,
  accept,
  onSelect,
}: {
  label: string;
  accept: string;
  onSelect: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        aria-label={label}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onSelect(file);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="hm-btn hm-btn-tonal"
      >
        <FileUp aria-hidden="true" />
        Dosya seç
      </button>
    </>
  );
}

function ChosenFile({ file, onRemove }: { file: File; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-1 text-body text-fg">
      <span className="min-w-0 truncate" title={file.name}>
        {file.name}
      </span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`${file.name} dosyasını kaldır`}
        className="hm-btn hm-btn-icon hm-btn-sm"
      >
        <X aria-hidden="true" />
      </button>
    </div>
  );
}

const withoutExtension = (name: string) => name.replace(/\.[^.]+$/, '');

/** Collects the two texts (or one bilingual file) and starts the alignment. */
export function NewAlignmentForm({
  defaultSourceLang,
  defaultTargetLang,
  memories,
  defaultMemoryId,
  onReady,
  onCancel,
}: NewAlignmentFormProps) {
  const [isBilingual, setIsBilingual] = useState(false);
  const [name, setName] = useState('');
  const [memoryId, setMemoryId] = useState<number | null>(defaultMemoryId);
  const [langs, setLangs] = useState({
    source: defaultSourceLang,
    target: defaultTargetLang,
  });
  const [sides, setSides] = useState<Record<AlignSide, SideInput>>({
    source: { file: null, text: '' },
    target: { file: null, text: '' },
  });
  const [bilingualFile, setBilingualFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const setSide = (side: AlignSide, input: Partial<SideInput>) =>
    setSides((s) => ({ ...s, [side]: { ...s[side], ...input } }));

  const mainFile = isBilingual ? bilingualFile : (sides.source.file ?? sides.target.file);
  const suggestedName = mainFile ? withoutExtension(mainFile.name) : '';
  const isFilled = (side: SideInput) => side.file !== null || side.text.trim() !== '';
  const canStart = isBilingual
    ? bilingualFile !== null
    : isFilled(sides.source) && isFilled(sides.target);

  const readSide = (side: AlignSide) =>
    sides[side].file
      ? unitsFromFile(sides[side].file, langs[side])
      : unitsFromText(sides[side].text, langs[side]);

  const start = async () => {
    setError(null);
    if (langs.source === langs.target) {
      setError('Kaynak ve hedef dil aynı olamaz.');
      return;
    }
    setIsWorking(true);
    try {
      let rows;
      if (isBilingual && bilingualFile) {
        rows = await rowsFromBilingualFile(bilingualFile, langs.source, langs.target);
      } else {
        const [source, target] = await Promise.all([
          readSide('source'),
          readSide('target'),
        ]);
        const problem = alignmentProblem(source, target);
        if (problem) throw new Error(problem);
        rows = alignSentences(source, target);
      }
      onReady({
        name: name.trim() || suggestedName || 'Yapıştırılan metin',
        sourceLang: langs.source,
        targetLang: langs.target,
        memoryId,
        rows,
        history: [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Belgeler okunamadı.');
      setIsWorking(false);
    }
  };

  return (
    <form
      className="max-w-4xl space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        void start();
      }}
    >
      <div className="hm-seg" role="group" aria-label="Referans türü">
        <button
          type="button"
          aria-pressed={!isBilingual}
          onClick={() => setIsBilingual(false)}
        >
          Kaynak ve çevirisi
        </button>
        <button
          type="button"
          aria-pressed={isBilingual}
          onClick={() => setIsBilingual(true)}
        >
          İki dilli dosya
        </button>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {(['source', 'target'] as const).map((side) => {
          const label = side === 'source' ? 'Kaynak' : 'Hedef';
          const { file, text } = sides[side];
          return (
            <div key={side} className="space-y-2">
              <div className="flex items-end justify-between gap-2">
                <label className="hm-label">
                  {label} dil
                  <select
                    value={langs[side]}
                    onChange={(e) =>
                      setLangs((l) => ({ ...l, [side]: e.target.value as LanguageCode }))
                    }
                    className="hm-field mt-1 block"
                  >
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                {!isBilingual && !file && (
                  <FileButton
                    label={`${label} belge dosyası`}
                    accept={REFERENCE_ACCEPT}
                    onSelect={(chosen) => setSide(side, { file: chosen })}
                  />
                )}
              </div>
              {!isBilingual &&
                (file ? (
                  <ChosenFile
                    file={file}
                    onRemove={() => setSide(side, { file: null })}
                  />
                ) : (
                  <textarea
                    aria-label={`${label} metin`}
                    value={text}
                    onChange={(e) => setSide(side, { text: e.target.value })}
                    placeholder="Dosya seçin ya da metni buraya yapıştırın"
                    rows={9}
                    className="hm-field h-auto w-full py-2 leading-relaxed"
                  />
                ))}
            </div>
          );
        })}
      </div>

      {isBilingual && (
        <div className="space-y-1.5">
          {bilingualFile ? (
            <ChosenFile file={bilingualFile} onRemove={() => setBilingualFile(null)} />
          ) : (
            <FileButton
              label="İki dilli dosya"
              accept={BILINGUAL_ACCEPT}
              onSelect={setBilingualFile}
            />
          )}
          <p className="hm-help">
            TMX veya XLIFF. Çiftler hazır geldiği için yeniden hizalanmaz; yalnızca
            çevrilmiş olanlar alınır.
          </p>
        </div>
      )}

      <label className="hm-label block max-w-md">
        Belge adı
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={suggestedName || 'Örneğin: 2025 Bakım Sözleşmesi'}
          className="hm-field mt-1 w-full"
        />
      </label>

      <div className="max-w-md">
        <label htmlFor="livedoc-memory" className="hm-label">
          Bellek
        </label>
        <DocMemorySelect
          id="livedoc-memory"
          value={memoryId}
          memories={memories}
          onChange={setMemoryId}
          className="mt-1 block w-full"
        />
        <p className="hm-help mt-1.5">
          Belgeyi yalnızca bu belleğe bağlı projeler görür. Her projede kullanmak için
          “Tüm projeler”i seçin.
        </p>
      </div>

      {error && (
        <p role="alert" className="hm-note hm-note-danger">
          {error}
        </p>
      )}

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={!canStart || isWorking}
          className="hm-btn hm-btn-primary"
        >
          {isWorking ? 'Hazırlanıyor...' : isBilingual ? 'Önizle' : 'Hizala'}
        </button>
        <button type="button" onClick={onCancel} className="hm-btn">
          Vazgeç
        </button>
      </div>
    </form>
  );
}
