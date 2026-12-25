import { tr } from '../../studio/i18n';
import { useState, useRef, useEffect } from 'react';
import { show } from '../../studio/api';
import { useQueryClient } from '@tanstack/react-query';
import {
  CloseCircle,
  Add,
  Trash,
  Heart,
  HeartAdd,
  TickCircle,
} from '../ui/icons';
import { useShallow } from 'zustand/react/shallow';
import { useSelectionStore } from '../../stores/selectionStore';
import { assetService } from '../../services/assetService';
import { assetQueryKeys } from '../../hooks/useAssets';
import { useAssets } from '../../hooks/useAssets';
import type { Asset } from '../../types';

// ── Presets ────────────────────────────────────────────────────────────────
const INSTRUMENT_PRESETS = [
  'Drums', 'Bass', 'Keys', 'Guitar', 'Synth', 'Vocals',
  'FX', 'Strings', 'Brass', 'Percussion', 'Pad', 'Lead', 'Pluck', 'Arp',
];
const SUBTYPE_PRESETS = [
  'Loop', 'One-shot', 'Fill', 'Break', 'Riser', 'Downlifter',
  'Transition', 'Texture', 'Atmosphere', 'Hit', 'Stab', 'Chord', 'Melody', 'Groove',
];

interface BulkEditPanelProps {
  onClose: () => void;
}

