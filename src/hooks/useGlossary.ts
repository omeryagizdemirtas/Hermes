import { useCallback, useMemo, useState } from 'react';
import type { GlossaryTerm, LanguageCode, Project, Termbase } from '../types/qa';
import { getLangIso } from '../utils/projectModel';
import {
  exportGlossaryAsCsv,
  exportGlossaryAsTbx,
  parseGlossaryCsv,
  parseGlossaryTbx,
} from '../utils/tbxUtils';
import { addToList, hasPair, linkedTermbases, newTermId } from '../utils/termbases';
import { normalizeForSearch } from '../utils/textNorm';
import { moveUp } from '../utils/tmMemories';
import type { NotifyFn } from './useAppSettings';
import type { TermbasesApi } from './useTermbases';

/** The terms kept in the project itself, next to the IDs of shared termbases. */
export const PROJECT_LIST = 'project';

export interface TermList {
  id: string;
  name: string;
}

interface UseGlossaryOptions {
  projects: Project[];
  activeProject: Project;
  /** The project's own terms, without those of linked termbases. */
  projectTerms: GlossaryTerm[];
  updateProjectTerms: (updater: (terms: GlossaryTerm[]) => GlossaryTerm[]) => void;
  updateActiveProject: (updater: (project: Project) => Project) => void;
  termbasesApi: TermbasesApi;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  showToast: NotifyFn;
}

