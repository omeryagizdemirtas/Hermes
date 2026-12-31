import { useEffect, useRef, useState } from 'react';
import { Lock, Plus, X } from 'lucide-react';
import type { Project } from '../types/qa';
import { hasSeveralFiles, onlyFileInfo, projectFiles } from '../utils/projectFiles';

export interface ProjectTabsProps {
  projects: Project[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  onCreateProject: () => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onDeleteProject: (projectId: string) => void;
}

/**
 * Compact inline project tab strip embedded directly in the 40px main cockpit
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
    <div className="flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <div
        className="flex h-full items-center gap-0.5"
        role="tablist"
        aria-label="Projeler"
      >
        {projects.map((project) => {
          const isActive = project.id === activeProjectId;
          const isEditing = editingId === project.id;
          const format = onlyFileInfo(project)?.format;
          const fileTag = hasSeveralFiles(project)
            ? `${projectFiles(project).length} dosya`
            : format && `.${format}`;

          return (
            <div
              key={project.id}
              className={`ui-transition group relative flex h-7 max-w-[210px] shrink-0 select-none items-center gap-0.5 rounded-control pl-2.5 pr-1 text-ui ${
                isActive
                  ? 'bg-muted font-medium text-fg'
                  : 'text-fg-muted hover:bg-subtle-hover hover:text-fg'
              }`}
            >
              {isEditing ? (
                <div className="flex min-w-0 items-center gap-1">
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
                    className="h-5 w-28 rounded-xs border border-accent-icon bg-input px-1 text-ui text-fg focus:outline-none"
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
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-0.5 text-left focus-visible:rounded-xs"
                >
                  <span className="min-w-0 truncate">{project.name}</span>

                  {fileTag && (
                    <span className="shrink-0 text-meta font-normal text-fg-subtle">
                      {fileTag}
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
                className={`ui-transition inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-xs text-fg-subtle hover:bg-danger-soft hover:text-danger-fg focus-visible:opacity-100 group-hover:opacity-100 ${
                  isActive ? '' : 'opacity-0'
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
        className="hm-btn hm-btn-icon hm-btn-sm"
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}