export function BulkEditPanel({ onClose }: BulkEditPanelProps) {
  const { selectedIds, clearSelection } = useSelectionStore(
    useShallow((s) => ({
      selectedIds: s.selectedIds,
      clearSelection: s.clearSelection,
    })),
  );
  const qc = useQueryClient();

  // Fetch the current page's assets the same way the grid does
  const { data } = useAssets();
  const assets: Asset[] = data?.assets ?? [];

  const [working, setWorking] = useState(false);

  // Auto-clear selection when there are no results at all
  // (filter change, library cleared, etc.)
  useEffect(() => {
    if (data && data.total === 0) {
      clearSelection();
      onClose();
    }
  }, [data, clearSelection, onClose]);
  const [toast, setToast] = useState<string | null>(null);

  // Type section state
  const [instrument, setInstrument] = useState('');
  const [subtype, setSubtype] = useState('');

  // Tag section state
  const [tagInput, setTagInput] = useState('');
  const tagInputRef = useRef<HTMLInputElement>(null);

  const count = selectedIds.size;
  const selectedAssets = assets.filter((a) => selectedIds.has(a.id));
  const ids = Array.from(selectedIds);

  // Collect all existing user tags across the selection (excluding internal __ tags)
  const existingTags = Array.from(
    new Set(selectedAssets.flatMap((a) => a.userTags).filter((t) => !t.startsWith('__'))),
  ).sort();

  // Pre-fill instrument/subtype from the selection if they all share the same value
  useEffect(() => {
    const instruments = [...new Set(selectedAssets.map((a) => a.instrument).filter(Boolean))];
    const subtypes = [...new Set(selectedAssets.map((a) => a.subtype).filter(Boolean))];
    setInstrument(instruments.length === 1 ? (instruments[0] ?? '') : '');
    setSubtype(subtypes.length === 1 ? (subtypes[0] ?? '') : '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  };

  const invalidate = () => qc.invalidateQueries({ queryKey: assetQueryKeys.all });

  // ── Actions ───────────────────────────────────────────────────────────────

  const handleApplyType = async () => {
    if (!instrument && !subtype) return;
    setWorking(true);
    try {
      await assetService.bulkSetType(ids, instrument.trim() || null, subtype.trim() || null);
      showToast(tr("已更新 {0} 条音效的分类", count));
      await invalidate();
    } finally {
      setWorking(false);
    }
  };

  const handleAddTag = async () => {
    const tag = tagInput.trim();
    if (!tag) return;
    setWorking(true);
    try {
      await assetService.bulkAddTag(ids, tag);
      showToast(tr("已为 {0} 条音效添加「{1}」", count, tag));
      setTagInput('');
      await invalidate();
    } finally {
      setWorking(false);
    }
  };

  const handleRemoveTag = async (tag: string) => {
    setWorking(true);
    try {
      await assetService.bulkRemoveTag(ids, tag);
      showToast(tr("已从 {0} 条音效移除「{1}」", count, tag));
      await invalidate();
    } finally {
      setWorking(false);
    }
  };

  const handleFavoriteAll = async (favorite: boolean) => {
    setWorking(true);
    try {
      await assetService.bulkSetFavorite(ids, favorite);
      showToast(favorite ? tr("已收藏 {0} 条音效", count) : tr("已取消收藏 {0} 条音效", count));
      await invalidate();
    } finally {
      setWorking(false);
    }
  };

  const handleClearAndClose = () => {
    clearSelection();
    onClose();
  };

  return (
    <aside
      className="flex flex-col border-l border-gray-700/60 bg-stack-black max-md:fixed max-md:inset-0 max-md:z-40 max-md:w-full max-md:border-l-0 md:w-[304px] md:shrink-0"
      aria-label={tr("Bulk edit")}
    >
      {/* ── Header — matches AssetDetailPanel header exactly ── */}
      <header className="flex items-center justify-between border-b border-gray-700/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-stack-white">
            {tr("已选")} {count} {tr("条")}
          </h2>
        </div>
        <button
          onClick={handleClearAndClose}
          className="-mr-2 flex h-10 w-10 items-center justify-center rounded text-gray-500 hover:bg-gray-800 hover:text-stack-white md:mr-0 md:h-auto md:w-auto md:p-1"
          aria-label={tr("Clear selection and close")}
          title={tr("取消选择")}
        >
          <CloseCircle size={18} variant="Linear" color="currentColor" />
        </button>
      </header>

      {/* ── Scrollable body ── */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="flex flex-col gap-5">

          <button className="h-control rounded-md bg-stack-white text-sm font-medium text-stack-black hover:opacity-90" onClick={() => show({ mode: 'organize', ids })}>
            {tr("加入归类单或打标签")}
          </button>
          {/* ── Selected samples list ── */}
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-gray-200">
              {tr("已选音效")}
            </h3>
            <div className="flex max-h-40 flex-col gap-0 overflow-y-auto rounded-md border border-gray-800 bg-gray-900/50">
              {selectedAssets.length === 0 ? (
                <div className="px-3 py-2 text-sm text-gray-400">{tr("本页没有选中的音效")}</div>
              ) : (
                selectedAssets.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center gap-2 border-b border-gray-800/60 px-3 py-2 last:border-b-0"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm text-gray-300" title={a.filename}>
                      {a.filename}
                    </span>
                    {a.instrument && (
                      <span className="shrink-0 rounded bg-gray-800 px-1.5 py-0.5 text-xs text-gray-400">
                        {a.instrument}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          <details className="border-t border-gray-700 pt-4">
            <summary className="cursor-pointer text-sm font-medium text-gray-200 hover:text-stack-white">
              {tr("编辑音色分类")}
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              {/* Instrument */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="bulk-instrument" className="text-xs text-gray-400">
                  {tr("主分类")}
                </label>
                <input
                  type="text"
                  value={instrument}
                  onChange={(e) => setInstrument(e.target.value)}
                  id="bulk-instrument"
                  placeholder={tr("例如 Drums、Bass、Synth")}
                  className="w-full rounded-md h-control border border-gray-600 bg-gray-900 px-2.5 text-sm text-stack-white placeholder:text-gray-400 focus:border-stack-fire focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {INSTRUMENT_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setInstrument((prev) => (prev === p ? '' : p))}
                      className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                        instrument === p
                          ? 'border-stack-fire bg-stack-fire/15 text-stack-fire'
                          : 'border-gray-700 text-gray-400 hover:border-gray-500 hover:text-stack-white'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {/* Subtype */}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="bulk-subtype" className="text-xs text-gray-400">
                  {tr("子分类")}
                </label>
                <input
                  type="text"
                  value={subtype}
                  onChange={(e) => setSubtype(e.target.value)}
                  id="bulk-subtype"
                  placeholder={tr("例如 Loop、One-shot、Riser")}
                  className="w-full rounded-md h-control border border-gray-600 bg-gray-900 px-2.5 text-sm text-stack-white placeholder:text-gray-400 focus:border-stack-fire focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {SUBTYPE_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setSubtype((prev) => (prev === p ? '' : p))}
                      className={`rounded-md border px-2 py-1 text-xs transition-colors ${
                        subtype === p
                          ? 'border-stack-fire bg-stack-fire/15 text-stack-fire'
                          : 'border-gray-700 text-gray-400 hover:border-gray-500 hover:text-stack-white'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={handleApplyType}
                disabled={working || (!instrument.trim() && !subtype.trim())}
                className="mt-1 h-control w-full rounded-md bg-gray-700 px-3 text-sm font-medium text-stack-white hover:bg-gray-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {tr("应用到")} {count} {tr("条音效")}
              </button>
            </div>
          </details>

          {/* ── Tags ── */}
          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-medium text-gray-200">
              {tr("标签")}
            </h3>

            {/* Add tag input */}
            <div className="flex gap-2">
              <input
                ref={tagInputRef}
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder={tr("输入标签，按回车添加")} aria-label={tr("输入标签")}
                className="min-w-0 flex-1 rounded-md h-control border border-gray-600 bg-gray-900 px-2.5 text-sm text-stack-white placeholder:text-gray-400 focus:border-stack-fire focus:outline-none"
              />
              <button
                onClick={handleAddTag}
                disabled={working || !tagInput.trim()}
                className="flex items-center gap-1 rounded-md h-control border border-gray-600 px-2.5 text-sm text-gray-300 hover:border-stack-fire hover:text-stack-white disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={tr("Add tag")}
              >
                <Add size={14} color="currentColor" variant="Linear" />
              </button>
            </div>

            {/* Existing tags on the selection — click to remove */}
            {existingTags.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-xs text-gray-400">
                  {tr("点击标签即可移除")}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {existingTags.map((t) => (
                    <button
                      key={t}
                      onClick={() => handleRemoveTag(t)}
                      disabled={working}
                      title={tr("移除「{0}」", t)}
                      className="flex items-center gap-1.5 rounded-md border border-gray-700 bg-gray-800/60 px-2.5 py-1 text-sm text-gray-400 transition-colors hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-40"
                    >
                      {t}
                      <Trash size={11} color="currentColor" variant="Linear" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* ── Favorites ── */}
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium text-gray-200">
              {tr("收藏")}
            </h3>
            <div className="flex gap-2">
              <button
                onClick={() => handleFavoriteAll(true)}
                disabled={working}
                className="flex flex-1 items-center justify-center gap-2 rounded-md h-control border border-gray-600 px-2.5 text-sm text-gray-300 hover:border-stack-fire hover:text-stack-fire disabled:opacity-40"
              >
                <HeartAdd size={14} color="currentColor" variant="Bulk" />
                {tr("全部收藏")}
              </button>
              <button
                onClick={() => handleFavoriteAll(false)}
                disabled={working}
                className="flex flex-1 items-center justify-center gap-2 rounded-md h-control border border-gray-600 px-2.5 text-sm text-gray-300 hover:border-gray-500 hover:text-stack-white disabled:opacity-40"
              >
                <Heart size={14} color="currentColor" variant="Linear" />
                {tr("全部取消收藏")}
              </button>
            </div>
          </section>

        </div>
      </div>

      {/* ── Footer: working indicator + toast ── */}
      {(working || toast) && (
        <div className="border-t border-gray-700/60 px-4 py-2.5">
          {working && (
            <div className="flex items-center gap-2 text-sm text-gray-400">
              <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-stack-fire border-t-transparent" />
              {tr("正在应用…")}
            </div>
          )}
          {!working && toast && (
            <div className="flex items-center gap-2 text-sm text-stack-fire">
              <TickCircle size={14} color="currentColor" variant="Bulk" />
              {toast}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
