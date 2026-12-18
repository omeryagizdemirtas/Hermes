import { useEffect, useMemo, useRef, useState } from 'react';
import { FolderKanban, Keyboard, Lock, Plus, X } from 'lucide-react';
import type { Project, Segment } from '../types/qa';
import {
  getShortcutProfileMeta,
  type ShortcutProfileId,
} from '../utils/shortcutProfiles';

interface ProjectTabsProps {
  projects: Project[];
  activeProjectId: string;
  segments: Segment[];
  confirmedSegmentIds: Record<string, boolean>;
  localOnlyPolicy?: boolean;
  onToggleLocalOnlyPolicy?: () => void;
  shortcutProfileId?: ShortcutProfileId;
  hasCustomShortcuts?: boolean;
  hasShortcutConflicts?: boolean;
  onOpenShortcutSettings?: () => void;
  onSelectProject: (projectId: string) => void;
  onCreateProject: () => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onDeleteProject: (projectId: string) => void;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function ProjectTabs({
  projects,
  activeProjectId,
  segments,
  confirmedSegmentIds,
  localOnlyPolicy = false,
  onToggleLocalOnlyPolicy,
  shortcutProfileId = 'hermes',
  hasCustomShortcuts = false,
  hasShortcutConflicts = false,
  onOpenShortcutSettings,
  onSelectProject,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
}: ProjectTabsProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  const progress = useMemo(() => {
    const totalSegments = segments.length;
    let confirmedCount = 0;
    let sourceWords = 0;
    let targetWords = 0;

    for (const s of segments) {
      if (confirmedSegmentIds[s.id]) confirmedCount++;
      sourceWords += countWords(s.source);
      targetWords += countWords(s.target);
    }

    const percentage =
      totalSegments > 0
        ? Math.round((confirmedCount / totalSegments) * 100)
        : 0;

    return {
      totalSegments,
      confirmedCount,
      percentage,
      sourceWords,
      targetWords,
    };
  }, [segments, confirmedSegmentIds]);

  const startEditing = (project: Project) => {
    setEditingId(project.id);
    setDraftName(project.name);
  };

  const commitRename = () => {
    if (!editingId) return;
    const trimmed = draftName.trim();
    if (trimmed) {
      onRenameProject(editingId, trimmed);
    }
    setEditingId(null);
  };

  const cancelRename = () => {
    setEditingId(null);
  };

  return (
    <div className="bg-subtle">
      <div className="flex h-10 w-full items-stretch gap-1 overflow-x-auto px-3 sm:px-4">
        <div
          className="flex items-stretch gap-0.5 pt-1"
          role="tablist"
          aria-label="Projeler"
        >
          {projects.map((project) => {
            const isActive = project.id === activeProjectId;
            const isEditing = editingId === project.id;
            const formatTag = project.importedFile?.format;

            return (
              <div
                key={project.id}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                onClick={() => {
                  if (!isEditing) onSelectProject(project.id);
                }}
                onKeyDown={(e) => {
                  if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectProject(project.id);
                  }
                }}
                onDoubleClick={() => startEditing(project)}
                title="Yeniden adlandırmak için çift tıklayın"
                className={`ui-transition group relative flex max-w-[260px] cursor-pointer select-none items-center gap-1.5 rounded-t-control border border-b-0 px-3 text-[13px] ${
                  isActive
                    ? 'border-line-subtle bg-surface font-semibold text-fg'
                    : 'border-transparent bg-transparent font-medium text-fg-muted hover:bg-subtle-hover hover:text-fg'
                }`}
              >
                {isActive && (
                  <span className="absolute inset-x-0 top-0 h-[2px] rounded-t-control bg-accent" />
                )}

                <FolderKanban
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-accent-icon' : 'text-fg-subtle'
                  }`}
                />

                {isEditing ? (
                  <input
                    ref={inputRef}
                    type="text"
                    aria-label="Proje adını düzenle"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitRename}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    className="w-28 rounded-xs border border-accent bg-input px-1.5 py-0.5 text-[13px] font-normal text-fg focus:outline-none"
                  />
                ) : (
                  <span className="truncate">{project.name}</span>
                )}

                {formatTag && !isEditing && (
                  <span className="shrink-0 text-[13px] font-normal text-fg-subtle">
                    .{formatTag}
                  </span>
                )}

                {project.localOnlyPolicy && !isEditing && (
                  <span
                    title="NDA: Yalnızca Yerel Mod aktif"
                    aria-label="NDA: Yalnızca Yerel Mod"
                    className="inline-flex shrink-0 items-center text-warning-icon"
                  >
                    <Lock className="h-3 w-3" />
                  </span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteProject(project.id);
                  }}
                  aria-label={`${project.name} projesini sil`}
                  title="Projeyi Sil"
                  className={`ui-transition ml-0.5 rounded-xs p-0.5 ${
                    isActive
                      ? 'text-fg-muted hover:bg-danger-soft hover:text-danger-fg'
                      : 'text-fg-subtle opacity-65 hover:bg-danger-soft hover:text-danger-fg group-hover:opacity-100'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onCreateProject}
          aria-label="Yeni proje oluştur"
          title="Yeni Proje Oluştur"
          className="ui-transition my-auto ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-fg-muted hover:bg-subtle-hover hover:text-fg"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        {/* Right-side: Quiet Shortcut Profile, Project NDA Toggle & Inline Progress Summary */}
        <div className="ml-auto flex shrink-0 items-center gap-3 pl-3">
          {onOpenShortcutSettings && (
            <button
              type="button"
              onClick={onOpenShortcutSettings}
              title={`Aktif klavye kısayol profili: ${getShortcutProfileMeta(shortcutProfileId).shortName}${
                hasCustomShortcuts ? ' (özelleştirilmiş)' : ''
              }${
                hasShortcutConflicts ? ' — çakışma var' : ''
              }. Değiştirmek veya düzenlemek için tıklayın.`}
              className="ui-transition hidden items-center gap-1.5 rounded-control px-2 py-1 text-[13px] font-medium text-fg-muted hover:bg-subtle-hover hover:text-fg sm:inline-flex"
            >
              <Keyboard className="h-3.5 w-3.5 text-fg-subtle" />
              <span>{getShortcutProfileMeta(shortcutProfileId).shortName}</span>
              {hasShortcutConflicts ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-danger-icon"
                  aria-label="Kısayol çakışması"
                />
              ) : hasCustomShortcuts ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-accent"
                  aria-label="Özelleştirilmiş kısayollar"
                />
              ) : null}
            </button>
          )}

          {onToggleLocalOnlyPolicy && (
            <button
              type="button"
              onClick={onToggleLocalOnlyPolicy}
              aria-pressed={localOnlyPolicy}
              title={
                localOnlyPolicy
                  ? 'NDA / Yalnızca Yerel Mod aktif — bulut AI çağrıları engellenir. Kapatmak için tıklayın.'
                  : 'Bu proje için NDA / Yalnızca Yerel Mod kilidini aç (bulut AI isteklerini engeller)'
              }
              className={`ui-transition inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-[13px] font-medium ${
                localOnlyPolicy
                  ? 'bg-warning-soft text-warning-fg hover:bg-warning-soft-hover'
                  : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
              }`}
            >
              <Lock
                className={`h-3.5 w-3.5 ${
                  localOnlyPolicy ? 'text-warning-icon' : 'text-fg-subtle'
                }`}
              />
              <span>{localOnlyPolicy ? 'NDA: Yerel' : 'NDA Modu'}</span>
            </button>
          )}

          {progress.totalSegments > 0 && (
            <div
              className="hidden shrink-0 items-center gap-2 border-l border-line-subtle pl-3 text-[13px] tabular-nums text-fg-muted md:flex"
              aria-label="Çeviri ilerleme özeti"
            >
              <span
                className={`font-semibold ${
                  progress.percentage === 100
                    ? 'text-success-fg'
                    : 'text-accent-fg'
                }`}
              >
                %{progress.percentage}
              </span>
              <span className="text-fg-subtle" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-fg-secondary">
                {progress.confirmedCount}/{progress.totalSegments}
              </span>
              <span className="hidden text-fg-subtle lg:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden lg:inline">
                {progress.sourceWords}→{progress.targetWords} kelime
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Slim 2px Progress Hairline */}
      <div
        className="h-[2px] w-full bg-line-subtle"
        role="progressbar"
        aria-valuenow={progress.percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Çeviri tamamlanma yüzdesi"
      >
        {progress.totalSegments > 0 && progress.percentage > 0 && (
          <div
            className={`ui-bar-transition h-full ${
              progress.percentage === 100 ? 'bg-success-bar' : 'bg-accent'
            }`}
            style={{ width: `${progress.percentage}%` }}
          />
        )}
      </div>
    </div>
  );
}
