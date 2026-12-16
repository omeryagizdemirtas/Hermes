import { useState } from 'react';
import { ListChecks, Plus, Trash2 } from 'lucide-react';
import type { QaChecklistRule, Severity } from '../types/qa';

interface QaChecklistEditorProps {
  globalRules: QaChecklistRule[];
  projectRules: QaChecklistRule[];
  activeProjectName: string;
  onSaveGlobalRules: (rules: QaChecklistRule[]) => void;
  onSaveProjectRules: (rules: QaChecklistRule[]) => void;
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

/**
 * Inherited Personal (Global) + Project-specific Regex / Plain-Text QA
 * checklist rule editor (Xbench #17).
 */
export function QaChecklistEditor({
  globalRules,
  projectRules,
  activeProjectName,
  onSaveGlobalRules,
  onSaveProjectRules,
  onNotify,
}: QaChecklistEditorProps) {
  const [scope, setScope] = useState<'global' | 'project'>('global');
  const [name, setName] = useState('');
  const [sourcePattern, setSourcePattern] = useState('');
  const [targetPattern, setTargetPattern] = useState('');
  const [mode, setMode] = useState<'must_not_match' | 'must_match'>(
    'must_not_match'
  );
  const [isRegex, setIsRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [severity, setSeverity] = useState<Severity>('warning');
  const [regexError, setRegexError] = useState<string | null>(null);

  const activeList = scope === 'global' ? globalRules : projectRules;
  const saveActiveList =
    scope === 'global' ? onSaveGlobalRules : onSaveProjectRules;

  const handleAddRule = () => {
    const cleanName = name.trim();
    const cleanTarget = targetPattern.trim();
    const cleanSource = sourcePattern.trim();
    if (!cleanName || !cleanTarget) {
      onNotify('Kural adı ve hedef kalıbı zorunludur.', 'error');
      return;
    }

    if (isRegex) {
      try {
        new RegExp(cleanTarget, caseSensitive ? 'u' : 'iu');
        if (cleanSource) {
          new RegExp(cleanSource, caseSensitive ? 'u' : 'iu');
        }
      } catch (err) {
        setRegexError(
          err instanceof Error
            ? `Geçersiz Regex: ${err.message}`
            : 'Geçersiz Regex kalıbı.'
        );
        return;
      }
    }

    setRegexError(null);
    const nextRule: QaChecklistRule = {
      id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      sourcePattern: cleanSource || undefined,
      targetPattern: cleanTarget,
      mode,
      isRegex,
      caseSensitive,
      severity,
      enabled: true,
      scope,
    };
    saveActiveList([nextRule, ...activeList]);
    setName('');
    setSourcePattern('');
    setTargetPattern('');
    onNotify(
      `"${cleanName}" (${scope === 'global' ? 'Genel' : 'Proje'}) kontrol listesi kuralı eklendi.`
    );
  };

  const handleToggleRule = (ruleId: string) => {
    saveActiveList(
      activeList.map((r) =>
        r.id === ruleId ? { ...r, enabled: !r.enabled } : r
      )
    );
  };

  const handleDeleteRule = (ruleId: string) => {
    saveActiveList(activeList.filter((r) => r.id !== ruleId));
    onNotify('Kontrol listesi kuralı silindi.', 'info');
  };

  return (
    <div className="rounded-card border border-line-subtle bg-subtle p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ListChecks className="h-4 w-4 text-accent-icon" />
          <span className="font-heading text-sm font-semibold text-fg">
            Kişisel / Proje Kontrol Listesi (Xbench Checklist)
          </span>
        </div>
        <span className="text-xs text-fg-subtle">
          Kalıtımlı: Genel ({globalRules.length}) + Proje ({projectRules.length})
        </span>
      </div>

      {/* Scope switcher */}
      <div className="mb-3 inline-flex rounded-control border border-line bg-surface p-0.5 text-xs">
        <button
          type="button"
          onClick={() => setScope('global')}
          className={`rounded-xs px-2.5 py-1 font-semibold transition ${
            scope === 'global'
              ? 'bg-accent-soft text-accent-fg'
              : 'text-fg-muted hover:text-fg'
          }`}
        >
          Genel Kurallar ({globalRules.length})
        </button>
        <button
          type="button"
          onClick={() => setScope('project')}
          className={`rounded-xs px-2.5 py-1 font-semibold transition ${
            scope === 'project'
              ? 'bg-accent-soft text-accent-fg'
              : 'text-fg-muted hover:text-fg'
          }`}
        >
          Proje: {activeProjectName} ({projectRules.length})
        </button>
      </div>

      {/* Add New Rule Row */}
      <div className="space-y-2 rounded-control border border-line-subtle bg-surface p-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Kural adı (örn. İngilizce 'okay' kullanma)"
            className="rounded-control border border-line bg-input px-2.5 py-1.5 text-xs text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
          />
          <input
            type="text"
            value={sourcePattern}
            onChange={(e) => {
              setSourcePattern(e.target.value);
              setRegexError(null);
            }}
            placeholder="Kaynak koşulu (opsiyonel, boşsa tüm segmentler)"
            className="rounded-control border border-line bg-input px-2.5 py-1.5 font-mono text-xs text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
          />
        </div>

        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
          <input
            type="text"
            value={targetPattern}
            onChange={(e) => {
              setTargetPattern(e.target.value);
              setRegexError(null);
            }}
            placeholder={
              isRegex
                ? 'Hedef Regex kalıbı (örn. \\bokay\\b|\\bfalan\\b)'
                : 'Hedef metin kalıbı (örn. tıklayınız)'
            }
            className="rounded-control border border-line bg-input px-2.5 py-1.5 font-mono text-xs text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none"
          />
          <select
            value={mode}
            onChange={(e) =>
              setMode(e.target.value as 'must_not_match' | 'must_match')
            }
            aria-label="Kural koşulu"
            className="rounded-control border border-line bg-input px-2 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
          >
            <option value="must_not_match" className="bg-elevated text-fg">
              Hedefte geçmemeli
            </option>
            <option value="must_match" className="bg-elevated text-fg">
              Hedefte geçmeli
            </option>
          </select>
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value as Severity)}
            aria-label="Önem düzeyi"
            className="rounded-control border border-line bg-input px-2 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
          >
            <option value="critical" className="bg-elevated text-fg">
              Kritik
            </option>
            <option value="warning" className="bg-elevated text-fg">
              Uyarı
            </option>
            <option value="suggestion" className="bg-elevated text-fg">
              Öneri
            </option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-3 text-xs text-fg-secondary">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={isRegex}
                onChange={(e) => {
                  setIsRegex(e.target.checked);
                  setRegexError(null);
                }}
                className="h-3.5 w-3.5 rounded-xs border-line accent-accent"
              />
              <span>Regex kullan</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
                className="h-3.5 w-3.5 rounded-xs border-line accent-accent"
              />
              <span>Büyük/küçük harf duyarlı</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleAddRule}
            className="inline-flex items-center gap-1 rounded-control bg-accent px-3 py-1.5 text-xs font-semibold text-on-accent transition hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Kural Ekle</span>
          </button>
        </div>

