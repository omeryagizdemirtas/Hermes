import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';

interface SpellDictionaryEditorProps {
  personalWords: string[];
  projectWords: string[];
  activeProjectName: string;
  onSavePersonalWords: (words: string[]) => void;
  onSaveProjectWords: (words: string[]) => void;
}

/** Personal and project word lists that the spelling check accepts. */
export function SpellDictionaryEditor({
  personalWords,
  projectWords,
  activeProjectName,
  onSavePersonalWords,
  onSaveProjectWords,
}: SpellDictionaryEditorProps) {
  return (
    <div>
      <h3 className="hm-section-title">Yazım denetimi sözlükleri</h3>
      <p className="mb-3 mt-0.5 text-meta leading-relaxed text-fg-muted">
        Buradaki kelimeler ekleriyle birlikte doğru kabul edilir. Değişiklikler
        anında uygulanır.
      </p>
      <div className="grid gap-5 sm:grid-cols-2">
        <WordList
          title="Kişisel sözlük"
          hint="Tüm projelerde geçerli"
          words={personalWords}
          onSave={onSavePersonalWords}
        />
        <WordList
          title="Proje sözlüğü"
          hint={activeProjectName}
          words={projectWords}
          onSave={onSaveProjectWords}
        />
      </div>
    </div>
  );
}

function WordList({
  title,
  hint,
  words,
  onSave,
}: {
  title: string;
  hint: string;
  words: string[];
  onSave: (words: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const inputId = useId();

  const handleAdd = () => {
    const added = draft.split(/[\s,;]+/).filter((w) => /\p{L}/u.test(w));
    if (added.length > 0) onSave([...new Set([...words, ...added])]);
    setDraft('');
  };

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="hm-label">
        {title}{' '}
        <span className="font-normal text-fg-subtle">
          · {hint} · {words.length} kelime
        </span>
      </label>
      {/* Not a form: this sits inside the settings form */}
      <div className="flex gap-1.5">
        <input
          id={inputId}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            handleAdd();
          }}
          placeholder="Kelime ekleyin"
          spellCheck={false}
          autoComplete="off"
          className="hm-field min-w-0 flex-1"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!draft.trim()}
          aria-label={`${title}: kelimeyi ekle`}
          className="hm-btn hm-btn-tonal hm-btn-lg"
        >
          <Plus aria-hidden="true" />
          Ekle
        </button>
      </div>
      {words.length > 0 && (
        <ul
          aria-label={title}
          className="mt-2 flex max-h-40 flex-wrap gap-1 overflow-y-auto"
        >
          {[...words]
            .sort((a, b) => a.localeCompare(b, 'tr'))
            .map((word) => (
              <li
                key={word}
                className="flex max-w-full items-center rounded-control bg-muted pl-2 text-ui text-fg"
              >
                <span className="truncate">{word}</span>
                <button
                  type="button"
                  onClick={() => onSave(words.filter((w) => w !== word))}
                  aria-label={`"${word}" kelimesini kaldır`}
                  className="hm-btn hm-btn-icon hm-btn-sm"
                >
                  <X aria-hidden="true" />
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
