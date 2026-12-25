import { tr } from './i18n';
import { useEffect, useRef, useState, Fragment, type ReactNode } from 'react';
import { Folder, ArrowRight2, ArrowDown2, Heart, Element3, More } from '../components/ui/icons';
import { useVisibleNavItems } from '../components/layout/SidebarNav';
import { useUiStore } from '../stores/uiStore';
import { useFilterStore } from '../stores/filterStore';
import { useSelectionStore } from '../stores/selectionStore';
import { useStackDropZoneStore } from '../stores/stackDropZoneStore';
import { useLibraryTree } from '../hooks/useLibraryTree';
import { browse, ancestry, go, show, useCollections, type Collection } from './api';
import type { TreeNode } from '../types/pack';
import { showPacks } from './PackBrowser';
import { SoundIcon } from './SoundIcon';
import './studio.css';

const paths = {
  add: 'M12 5v14M5 12h14',
  list: 'M3 5h17M3 11h11M3 17h8M18 14v8M14 18h8',
  layers: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
  tag: 'M3 4v8l9 9 9-9-9-9H4z M8 8h.1',
};
function Glyph({
  name,
  color = 'currentColor',
  size = 16,
}: {
  name: keyof typeof paths;
  color?: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}
function Twist({ open }: { open: boolean }) {
  const Icon = open ? ArrowDown2 : ArrowRight2;
  return <Icon size={12} color="currentColor" />;
}
function useOpen(key: string, initial: boolean, reveal = false) {
  const [open, toggle] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('studio:' + key) ?? 'null') ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    if (reveal) toggle(true);
  }, [reveal]);
  return [
    open,
    (value: boolean) => {
      toggle(value);
      localStorage.setItem('studio:' + key, JSON.stringify(value));
    },
  ] as const;
}
function Section({
  name,
  extra,
  children,
  initial = true,
  reveal = false,
  resources = false,
}: {
  name: string;
  extra?: ReactNode;
  children: ReactNode;
  initial?: boolean;
  reveal?: boolean;
  resources?: boolean;
}) {
  const [open, set] = useOpen(name, initial, reveal);
  return (
    <section className="st-section" data-open={open} data-resources={resources}>
      <div className="st-label">
        <button onClick={() => set(!open)} aria-expanded={open}>
          {tr(name)}
          <Twist open={open} />
        </button>
        {extra}
      </div>
      {open && <div className="st-branches">{children}</div>}
    </section>
  );
}
function useDrop(id: string | null) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const store = useStackDropZoneStore.getState();
    const key = 'studio:' + (id ?? 'favorites');
    if (ref.current) store.registerZone(key, id, ref.current);
    return () => store.unregisterZone(key);
  }, [id]);
  return ref;
}
function DiskRow({
  row,
  level = 0,
  path,
}: {
  row: TreeNode;
  level?: number;
  path?: string | null;
}) {
  const has = row.children.length > 0;
  const [open, set] = useOpen(row.path, false);
  return (
    <>
      <div
        className="st-row"
        data-active={path === row.path}
        style={{ paddingLeft: level * 15 + 3 }}
      >
        <button
          className="st-twist"
          disabled={!has}
          onClick={() => set(!open)}
          aria-label={(open ? tr("收起") : tr("展开")) + tr("文件夹 ") + row.name}
          aria-hidden={!has}
          aria-expanded={has ? open : undefined}
        >
          {has && <Twist open={open} />}
        </button>
        <button
          className="st-name"
          title={row.path}
          onClick={() => go(row.path)}
        >
          <Folder size={16} color="currentColor" variant={path === row.path ? 'Bulk' : 'Linear'} />
          <span>{row.name}</span>
          <small>{row.assetCount.toLocaleString()}</small>
        </button>
      </div>
      {open &&
        row.children.map((child) => (
          <DiskRow key={child.path} row={child} level={level + 1} path={path} />
        ))}
    </>
  );
}
function ListRow({
  row,
  tree,
  trail,
  level = 0,
}: {
  row: Collection;
  tree: Map<string | null, Collection[]>;
  trail: Collection[];
  level?: number;
}) {
  const children = tree.get(row.id) ?? [];
  const has = children.length > 0;
  const [open, set] = useOpen(row.id, false);
  const ref = useDrop(row.id);
  return (
    <>
      <div
        ref={ref}
        className="st-row st-list"
        data-active={trail.at(-1)?.id === row.id}
        style={{ paddingLeft: level * 15 + 3 }}
        onContextMenu={(e) => {
          e.preventDefault();
          show({ mode: 'manage', row });
        }}
      >
        <button
          className="st-twist"
          disabled={!has}
          onClick={() => set(!open)}
          aria-label={(open ? tr("收起") : tr("展开")) + tr("归类单 ") + row.name}
          aria-hidden={!has}
          aria-expanded={has ? open : undefined}
        >
          {has && <Twist open={open} />}
        </button>
        <button
          className="st-name"
          onClick={() => go(null, row.id)}
          title={row.name + ' · ' + tr('{0} here · {1} including subcollections', row.directCount, row.count)}
        >
          <SoundIcon name={row.name} icon={row.icon} color={row.color} />
          <span>{row.name}</span>
          <small>{row.count.toLocaleString()}</small>
        </button>
        <div className="st-actions">
          <button
            className="st-icon"
            title={tr("新建子归类单")}
            onClick={() => show({ mode: 'manage', parent: row.id })}
          >
            <Glyph name="add" />
          </button>
          <button
            className="st-icon"
            title={tr("编辑名称、图标、颜色或移动、删除")}
            onClick={() => show({ mode: 'manage', row })}
          >
            <More size={16} color="currentColor" />
          </button>
        </div>
      </div>
      {open &&
        children.map((child) => (
          <ListRow key={child.id} row={child} tree={tree} trail={trail} level={level + 1} />
        ))}
    </>
  );
}
export function StudioSidebar() {
  const active = useUiStore((s) => s.activePage);
  const nav = useVisibleNavItems();
  const { pathPrefix: folder, collectionId: id, untaggedOnly,packView,sourceName,favoritesOnly } = useFilterStore((s) => s.filters);
  const browser = active === 'browser';
  const { data: folders = [], error } = useLibraryTree();
  const { data, error: listError } = useCollections();
  const lists = data?.collections ?? [];
  const tree = new Map<string | null, Collection[]>();
  for (const item of lists) {
    const children = tree.get(item.parentId) ?? [];
    children.push(item);
    tree.set(item.parentId, children);
  }
  const trail = ancestry(lists, browser ? id : null);
  const ref = useDrop(null);
  const dragging = useStackDropZoneStore((s) => s.draggingAssets.length > 0);
  return (
    <div className="st-side" data-dragging={dragging}>
      <div className="st-scroll">
        <button
          className="st-nav"
          data-active={browser && !folder && !id && !untaggedOnly && !sourceName && !packView && !favoritesOnly}
          onClick={() => go()}
        >
          <Element3 size={17} color="currentColor" variant="Bulk" />
          {tr("全部音效")}
        </button>
        <button className="st-nav" data-active={browser && !!(packView||sourceName)} onClick={()=>browse('packs')}>
          <Glyph name="layers" size={17}/> {tr("素材包")}
        </button>
        <div ref={ref}>
          <button
            className="st-nav"
            data-active={active === 'favorites' || (browser && favoritesOnly && !id && !folder && !untaggedOnly && !packView && !sourceName)}
            onClick={() => browse('favorites')}
          >
            <Heart size={17} color="currentColor" />
            {tr("我的收藏")}
          </button>
        </div>
        <button
          className="st-nav"
          data-active={browser && untaggedOnly}
          onClick={() => go(null, null, true)}
        >
          <Glyph name="tag" size={17} />
          {tr("未打标签")}
        </button>
        <Section name="文件夹" reveal={browser && !!folder}>
          {error ? (
            <div className="st-info">{String(error)}</div>
          ) : (
            folders.map((item) => (
              <DiskRow key={item.path} row={item} path={browser ? folder : null} />
            ))
          )}
          {!folders.length && <div className="st-info">{tr("用右上角按钮添加音效目录")}</div>}
        </Section>
        <Section
          name="归类单"
          reveal={browser && !!id}
          extra={
            <button className="st-icon" title={tr("新建归类单")} onClick={() => show({ mode: 'manage' })}>
              <Glyph name="add" size={18} />
            </button>
          }
        >
          {listError ? (
            <div className="st-info">{String(listError)}</div>
          ) : (
            tree
              .get(null)
              ?.map((row) => <ListRow key={row.id} row={row} tree={tree} trail={trail} />)
          )}
          {!lists.length && (
            <button className="st-info" onClick={() => show({ mode: 'manage' })}>
              {tr("创建第一个归类单")}
            </button>
          )}
        </Section>
        <Section
          name="更多资源"
          resources
          initial={false}
          reveal={!browser && active !== 'favorites' && active !== 'settings'}
        >
          {nav
            .filter((n) => !['browser', 'favorites'].includes(n.id))
            .map((n) => (
              <button
                key={n.id}
                className="st-nav"
                data-active={active === n.id}
                onClick={() => {
                  go();
                  useUiStore.getState().setActivePage(n.id);
                }}
              >
                <n.icon size={16} color="currentColor" />
                {n.label}
              </button>
            ))}
        </Section>
      </div>
    </div>
  );
}
export function StudioHeading({ total }: { total: number }) {
  const filters = useFilterStore((s) => s.filters);
  const { pathPrefix: path, collectionId: id, directOnly, untaggedOnly } = filters;
  const { data } = useCollections();
  const { data: roots = [] } = useLibraryTree();
  const trail = ancestry(data?.collections ?? [], id);
  const row = trail.at(-1);
  const root = roots
    .filter((r) => path === r.path || path?.startsWith(r.path + '/'))
    .sort((a, b) => b.path.length - a.path.length)[0];
  const chain = path ? [root?.path ?? path] : [];
  if (root && path)
    for (const part of path.slice(root.path.length).split('/').filter(Boolean))
      chain.push(chain[chain.length - 1] + '/' + part);
  const crumbs = path
    ? chain.map((p) => ({ name: p.split('/').pop(), click: () => go(p) }))
    : trail.map((c) => ({ name: c.name, click: () => go(null, c.id) }));
  return (
    <div className="st-head">
      <div className="st-title">
        {filters.sourceName && <div className="st-crumb"><button onClick={showPacks}>{tr("‹ 返回素材包")}</button></div>}
        {crumbs.length > 0 && (
          <div className="st-crumb" title={path ?? trail.map((c) => c.name).join(' / ')}>
            <button onClick={() => go()}>{path ? tr("文件夹") : tr("归类单")}</button>
            {crumbs.slice(0, -1).map((c, i) => (
              <Fragment key={i}>
                <ArrowRight2 size={10} color="currentColor" />
                <button onClick={c.click}>{c.name}</button>
              </Fragment>
            ))}
          </div>
        )}
        <div className="st-line">
          {row && <SoundIcon name={row.name} icon={row.icon} color={row.color} size={22} />}
          <h1 title={path ?? row?.name}>
            {filters.sourceName ?? crumbs.at(-1)?.name ?? (untaggedOnly ? tr("未打标签") : filters.favoritesOnly?tr("我的收藏"):tr("全部音效"))}
          </h1>
          <small>{total.toLocaleString()} {tr(total === 1 ? 'sound' : 'sounds')}</small>
          {row && (
            <button
              className="st-icon"
              title={tr("编辑归类单")}
              onClick={() => show({ mode: 'manage', row })}
            >
              <More size={17} color="currentColor" />
            </button>
          )}
        </div>
      </div>
      {!filters.sourceName && !path && !id && !untaggedOnly && !filters.pathPrefixes.length && !filters.favoritesOnly && (
        <button className="st-btn px-3" onClick={showPacks}><Glyph name="layers"/> {tr("按素材包浏览")}</button>
      )}
      {(path || id) && (
        <label className="st-scope">
          <input
            type="checkbox"
            checked={!directOnly}
            onChange={() => {
              useSelectionStore.getState().clearSelection();
              useFilterStore.setState({ filters: { ...filters, directOnly: !directOnly } });
            }}
          />
          {tr(id ? "Include subcollections" : "包含下级")}
        </label>
      )}
    </div>
  );
}
export function OrganizeButton({ id }: { id: string }) {
  return (
    <button
      className="st-icon st-organize"
      title={tr("加入归类单或打标签")}
      aria-label={tr("加入归类单或打标签")}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        const ids = useSelectionStore.getState().selectedIds;
        show({ mode: 'organize', ids: ids.has(id) ? [...ids] : [id] });
      }}
    >
      <Glyph name="list" size={16} />
    </button>
  );
}
