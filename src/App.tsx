import { isMacDesktop } from './utils/platform';
import { tr, useLanguage } from './studio/i18n';
import { browse, go } from './studio/api';
import { useEffect, useState, lazy, Suspense } from 'react';
import { emit, listen } from '@tauri-apps/api/event';
import { useQuery } from '@tanstack/react-query';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { TitleBar } from './components/layout/TitleBar';
import { Sidebar } from './components/layout/Sidebar';
import { MobileSidebar } from './components/layout/MobileSidebar';
import { MainPanel } from './components/layout/MainPanel';
import { ScanNotice } from './components/layout/ScanNotice';
import { PlayerBar } from './components/player/PlayerBar';
import { FolderPicker } from './components/library/FolderPicker';
import { SpliceImportPrompt } from './components/library/SpliceImportPrompt';
import { OverlayPage } from './pages/OverlayPage';
import { AssetDetailPanel } from './components/asset/AssetDetailPanel';
import { BulkEditPanel } from './components/asset/BulkEditPanel';
import { SampleEditor } from './components/editor/SampleEditor';

const BrowserPage = lazy(() => import('./pages/BrowserPage').then((m) => ({ default: m.BrowserPage })));
const PackPage = lazy(() => import('./pages/PackPage').then((m) => ({ default: m.PackPage })));
const FavoritesPage = lazy(() => import('./pages/FavoritesPage').then((m) => ({ default: m.FavoritesPage })));
const PresetsPage = lazy(() => import('./pages/PresetsPage').then((m) => ({ default: m.PresetsPage })));
const MidiPage = lazy(() => import('./pages/MidiPage').then((m) => ({ default: m.MidiPage })));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })));
const PluginsPage = lazy(() => import('./pages/PluginsPage').then((m) => ({ default: m.PluginsPage })));
const SplicePage = lazy(() => import('./pages/SplicePage').then((m) => ({ default: m.SplicePage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
import { OnboardingModal } from './components/onboarding/OnboardingModal';
import { StudioController } from './studio/StudioDialogs';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useUiStore } from './stores/uiStore';
import { useFilterStore } from './stores/filterStore';
import { useSelectionStore } from './stores/selectionStore';
import { useLibrarySync } from './hooks/useLibrarySync';
import { useKeyboard } from './hooks/useKeyboard';
import { useTheme } from './hooks/useTheme';
import { useStackDropListener } from './hooks/useStackDropListener';

import { libraryService } from './services/libraryService';
import { settingsService } from './services/settingsService';
import { usePlayerStore } from './stores/playerStore';

const ONBOARDING_SEEN_KEY = 'stack:onboardingSeen';

export default function App() {
  const lang = useLanguage();
  useEffect(() => {
    if (!isMacDesktop || getCurrentWebviewWindow().label !== 'main') return;
    const state = useUiStore.getState();
    const page = useFilterStore.getState().filters.packView ? 'packs' : state.activePage;
    emit('stack://menu-language', [lang, page]).catch(console.error);
  }, [lang]);
  const [isOverlayWindow, setIsOverlayWindow] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const activePage = useUiStore((s) => s.activePage);
  const setActivePage = useUiStore((s) => s.setActivePage);
  const setPathPrefix = useFilterStore((s) => s.setPathPrefix);
  const selectionCount = useSelectionStore((s) => s.selectedIds.size);
  const clearSelection = useSelectionStore((s) => s.clearSelection);

  // Clear selection when navigating away from pages that have the asset grid
  useEffect(() => {
    if (activePage === 'projects' || activePage === 'settings' || activePage === 'plugins') {
      clearSelection();
    }
  }, [activePage, clearSelection]);

  // Prevent external files being dropped into the app window.
  useEffect(() => {
    const prevent = (e: DragEvent) => e.preventDefault();
    document.addEventListener('dragover', prevent);
    document.addEventListener('drop', prevent);
    return () => {
      document.removeEventListener('dragover', prevent);
      document.removeEventListener('drop', prevent);
    };
  }, []);
  const { data: watchedFolders = [], isLoading: watchedLoading } = useQuery({
    queryKey: ['watched-folders'],
    queryFn: () => libraryService.getWatchedFolders(),
  });
  const showFirstLaunch = !watchedLoading && watchedFolders.length === 0;

  useLibrarySync();
  useKeyboard();
  useTheme();
  useStackDropListener();


  useEffect(() => {
    try {
      const label = getCurrentWebviewWindow().label;
      setIsOverlayWindow(label === 'overlay');
    } catch {
      setIsOverlayWindow(false);
    }
  }, []);

  // Prevent native file drop behavior (e.g. browser audio preview) inside the app.
  useEffect(() => {
    const blockNativeDrop = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('dragover', blockNativeDrop);
    window.addEventListener('drop', blockNativeDrop);
    return () => {
      window.removeEventListener('dragover', blockNativeDrop);
      window.removeEventListener('drop', blockNativeDrop);
    };
  }, []);

  // Initialise player volume from persisted settings on first load
  useEffect(() => {
    settingsService.getSettings().then((s) => {
      usePlayerStore.getState().setVolume(s.defaultVolume);
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On startup: reconcile exactly once — empty dep array, runs only on mount.
  // We call the service directly instead of reading from the query to avoid
  // re-running when the query refetches (e.g. after folder deletion).
  useEffect(() => {
    libraryService.getWatchedFolders().then((folders) => {
      if (folders.length > 0) {
        libraryService.runReconciliation().catch((e) =>
          console.error('[App] Reconciliation failed:', e)
        );
      }
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unlistenPromise = listen<string>('stack://menu-navigate', (event) => {
      const route = event.payload;
      if(route==='packs'||route==='favorites'){browse(route);return;}
      if(route==='browser'){go();return;}
      setPathPrefix(null);
      if (
        route === 'presets' ||
        route === 'midi' ||
        route === 'plugins' ||
        route === 'projects' ||
        route === 'splice' ||
        route === 'settings'
      ) {
        const page = route;
        setActivePage(page);
      }
    });
    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, [setActivePage, setPathPrefix]);

  useEffect(() => {
    const normalized = activePage === 'pack' ? 'packs' : activePage;
    emit('stack://active-page-changed', normalized).catch((e) =>
      console.error('[App] Failed to sync menu active page:', e)
    );
  }, [activePage]);

  useEffect(() => {
    const unlistenPromise = listen('stack://menu-focus-search', () => {
      const search = document.getElementById('global-search') as HTMLInputElement | null;
      if (!search) return;
      // Focusing the field must not discard the current scope.
      search.focus();
      search.select();
    });
    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, [activePage, setActivePage, setPathPrefix]);

  useEffect(() => {
    const onOpen = () => setOnboardingOpen(true);
    window.addEventListener('stack:open-onboarding', onOpen);
    return () => window.removeEventListener('stack:open-onboarding', onOpen);
  }, []);

  const closeOnboarding = () => {
    setOnboardingOpen(false);
    try {
      localStorage.setItem(ONBOARDING_SEEN_KEY, 'true');
    } catch {}
  };

  if (isOverlayWindow) {
    return <OverlayPage />;
  }

  return (
    <div className="h-app flex w-full flex-col overflow-hidden bg-stack-black">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <MainPanel>
          {showFirstLaunch &&
          activePage !== 'settings' &&
          activePage !== 'projects' &&
          activePage !== 'splice' ? (
            <FirstLaunchEmpty />
          ) : (
            <ErrorBoundary key={activePage}>
              <Suspense fallback={<div className="flex h-full w-full items-center justify-center" />}>
                {activePage === 'browser' && (showFirstLaunch ? <FirstLaunchEmpty /> : <BrowserPage />)}
                {activePage === 'pack' && <PackPage />}
                {activePage === 'favorites' && <FavoritesPage />}
                {activePage === 'presets' && <PresetsPage />}
                {activePage === 'midi' && <MidiPage />}
                {activePage === 'plugins' && <PluginsPage />}
                {activePage === 'projects' && <ProjectsPage />}
                {activePage === 'splice' && <SplicePage />}
                {activePage === 'settings' && <SettingsPage />}
              </Suspense>
            </ErrorBoundary>
          )}
        </MainPanel>
        {activePage !== 'projects' && (
          selectionCount > 0
            ? <BulkEditPanel onClose={clearSelection} />
            : <AssetDetailPanel />
        )}
      </div>
      <SampleEditor />
      <PlayerBar />
      <ScanNotice />
      {/* Phone-width nav drawer — overlays the layout rather than occupying a
          column in it, so it lives outside the main flex row. */}
      <MobileSidebar />
      <OnboardingModal
        isOpen={onboardingOpen}
        onClose={closeOnboarding}
        onNavigateSettings={() => setActivePage('settings')}
        onNavigateProjects={() => setActivePage('projects')}
        onNavigateBrowser={() => setActivePage('browser')}
      />
      <StudioController />
    </div>
  );
}

function FirstLaunchEmpty() {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
      <h2 className="text-lg font-semibold text-stack-white">{tr("添加第一个音效文件夹")}</h2>
      <p className="text-sm text-gray-400">
        {tr("选取文件夹后，Stack Studio 会索引其中的音效，原文件会留在原处。")}
      </p>
      <FolderPicker />
      <SpliceImportPrompt />
    </div>
  );
}
