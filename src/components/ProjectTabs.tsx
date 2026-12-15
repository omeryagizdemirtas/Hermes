import { useEffect, useMemo, useRef, useState } from 'react';
import { FolderKanban, Plus, X } from 'lucide-react';
import type { Project, Segment } from '../types/qa';

interface ProjectTabsProps {
  projects: Project[];
  activeProjectId: string;
  segments: Segment[];
  confirmedSegmentIds: Record<string, boolean>;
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
      <div className="flex w-full items-center gap-1.5 overflow-x-auto px-4 pt-2 sm:px-5">
        <div
          className="flex items-center gap-1"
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
                className={`group relative flex max-w-[260px] cursor-pointer select-none items-center gap-1.5 rounded-t-control border border-b-0 px-3 py-1.5 text-[13px] font-medium transition ${
                  isActive
                    ? 'border-line bg-canvas text-fg'
                    : 'border-transparent bg-transparent text-fg-muted hover:bg-subtle-hover hover:text-fg'
                }`}
              >
                {isActive && (
                  <span className="absolute inset-x-0 top-0 h-[2px] rounded-t-control bg-gradient-to-r from-accent-from to-accent-to" />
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
                    className="w-28 rounded-xs border border-accent bg-input px-1.5 py-0.5 text-[13px] text-fg focus:outline-none"
                  />
                ) : (
                  <span className="truncate">{project.name}</span>
                )}

                {formatTag && !isEditing && (
                  <span
                    className={`shrink-0 rounded-xs px-1 py-0.5 font-mono text-[11px] font-medium leading-none ${
                      isActive
                        ? 'bg-accent-soft text-accent-fg'
                        : 'bg-muted text-fg-muted'
                    }`}
                  >
                    .{formatTag}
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
                  className={`ml-0.5 rounded-xs p-0.5 transition ${
                    isActive
                      ? 'text-fg-muted hover:bg-danger-soft hover:text-danger-fg'
                      : 'text-fg-subtle opacity-70 hover:bg-danger-soft hover:text-danger-fg group-hover:opacity-100'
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
          className="mb-1 ml-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control border border-line bg-surface text-fg-secondary transition hover:border-accent-border hover:bg-accent-soft hover:text-accent-fg"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        {/* Compact Single-Line Progress Summary */}
        {progress.totalSegments > 0 && (
          <div
            className="ml-auto hidden shrink-0 items-center gap-2 pb-1 text-xs tabular-nums text-fg-muted md:flex"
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
              •
            </span>
            <span className="font-medium text-fg-secondary">
              {progress.confirmedCount}/{progress.totalSegments}
            </span>
            <span className="text-fg-subtle" aria-hidden="true">
              •
            </span>
            <span>
              {progress.sourceWords}→{progress.targetWords} kelime
            </span>
          </div>
        )}
      </div>

      {/* Slim 2px Inline Progress Line (replaces separate ProgressBar card) */}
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
            className={`h-full transition-all duration-300 ${
              progress.percentage === 100
                ? 'bg-success-bar'
                : 'bg-gradient-to-r from-progress-from via-progress-via to-progress-to'
            }`}
            style={{ width: `${progress.percentage}%` }}
          />
        )}
      </div>
    </div>
  );
}
