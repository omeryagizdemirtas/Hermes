import { useEffect, useRef, useState } from 'react';
import { FolderKanban, Lock, Plus, X } from 'lucide-react';
import type { Project } from '../types/qa';

export interface ProjectTabsProps {
  projects: Project[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  onCreateProject: () => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onDeleteProject: (projectId: string) => void;
}

/**
 * Compact inline project tab strip embedded directly in the 42px main cockpit
 * bar. Preserves full WAI-ARIA tab semantics (`button[role="tab"]` sibling to
 * the delete button) and double-click inline rename without consuming an extra
 * vertical chrome row.
 */
export function ProjectTabs({
  projects,
  activeProjectId,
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
    <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
              className={`ui-transition group relative flex h-7 max-w-[200px] shrink-0 select-none items-center gap-1 rounded-control border px-2 text-meta ${
                isActive
                  ? 'border-line bg-subtle font-semibold text-fg'
                  : 'border-transparent bg-transparent font-medium text-fg-muted hover:bg-subtle/70 hover:text-fg'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-1.5 bottom-0 h-[2px] rounded-t-xs bg-accent"
                />
              )}

              {isEditing ? (
                <div className="flex min-w-0 items-center gap-1">
                  <FolderKanban
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isActive ? 'text-accent-icon' : 'text-fg-subtle'
                    }`}
                  />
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
                    className="w-24 rounded-xs border border-accent bg-input px-1 py-0 text-meta font-normal text-fg focus:outline-none"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectProject(project.id)}
                  onDoubleClick={() => startEditing(project)}
                  title="Yeniden adlandırmak için çift tıklayın"
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 py-0.5 text-left focus-visible:rounded-xs"
                >
                  <FolderKanban
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isActive ? 'text-accent-icon' : 'text-fg-subtle'
                    }`}
                  />
                  <span className="min-w-0 truncate">{project.name}</span>

                  {formatTag && (
                    <span className="shrink-0 font-mono text-micro font-normal text-fg-subtle">
                      .{formatTag}
                    </span>
                  )}

                  {project.localOnlyPolicy && (
                    <span
                      title="NDA: Yalnızca Yerel Mod aktif"
                      aria-label="NDA: Yalnızca Yerel Mod"
                      className="inline-flex shrink-0 items-center text-warning-icon"
                    >
                      <Lock className="h-3 w-3" aria-hidden="true" />
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteProject(project.id);
                }}
                aria-label={`${project.name} projesini sil`}
                title="Projeyi Sil"
                className={`ui-transition shrink-0 rounded-xs p-0.5 ${
                  isActive
                    ? 'text-fg-muted hover:bg-danger-soft hover:text-danger-fg'
                    : 'text-fg-subtle opacity-65 hover:bg-danger-soft hover:text-danger-fg group-hover:opacity-100'
                }`}
              >
                <X className="h-3 w-3" aria-hidden="true" />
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
        className="ui-transition inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-control text-fg-muted hover:bg-subtle-hover hover:text-fg"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
