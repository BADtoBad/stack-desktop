import { invoke } from '@tauri-apps/api/core';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { useFilterStore } from '../stores/filterStore';
import { useSearchDraftStore } from '../stores/searchDraftStore';
import { useSelectionStore } from '../stores/selectionStore';
import { useUiStore } from '../stores/uiStore';
import { DEFAULT_FILTERS } from '../types';

export type Collection = {
  id: string;
  parentId: string | null;
  name: string;
  color: string;
  icon?: string | null;
  count: number;
  directCount: number;
};
export type Dialog =
  | { mode: 'manage'; row?: Collection; parent?: string }
  | { mode: 'organize'; ids: string[] }
  | { mode: 'mcp' };
export const useStudio = create<{ dialog: Dialog | null; message: string }>()(() => ({
  dialog: null,
  message: '',
}));
export const show = (dialog: Dialog | null) => useStudio.setState({ dialog });
let timer: number;
export function notice(message: string) {
  window.clearTimeout(timer);
  useStudio.setState({ message });
  timer = window.setTimeout(() => useStudio.setState({ message: '' }), 3000);
}
export const studio = <T = unknown>(op: string, args: Record<string, unknown> = {}) =>
  invoke<T>('studio_command', { op, args });
export function useCollections() {
  return useQuery({
    queryKey: ['studio', 'collections'],
    queryFn: () => studio<{ collections: Collection[]; revision: number }>('list_collections'),
    staleTime: 30000,
  });
}
export function refresh(client: QueryClient) {
  for (const key of ['studio', 'assets', 'facets', 'tags', 'stacks', 'packs'])
    client.invalidateQueries({ queryKey: [key] });
}
export function go(
  pathPrefix: string | null = null,
  collectionId: string | null = null,
  untaggedOnly = false
) {
  window.dispatchEvent(new Event('studio:navigate'));
  document.getElementById('global-search')?.blur();
  useSelectionStore.getState().clearSelection();
  useSearchDraftStore.getState().setDraft('');
  useFilterStore.getState().setQuery('');
  useFilterStore.setState({
    filters: { ...DEFAULT_FILTERS, pathPrefix, collectionId, untaggedOnly, directOnly: false },
  });
  useUiStore.getState().setActivePage('browser');
}
export function browse(mode:'packs'|'favorites'){
  go();
  useFilterStore.setState(s=>({filters:{...s.filters,packView:mode==='packs', favoritesOnly:mode==='favorites'}}));
}
export function ancestry(rows: Collection[], id?: string | null) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const trail: Collection[] = [];
  let row = id ? byId.get(id) : undefined;
  while (row && !trail.includes(row)) {
    trail.unshift(row);
    row = row.parentId ? byId.get(row.parentId) : undefined;
  }
  return trail;
}
