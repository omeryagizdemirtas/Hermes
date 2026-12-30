import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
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
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="hm-section-title">
            Kişisel / proje kontrol listesi (Xbench Checklist)
          </h3>
        </div>
        <span className="text-meta tabular-nums text-fg-muted">
          Kalıtımlı: Genel ({globalRules.length}) + Proje ({projectRules.length})
        </span>
      </div>

      {/* Connected Scope Switcher */}
      <div className="hm-seg max-w-full" role="group" aria-label="Kural kapsamı">
        <button
          type="button"
          onClick={() => setScope('global')}
          aria-pressed={scope === 'global'}
          className="tabular-nums"
        >
          Genel Kurallar ({globalRules.length})
        </button>
        <button
          type="button"
          onClick={() => setScope('project')}
          aria-pressed={scope === 'project'}
          className="tabular-nums"
        >
          Proje: {activeProjectName} ({projectRules.length})
        </button>
      </div>

      {/* Add New Rule Row */}
      <div className="space-y-2.5">
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Kural adı (örn. İngilizce 'okay' kullanma)"
            className="hm-field"
          />
          <input
            type="text"
            value={sourcePattern}
            onChange={(e) => {
              setSourcePattern(e.target.value);
              setRegexError(null);
            }}
            placeholder="Kaynak koşulu (opsiyonel, boşsa tüm segmentler)"
            className="hm-field font-mono"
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
            className="hm-field font-mono"
          />
          <select
            value={mode}
            onChange={(e) =>
              setMode(e.target.value as 'must_not_match' | 'must_match')
            }
            aria-label="Kural koşulu"
            className="hm-field"
          >
            <option value="must_not_match">
              Hedefte geçmemeli
            </option>
            <option value="must_match">
              Hedefte geçmeli
            </option>
          </select>
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value as Severity)}
            aria-label="Önem düzeyi"
            className="hm-field"
          >
            <option value="critical">
              Kritik
            </option>
            <option value="warning">
              Uyarı
            </option>
            <option value="suggestion">
              Öneri
            </option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-4 text-meta text-fg-secondary">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={isRegex}
                onChange={(e) => {
                  setIsRegex(e.target.checked);
                  setRegexError(null);
                }}
                className="hm-check"
              />
              <span>Regex kullan</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
                className="hm-check"
              />
              <span>Büyük/küçük harf duyarlı</span>
            </label>
          </div>

          <button
            type="button"
            onClick={handleAddRule}
            className="hm-btn hm-btn-tonal"
          >
            <Plus aria-hidden="true" />
            <span>Kural Ekle</span>
          </button>
        </div>

        {regexError && (
          <p className="text-meta font-medium text-danger-fg">{regexError}</p>
        )}
      </div>

      {/* Existing Rules List */}
      {activeList.length === 0 ? (
        <p className="text-meta text-fg-muted">
          Bu kapsamda henüz özel kural yok. Regex veya düz metin kuralı
          ekleyerek QA çalıştırdığınızda otomatik denetlenir.
        </p>
      ) : (
        <div className="divide-y divide-line-subtle">
          {activeList.map((rule) => (
            <div
              key={rule.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-meta"
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={() => handleToggleRule(rule.id)}
                  className="hm-check mt-0.5"
                />
                <span className="min-w-0">
                  <span
                    className={`text-ui font-medium ${
                      rule.enabled ? 'text-fg' : 'text-fg-subtle line-through'
                    }`}
                  >
                    {rule.name}
                  </span>
                  <span className="ml-2 text-meta text-fg-muted">
                    {rule.isRegex ? 'Regex' : 'Metin'} ·{' '}
                    {rule.mode === 'must_match' ? 'Geçmeli' : 'Geçmemeli'}
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-meta text-fg-muted">
                    {rule.sourcePattern ? `Kaynak: ${rule.sourcePattern} → ` : ''}
                    Hedef: {rule.targetPattern}
                  </span>
                </span>
              </label>

              <button
                type="button"
                onClick={() => handleDeleteRule(rule.id)}
                aria-label={`${rule.name} kuralını sil`}
                className="hm-btn hm-btn-icon hm-btn-sm hover:bg-danger-soft hover:text-danger-fg"
              >
                <Trash2 aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