        {regexError && (
          <p className="text-xs font-medium text-danger-fg">{regexError}</p>
        )}
      </div>

      {/* Existing Rules List */}
      {activeList.length === 0 ? (
        <p className="mt-2.5 text-xs text-fg-muted">
          Bu kapsamda henüz özel kural yok. Regex veya düz metin kuralı
          ekleyerek QA çalıştırdığınızda otomatik denetlenir.
        </p>
      ) : (
        <div className="mt-2.5 divide-y divide-line-subtle overflow-hidden rounded-control border border-line-subtle bg-surface">
          {activeList.map((rule) => (
            <div
              key={rule.id}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={() => handleToggleRule(rule.id)}
                  className="mt-0.5 h-3.5 w-3.5 rounded-xs border-line accent-accent"
                />
                <span className="min-w-0">
                  <span
                    className={`font-semibold ${
                      rule.enabled ? 'text-fg' : 'text-fg-subtle line-through'
                    }`}
                  >
                    {rule.name}
                  </span>
                  <span className="ml-1.5 rounded-xs bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-fg-secondary">
                    {rule.isRegex ? 'Regex' : 'Metin'} •{' '}
                    {rule.mode === 'must_match' ? 'Geçmeli' : 'Geçmemeli'}
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-[11px] text-fg-muted">
                    {rule.sourcePattern ? `Kaynak: ${rule.sourcePattern} → ` : ''}
                    Hedef: {rule.targetPattern}
                  </span>
                </span>
              </label>

              <button
                type="button"
                onClick={() => handleDeleteRule(rule.id)}
                aria-label={`${rule.name} kuralını sil`}
                className="rounded-xs p-1 text-fg-subtle transition hover:bg-danger-soft hover:text-danger-fg"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
