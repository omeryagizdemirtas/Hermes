import { useState, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  validateUrlTemplate,
  type WebLookupSettings,
  type WebSource,
} from '../utils/webLookup';

interface WebSourcesEditorProps {
  settings: WebLookupSettings;
  shortcut: string;
  onSave: (settings: WebLookupSettings) => void;
}

/** Which online dictionaries are searched, and in what order. */
export function WebSourcesEditor({
  settings,
  shortcut,
  onSave,
}: WebSourcesEditorProps) {
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { sources } = settings;

  const saveSources = (next: WebSource[]) =>
    onSave({ ...settings, sources: next });

  const move = (index: number, step: -1 | 1) => {
    const next = [...sources];
    [next[index], next[index + step]] = [next[index + step], next[index]];
    saveSources(next);
  };

  const handleAdd = () => {
    const problem = name.trim()
      ? validateUrlTemplate(template)
      : 'Kaynağa bir ad verin.';
    setError(problem);
    if (problem) return;
    saveSources([
      ...sources,
      {
        id: `custom-${Date.now().toString(36)}`,
        name: name.trim(),
        urlTemplate: template.trim(),
        enabled: true,
        isCustom: true,
      },
    ]);
    setName('');
    setTemplate('');
  };

  // This panel sits inside the settings form, where Enter would save everything
  const addOnEnter = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    handleAdd();
  };

  return (
    <div>
      <h3 className="hm-section-title">Web sözlükleri</h3>
      <p className="mb-2 mt-0.5 text-meta leading-relaxed text-fg-muted">
        {shortcut ? (
          <>
            <code>{shortcut}</code> seçili metni veya imleçteki kelimeyi bu
            sitelerde arar.{' '}
          </>
        ) : null}
        NDA modu açık projelerde arama yapılmaz. Değişiklikler anında uygulanır.
      </p>

      <ul aria-label="Web sözlüğü kaynakları" className="divide-y divide-line-subtle">
        {sources.map((source, i) => (
          <li key={source.id} className="flex items-center gap-2 py-1.5">
            <button
              type="button"
              role="switch"
              aria-checked={source.enabled}
              aria-label={source.name}
              onClick={() =>
                saveSources(
                  sources.map((s) =>
                    s.id === source.id ? { ...s, enabled: !s.enabled } : s
                  )
                )
              }
              className="hm-switch shrink-0"
            >
              <span />
            </button>
            <div className="min-w-0 flex-1">
              <span className="block truncate text-ui text-fg">{source.name}</span>
              <span
                className="block truncate font-mono text-meta text-fg-muted"
                title={source.urlTemplate}
              >
                {source.urlTemplate}
              </span>
            </div>
            <button
              type="button"
              disabled={i === 0}
              onClick={() => move(i, -1)}
              aria-label={`${source.name}: yukarı taşı`}
              className="hm-btn hm-btn-icon"
            >
              <ArrowUp aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={i === sources.length - 1}
              onClick={() => move(i, 1)}
              aria-label={`${source.name}: aşağı taşı`}
              className="hm-btn hm-btn-icon"
            >
              <ArrowDown aria-hidden="true" />
            </button>
            {source.isCustom ? (
              <button
                type="button"
                onClick={() => saveSources(sources.filter((s) => s.id !== source.id))}
                aria-label={`${source.name}: sil`}
                className="hm-btn hm-btn-icon"
              >
                <Trash2 aria-hidden="true" />
              </button>
            ) : (
              <span className="w-7 shrink-0" />
            )}
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-wrap items-start gap-1.5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={addOnEnter}
          aria-label="Yeni kaynağın adı"
          placeholder="Ad"
          autoComplete="off"
          className="hm-field w-36"
        />
        <input
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          onKeyDown={addOnEnter}
          aria-label="Yeni kaynağın adresi"
          aria-invalid={error ? true : undefined}
          placeholder="https://ornek.com/ara?q={query}"
          spellCheck={false}
          autoComplete="off"
          className="hm-field min-w-48 flex-1 font-mono"
        />
        <button
          type="button"
          onClick={handleAdd}
          disabled={!name.trim() && !template.trim()}
          className="hm-btn hm-btn-tonal hm-btn-lg"
        >
          <Plus aria-hidden="true" />
          Ekle
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-meta text-danger-fg">
          {error}
        </p>
      ) : (
        <p className="mt-1 text-meta text-fg-muted">
          <code>{'{source}'}</code> ve <code>{'{target}'}</code> dil kodlarıyla
          (en, tr) değiştirilir.
        </p>
      )}

      <div className="mt-4 flex items-center justify-between gap-4">
        <div>
          <span className="text-ui font-semibold text-fg">
            Seçici göstermeden hepsini aç
          </span>
          <p className="mt-0.5 text-meta leading-relaxed text-fg-muted">
            Kısayola basınca dil çiftine uyan tüm kaynaklar hemen açılır.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.openAllDirectly}
          aria-label="Seçici göstermeden hepsini aç"
          onClick={() =>
            onSave({ ...settings, openAllDirectly: !settings.openAllDirectly })
          }
          className="hm-switch shrink-0"
        >
          <span />
        </button>
      </div>
    </div>
  );
}
