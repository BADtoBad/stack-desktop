import { tr } from '../studio/i18n';
import { useState, useLayoutEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAssets, PAGE_SIZE } from '../hooks/useAssets';
import { AssetGrid } from '../components/asset/AssetGrid';
import { AssetColumnHeader } from '../components/asset/AssetColumnHeader';
import { NoResults } from '../components/browser/NoResults';
import { BrowserToolbar } from '../components/browser/BrowserToolbar';

import { SortDropdown } from '../components/browser/SortDropdown';
import { PackBrowser } from '../studio/PackBrowser';
import { StudioHeading } from '../studio/Studio';
import { ProjectHero } from '../components/browser/ProjectHero';

import { useFilterStore } from '../stores/filterStore';
import { useUiStore } from '../stores/uiStore';
import { usePacks } from '../hooks/usePacks';
import { settingsService } from '../services/settingsService';
import type { Settings } from '../types';

export function BrowserPage() {
  const packs=useFilterStore(s=>s.filters.packView);
  return packs ? <PackBrowser/> : <SampleList/>;
}
function SampleList() {
  const [page, setPage] = useState(1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const filters = useFilterStore((s) => s.filters);
  const sort = useFilterStore((s) => s.sort);

  useLayoutEffect(()=>{setPage(1);scrollRef.current?.scrollTo(0,0)},[filters,sort]);

  const { data, isLoading } = useAssets(page, PAGE_SIZE);
  const assets = data?.assets ?? [];
  const totalCount = data?.total ?? 0;

  const { data: settings } = useQuery<Settings>({
    queryKey: ['settings'],
    queryFn: () => settingsService.getSettings(),
  });
  const stickyToolbar = settings?.stickyToolbar ?? true;

  const browserViewMode = useUiStore((s) => s.browserViewMode);
  const { data: packs = [] } = usePacks();
  const viewType = filters.types[0] ?? 'favorites';

  const atProjectRoot =
    browserViewMode === 'project' &&
    !!filters.pathPrefix &&
    packs.some((p) => p.kind === 'project' && p.rootPath === filters.pathPrefix);

  // Reset scroll to the top whenever the user navigates to a different
  // folder. Runs before paint so the new folder never appears mid-scroll.
  useLayoutEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    setPage(1);
  }, [filters.pathPrefix, filters.collectionId, filters.directOnly]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        {filters.pathPrefix && atProjectRoot ? (
          <ProjectHero pathPrefix={filters.pathPrefix} />
        ) : (
          <StudioHeading total={totalCount} />
        )}

        {/* Toolbar + column header — optionally sticky */}
        <div
          className={stickyToolbar ? 'sticky top-0 z-10' : undefined}
          {...(stickyToolbar ? { 'data-sticky-overlay': '' } : {})}
        >
          <BrowserToolbar
            resultCount={totalCount}
            showCategories={false}
            trailing={<SortDropdown />}
            showTypeTabs={false}
            showKeyFilter={settings?.showKeyBadge ?? false}
            showBpmFilter={settings?.showBpmBadge ?? false}
            showPathChip={!filters.pathPrefix}
          />
          <AssetColumnHeader
            viewType={viewType}
            pageAssetIds={assets.map((a) => a.id)}
            showWaveform={settings?.showWaveform ?? true}
            showBpmBadge={settings?.showBpmBadge ?? true}
            showKeyBadge={settings?.showKeyBadge ?? true}
            showTimeBadge={settings?.showTimeBadge ?? true}
            showFolderColumn={settings?.showFolderColumn ?? false}
            compact={settings?.compactList ?? false}
          />
        </div>

        {isLoading && assets.length === 0 ? (
          <div className="flex h-full items-center justify-center text-gray-500">{tr("正在加载音效…")}</div>
        ) : assets.length === 0 ? (
          filters.collectionId && !filters.query && !totalCount ? (
            <div className="p-12 text-center text-sm text-gray-400">
              {tr("当前范围没有匹配的音效。可以将音效拖到左侧归类单，或调整筛选条件。")}
            </div>
          ) : (
            <EmptyState viewType={viewType} />
          )
        ) : (
          <AssetGrid
            key={filters.pathPrefix ?? filters.collectionId ?? '_root'}
            assets={assets}
            page={page}
            pageSize={PAGE_SIZE}
            totalCount={totalCount}
            onPageChange={setPage}
            viewType={viewType}
            scrollContainerRef={scrollRef}
            showResultsHeader={false}
            showColumnHeader={false}
          />
        )}
      </div>
    </div>
  );
}

function EmptyState({
  viewType,
}: {
  viewType: 'sample' | 'midi' | 'preset' | 'project' | 'favorites';
}) {
  const noun =
    viewType === 'sample'
      ? tr("音效")
      : viewType === 'midi'
        ? tr("MIDI 文件")
        : viewType === 'preset'
          ? tr("预设")
          : viewType === 'project'
            ? tr("工程文件")
            : tr("文件");
  return <NoResults noun={noun} />;
}
