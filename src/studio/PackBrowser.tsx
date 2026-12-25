import { tr } from './i18n';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BrowserToolbar } from '../components/browser/BrowserToolbar';
import { PackCover } from '../components/asset/PackCover';
import { useFilterStore } from '../stores/filterStore';
import { useSearchDraftStore } from '../stores/searchDraftStore';
import { useSelectionStore } from '../stores/selectionStore';
import { studio } from './api';

interface Source {
  key: string;
  name: string;
  genre: string;
  vendor: string;
  cover: string | null;
  root: string | null;
  packId: string | null;
  count: number;
  added: number;
  ids: string[];
  byName: boolean;
}

function Artwork({ pack }: { pack: Source }) {
  const holder = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    if (holder.current) observer.observe(holder.current);
    return () => observer.disconnect();
  }, []);
  const image = useQuery({
    queryKey: ['source-cover', pack.cover],
    enabled: visible && !!pack.cover,
    queryFn: () => studio<string | null>('pack_image', { id: pack.cover }),
    staleTime: 300000,
    retry: false,
  });
  return (
    <div className="st-pack-art" ref={holder}>
      {visible &&
        (image.data ? (
          <img alt="" src={image.data} />
        ) : (
          (!pack.cover || !image.isPending) && (
            <PackCover
              asset={{ id: pack.ids[0], type: 'sample', updatedAt: pack.added, packId: pack.packId }}
              packRoot={pack.root}
              packName={pack.name}
              size="full"
            />
          )
        ))}
    </div>
  );
}

export function showPacks() {
  useSelectionStore.getState().clearSelection();
  useFilterStore.setState((s) => ({
    filters: { ...s.filters, sourceIds: undefined, sourceName: undefined, packView: true },
  }));
}

function openSource(pack: Source) {
  useSelectionStore.getState().clearSelection();
  if (pack.byName) {
    useSearchDraftStore.getState().setDraft('');
    useFilterStore.getState().setQuery('');
  }
  useFilterStore.setState((s) => ({
    filters: { ...s.filters, packView: false, sourceIds: pack.ids, sourceName: pack.name },
  }));
}

export function PackBrowser() {
  const filters = useFilterStore((s) => s.filters);
  const [order, setOrder] = useState('count');
  const grid = useRef<HTMLDivElement>(null);
  const results = useQuery({
    queryKey: ['packs', 'source-grid', filters],
    queryFn: () => studio<Source[]>('browse_packs', { filters }),
    staleTime: 15000,
  });
  const packs = [...(results.data ?? [])].sort(
    (a, b) =>
      (order === 'added' ? b.added - a.added : order === 'count' ? b.count - a.count : 0) ||
      a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
  );
  useEffect(() => {
    grid.current?.scrollTo(0, 0);
  }, [order, filters]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="st-head">
        <div className="st-title">
          <div className="st-line">
            <h1>{tr("素材包")}</h1>
            <small>
              {tr(packs.length === 1 ? '{0} pack' : '{0} packs', packs.length.toLocaleString())} ·{' '}
              {packs.reduce((n, p) => n + p.count, 0).toLocaleString()} {tr("条音效")}
            </small>
          </div>
        </div>
        <button
          className="st-btn px-3"
          onClick={() =>
            useFilterStore.setState((s) => ({ filters: { ...s.filters, packView: false } }))
          }
        >
          {tr("音效列表")}
        </button>
      </div>
      <BrowserToolbar
        resultCount={packs.length}
        showCategories={false}
        showTypeTabs={false}
        showKeyFilter={false}
        showBpmFilter={false}
        trailing={
          <select
            aria-label={tr("素材包排序")}
            className="st-pack-sort"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
          >
            <option value="count">{tr("数量最多")}</option>
            <option value="added">{tr("最近添加")}</option>
            <option value="name">{tr("名称 A–Z")}</option>
          </select>
        }
      />
      <div className="min-h-0 flex-1 overflow-auto" ref={grid}>
        {packs.length ? (
          <div className="st-pack-grid">
            {packs.map((p) => (
              <button
                key={p.key}
                className="st-pack"
                title={[p.name, p.vendor, p.genre].filter(Boolean).join(' · ')}
                onClick={() => openSource(p)}
              >
                <Artwork pack={p} />
                <span className="st-pack-name">{p.name}</span>
                <span className="st-pack-meta">
                  <span>{p.vendor || p.genre || tr("本地素材包")}</span>
                  <small>{p.count.toLocaleString()} {tr(p.count === 1 ? 'sound' : 'sounds')}</small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="p-12 text-center text-sm text-gray-400">
            {results.isError
              ? tr("素材包加载失败")
              : results.isPending
                ? tr("正在读取素材包…")
                : tr("没有匹配的素材包")}
          </div>
        )}
      </div>
    </div>
  );
}
