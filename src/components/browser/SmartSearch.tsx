import { tagSearchTerms } from '../../studio/metadataLabels';
import { tr } from '../../studio/i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { isMacDesktop } from '../../utils/platform';
import { Input } from '../ui/Input';
import { SoundIcon } from '../../studio/SoundIcon';
import { SearchNormal, CloseCircle, Folder, Heart, Tag, Element3 } from '../ui/icons';
import { useSearchSuggestions } from '../../hooks/useSearchSuggestions';
import { useFilterStore } from '../../stores/filterStore';
import { useUiStore } from '../../stores/uiStore';
import { useSelectionStore } from '../../stores/selectionStore';
import { useCollections, studio } from '../../studio/api';
import { DEFAULT_FILTERS } from '../../types';

interface SmartSearchProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  id?: string;
}
const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/[-_\s]+/g, ' ')
    .trim();
const terms = (s: string) => tagSearchTerms(s).map(fold);
type Item = { tag?: string; label: string; apply: string; count?: number; kind: string };

export function SmartSearch({
  value,
  onChange,
  className = '',
  placeholder = tr("搜索音效、素材包或标签"),
  id,
}: SmartSearchProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const [highlight, mark] = useState(-1);
  const [typed, setTyped] = useState(value);
  const wrap = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const active = useUiStore((s) => s.activePage);
  const f = useFilterStore((s) => s.filters);
  const { data: lists } = useCollections();
  const selected = f.keywords ?? [];
  const currentList = lists?.collections.find((c) => c.id === f.collectionId);
  const label =
    f.sourceName ??
    (f.packView
      ? tr("素材包")
      : f.collectionId
        ? (currentList?.name ?? tr("归类单"))
        : f.pathPrefix?.split(/[/\\]/).filter(Boolean).at(-1) ||
          (f.untaggedOnly
            ? tr("未打标签")
            : active === 'splice'
              ? 'Splice'
              : active === 'presets'
                ? tr("预设")
                : active === 'midi'
                  ? 'MIDI'
                  : f.favoritesOnly || active === 'favorites'
                    ? tr("我的收藏")
                    : f.packIds.length
                      ? tr("所选素材包")
                      : undefined));
  const nonSample = active === 'plugins' || (active === 'projects' && !f.pathPrefix);
  const scope =
    active === 'settings'
      ? undefined
      : active === 'plugins'
        ? tr("插件")
        : active === 'projects' && !f.pathPrefix
          ? tr("工程")
          : label;
  const ScopeIcon = f.pathPrefix ? Folder : f.untaggedOnly ? Tag
    : active === 'favorites' || f.favoritesOnly ? Heart : Element3;
  const query = value.trim();
  const searchFilters = { ...f, query: '' };
  const { data: counts = [] } = useQuery({
    queryKey: ['tags', 'scoped-search', searchFilters],
    queryFn: () => studio<[string, number][]>('search_tags', { filters: searchFilters }),
    enabled: open && !nonSample,
    staleTime: 10000,
  });
  const { data: related = [] } = useQuery({
    queryKey: ['tags', 'related', searchFilters, typed],
    queryFn: () =>
      studio<[string, number][]>('search_tags', { filters: { ...searchFilters, query: typed } }),
    enabled: open && !nonSample && !!typed.trim() && typed === value,
    staleTime: 10000,
  });
  const { data } = useSearchSuggestions(typed, open && !nonSample);
  const items = useMemo(() => {
    const word = /\s$/.test(value) ? '' : (query.split(/\s+/).at(-1) ?? '');
    const head = query.slice(0, query.length - word.length).trim();
    const ready: Item[] = [];
    if (nonSample) return ready;
    const taken = new Set(selected.map(fold));
    const add = (item: Item) => {
      const key = fold(item.tag ?? item.label);
      if (!key || taken.has(key)) return;
      taken.add(key);
      ready.push(item);
    };
    for (const t of selected) ready.push({ tag: t, label: t, kind: '已选', apply: value });
    const matches = counts
      .map(([t, count]) => {
        const keys = terms(t);
        const exact = !!query && keys.includes(fold(query));
        const starts = keys.some((k) => k.startsWith(fold(word)));
        return {
          t,
          count,
          rank: exact ? 0 : starts ? 1 : keys.some((k) => k.includes(fold(word))) ? 2 : 3,
        };
      })
      .filter((x) => x.rank < 3 && !selected.includes(x.t))
      .sort((a, b) => a.rank - b.rank || b.count - a.count);
    for (const { t, count, rank } of matches.slice(0, 8)) {
      add({ tag: t, label: t, count, kind: '标签', apply: rank === 0 ? '' : head });
    }
    if (query && typed === value) {
      for (const [t, count] of related.slice(0, 8)) {
        if (ready.length >= selected.length + 9) break;
        add({ tag: t, label: t, count, kind: '相关', apply: value });
      }
    }
    if (data && typed === value) {
      const suggestions = query ? [...data.completions, ...data.corrections] : data.popular;
      for (const t of suggestions.slice(0, 5)) {
        if (fold(t) !== fold(word))
          add({ label: t, kind: '搜索', apply: [head, t].filter(Boolean).join(' ') + ' ' });
      }
    }
    return ready;
  }, [query, value, typed, counts, related, data, f.keywords, nonSample]);
  useEffect(() => {
    const t = setTimeout(() => setTyped(value), 150);
    return () => clearTimeout(t);
  }, [value]);
  useEffect(() => {
    mark(-1);
    if (panel.current) panel.current.scrollTop = 0;
  }, [value, f.keywords]);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = wrap.current?.getBoundingClientRect();
      if (r) setPos({ top: r.bottom + 6, left: r.left, width: r.width });
    };
    const outside = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node))
        setOpen(false);
    };
    const close = () => setOpen(false);
    place();
    window.addEventListener('resize', place);
    window.addEventListener('studio:navigate', close);
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('focusin', outside, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('studio:navigate', close);
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('focusin', outside, true);
    };
  }, [open]);
  const commit = (text: string, tags: string[]) => {
    onChange(text);
    useFilterStore.getState().setQuery(text);
    useFilterStore.setState((s) => ({ filters: { ...s.filters, keywords: tags } }));
    input.current?.focus();
  };
  const choose = (it: Item) => {
    const t = it.tag;
    commit(
      it.apply,
      t ? (selected.includes(t) ? selected.filter((x) => x !== t) : [...selected, t]) : selected,
    );
    setOpen(true);
  };
  const global = () => {
    useSelectionStore.getState().clearSelection();
    useUiStore.getState().setActivePage('browser');
    useFilterStore.setState({ filters: { ...DEFAULT_FILTERS, query: value, keywords: selected } });
    useFilterStore.getState().setQuery(value);
    input.current?.focus();
    setOpen(false);
  };
  const keyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      setOpen(false);
      e.stopPropagation();
      return;
    }
    if (!value && selected.length && e.key === 'Backspace') {
      e.preventDefault();
      commit('', selected.slice(0, -1));
      return;
    }
    if (!open) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (items[highlight]) choose(items[highlight]);
      else setOpen(false);
      return;
    }
    if (items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const i =
        e.key === 'ArrowDown'
          ? (highlight + 1) % items.length
          : highlight <= 0
            ? items.length - 1
            : highlight - 1;
      mark(i);
      panel.current?.querySelectorAll('button')[i]?.scrollIntoView({ block: 'nearest' });
    }
  };
  const chip = selected.length > 2 ? selected.slice(-1) : selected;
  return (
    <>
      <div ref={wrap} className={className}>
        <Input
          className="st-search-field"
          id={id}
          ref={input}
          value={value}
          autoComplete="off"
          aria-label={placeholder}
          placeholder={nonSample ? tr("搜索") + scope : f.packView ? tr("搜索素材包、厂牌或音效") : placeholder}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={keyDown}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          leading={
            <>
              <svg aria-hidden viewBox="0 0 16 16" width="15" height="15" fill="none"
                stroke="currentColor" strokeWidth="1.8" className="st-search-lens">
                <circle cx="6.8" cy="6.8" r="4.8" />
                <path d="m10.5 10.5 3.7 3.7" strokeLinecap="round" />
              </svg>
              {scope && (
                <button
                  className="st-scope-chip"
                  title={scope + tr(" · 移除范围并搜索全库")}
                  aria-label={tr("移除搜索范围 ") + scope}
                  onClick={global}
                >
                  {f.collectionId
                    ? <SoundIcon name={scope} icon={currentList?.icon} size={15} />
                    : <ScopeIcon size={14} color="currentColor" variant="Bold" aria-hidden />}
                  <span>{scope}</span>
                  <svg aria-hidden width="11" height="11" viewBox="0 0 12 12">
                    <path d="M2 2l8 8m0-8-8 8" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" />
                  </svg>
                </button>
              )}
              {selected.length > 2 && (
                <button
                  className="st-count-chip"
                  title={selected.join('、')}
                  onClick={() => {
                    input.current?.focus();
                    setOpen(true);
                  }}
                >
                  +{selected.length - 1}
                </button>
              )}
              {chip.map((t) => (
                <button
                  className="st-keyword-chip"
                  key={t}
                  title={t}
                  aria-label={tr("移除关键词 ") + t}
                  onClick={() =>
                    commit(
                      value,
                      selected.filter((x) => x !== t),
                    )
                  }
                >
                  <span>{t}</span>×
                </button>
              ))}
            </>
          }
          trailing={
            value || selected.length ? (
              <button
                aria-label={tr("清空搜索")}
                onClick={() => {
                  commit('', []);
                  setOpen(false);
                }}
              >
                <CloseCircle size={15} color="currentColor" />
              </button>
            ) : id === 'global-search' && isMacDesktop ? (
              <kbd className="hidden font-sans text-xs text-gray-400 md:inline">⌘F</kbd>
            ) : null
          }
        />
      </div>
      {open &&
        items.length > 0 &&
        createPortal(
          <div className="st-search-menu" ref={panel} style={pos}>
            <div className="st-search-hint">
              {selected.length
                ? tr("已选 ") + selected.length + tr(" 个 · 同时匹配")
                : query
                  ? tr("相关关键词 · 可多选")
                  : tr("常用关键词 · 可多选")}
            </div>
            {items.map((it, i) => {
              const on = !!it.tag && selected.includes(it.tag);
              return (
                <button
                  key={(it.tag ? 't' : 'w') + it.label}
                  aria-pressed={it.tag ? on : undefined}
                  data-current={i === highlight}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(it)}
                >
                  {it.tag ? (
                    <span className="st-tick">{on ? '✓' : ''}</span>
                  ) : (
                    <SearchNormal size={14} color="currentColor" />
                  )}
                  <span className="truncate">{it.label}</span>
                  <small>
                    {it.kind === '相关' ? tr("相关 · ") : ''}
                    {it.count?.toLocaleString() ?? tr(it.kind)}
                  </small>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