/** Editing the project's own terms and shared termbases, and linking the latter. */
export function useGlossary({
  projects,
  activeProject,
  projectTerms,
  updateProjectTerms,
  updateActiveProject,
  termbasesApi,
  sourceLang,
  targetLang,
  showToast,
}: UseGlossaryOptions) {
  const { termbases, addTermbase, updateTermbase, removeTermbase } = termbasesApi;
  const [selectedId, setSelectedId] = useState(PROJECT_LIST);
  const selected = termbases.find((t) => t.id === selectedId) ?? null;
  const listId = selected?.id ?? PROJECT_LIST;
  const terms = selected?.terms ?? projectTerms;
  const listSource = selected?.sourceLang ?? sourceLang;
  const listTarget = selected?.targetLang ?? targetLang;

  const linked = useMemo(
    () => linkedTermbases(activeProject.termbaseIds, termbases, sourceLang, targetLang),
    [activeProject.termbaseIds, termbases, sourceLang, targetLang]
  );
  /** Where a term may be added from the editor. */
  const editableLists = useMemo<TermList[]>(
    () => [
      { id: PROJECT_LIST, name: 'Bu proje' },
      ...linked.map(({ id, name }) => ({ id, name })),
    ],
    [linked]
  );

  const updateList = useCallback(
    (
      id: string,
      updater: (list: GlossaryTerm[]) => GlossaryTerm[]
    ): Promise<boolean> => {
      if (id !== PROJECT_LIST) {
        return updateTermbase(id, (t) => ({ ...t, terms: updater(t.terms) }));
      }
      updateProjectTerms(updater);
      return Promise.resolve(true);
    },
    [updateTermbase, updateProjectTerms]
  );

  const addTerm = useCallback(
    async (term: Omit<GlossaryTerm, 'id'>, toId: string) => {
      const ok = await updateList(toId, (list) => [{ ...term, id: newTermId() }, ...list]);
      if (!ok) return;
      showToast(
        term.forbidden
          ? `Yasaklı terim eklendi: "${term.target}"`
          : `Terim eklendi: "${term.source}" → "${term.target}"`
      );
    },
    [updateList, showToast]
  );

  const editTerm = useCallback(
    (id: string, patch: Partial<Omit<GlossaryTerm, 'id'>>) =>
      void updateList(listId, (list) =>
        list.map((t) => (t.id === id ? { ...t, ...patch } : t))
      ),
    [updateList, listId]
  );

  const deleteTerms = useCallback(
    (ids: readonly string[]) => {
      const gone = new Set(ids);
      void updateList(listId, (list) => list.filter((t) => !gone.has(t.id)));
    },
    [updateList, listId]
  );

  const addMany = useCallback(
    async (incoming: GlossaryTerm[], from: string) => {
      const fresh = incoming.map((t) => ({ ...t, id: newTermId() }));
      if (await updateList(listId, (list) => [...fresh, ...list])) {
        showToast(`${fresh.length} terim ${from} eklendi.`);
      }
    },
    [updateList, listId, showToast]
  );

  const importFile = useCallback(
    async (file: File, format: 'csv' | 'tbx') => {
      const label = format.toUpperCase();
      try {
        const text = await file.text();
        const parsed =
          format === 'csv'
            ? parseGlossaryCsv(text)
            : parseGlossaryTbx(text, getLangIso(listSource));
        if (parsed.length === 0) {
          showToast(`${label} dosyasında geçerli bir terim bulunamadı.`, 'error');
          return;
        }
        await addMany(parsed, `${label} dosyasından`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : `${label} dosyası içe aktarılamadı.`,
          'error'
        );
      }
    },
    [addMany, listSource, showToast]
  );

  const exportFile = useCallback(
    async (format: 'csv' | 'tbx') => {
      const name = selected?.name ?? activeProject.name;
      try {
        const res =
          format === 'csv'
            ? await exportGlossaryAsCsv(name, terms)
            : await exportGlossaryAsTbx(
                name,
                terms,
                getLangIso(listSource),
                getLangIso(listTarget)
              );
        if (res.saved) showToast(`${terms.length} terim (.${format}) olarak dışa aktarıldı.`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Terimce dışa aktarılamadı.',
          'error'
        );
      }
    },
    [selected?.name, activeProject.name, terms, listSource, listTarget, showToast]
  );

  /** Added to the other list first, so a failed write never loses a term. */
  const moveTerms = useCallback(
    async (ids: readonly string[], toId: string) => {
      const picked = new Set(ids);
      const moving = terms.filter((t) => picked.has(t.id));
      const target = termbases.find((t) => t.id === toId);
      const targetTerms = toId === PROJECT_LIST ? projectTerms : target?.terms;
      if (!targetTerms || moving.length === 0) return;
      const { rejected } = addToList(targetTerms, moving, listSource, listTarget);
      const ok = await updateList(
        toId,
        (list) => addToList(list, moving, listSource, listTarget).terms
      );
      if (!ok) return;
      const staying = new Set(rejected.map((t) => t.id));
      await updateList(listId, (list) =>
        list.filter((t) => !picked.has(t.id) || staying.has(t.id))
      );
      const moved = moving.length - rejected.length;
      showToast(
        rejected.length > 0
          ? `${moved} terim taşındı. ${rejected.length} terim yerinde kaldı: hedefte yasaklı/onaylı durumu farklı.`
          : `${moved} terim taşındı.`,
        rejected.length > 0 ? 'info' : undefined
      );
    },
    [terms, termbases, projectTerms, listId, listSource, listTarget, updateList, showToast]
  );

  const setLinked = useCallback(
    (id: string, isLinked: boolean) =>
      updateActiveProject((p) => {
        const others = (p.termbaseIds ?? []).filter((x) => x !== id);
        return { ...p, termbaseIds: isLinked ? [...others, id] : others };
      }),
    [updateActiveProject]
  );

  const raiseLinked = useCallback(
    (id: string) => {
      const visible = linked.map((t) => t.id);
      updateActiveProject((p) => ({
        ...p,
        // Links that do not fit the current languages keep their place at the end
        termbaseIds: [
          ...moveUp(visible, id),
          ...(p.termbaseIds ?? []).filter((x) => !visible.includes(x)),
        ],
      }));
    },
    [linked, updateActiveProject]
  );

  const checkName = useCallback(
    (raw: string, ownId?: string): string | null => {
      const name = raw.trim().replace(/\s+/g, ' ');
      const wanted = normalizeForSearch(name, 'tr');
      const isTaken = termbases.some(
        (t) => t.id !== ownId && normalizeForSearch(t.name, 'tr') === wanted
      );
      if (!name || isTaken) {
        showToast(
          name ? `“${name}” adında bir terimce zaten var.` : 'Terimceye bir ad verin.',
          'error'
        );
        return null;
      }
      return name;
    },
    [termbases, showToast]
  );

  /** A new termbase takes the project's languages and is linked to it. */
  const createTermbase = useCallback(
    async (rawName: string) => {
      const name = checkName(rawName);
      if (!name) return false;
      const termbase: Termbase = {
        id: `tb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        sourceLang,
        targetLang,
        terms: [],
      };
      if (!(await addTermbase(termbase))) return false;
      setLinked(termbase.id, true);
      setSelectedId(termbase.id);
      showToast(`“${name}” oluşturuldu ve bu projeye bağlandı.`);
      return true;
    },
    [checkName, sourceLang, targetLang, addTermbase, setLinked, showToast]
  );

  const renameTermbase = useCallback(
    async (id: string, rawName: string) => {
      const name = checkName(rawName, id);
      return name !== null && updateTermbase(id, (t) => ({ ...t, name }));
    },
    [checkName, updateTermbase]
  );

  const deleteTermbase = useCallback(
    async (id: string) => {
      if (await removeTermbase(id)) showToast('Terimce silindi.');
    },
    [removeTermbase, showToast]
  );

  const projectsLinkedTo = useCallback(
    (id: string) => projects.filter((p) => p.termbaseIds?.includes(id)).map((p) => p.name),
    [projects]
  );

  const moveTargets: TermList[] = [
    // The project's own terms have its languages
    ...(selected && hasPair(selected, sourceLang, targetLang)
      ? [{ id: PROJECT_LIST, name: 'Bu proje' }]
      : []),
    ...termbases.filter((t) => t.id !== listId && hasPair(t, listSource, listTarget)),
  ];

  return {
    termbases,
    linked,
    editableLists,
    listId,
    selected,
    select: setSelectedId,
    terms,
    projectTermCount: projectTerms.length,
    fitsProject: (t: Termbase) => hasPair(t, sourceLang, targetLang),
    moveTargets,
    addTerm,
    editTerm,
    deleteTerms,
    addMany,
    importFile,
    exportFile,
    moveTerms,
    setLinked,
    raiseLinked,
    createTermbase,
    renameTermbase,
    deleteTermbase,
    projectsLinkedTo,
  };
}

export type GlossaryApi = ReturnType<typeof useGlossary>;
