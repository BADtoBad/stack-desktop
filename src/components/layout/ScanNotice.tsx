import { tr } from '../../studio/i18n';
import { useLibraryStore } from '../../stores/libraryStore';
import { libraryService } from '../../services/libraryService';
import { CloseCircle } from '../ui/icons';

// Only occupy space while an operation needs attention. Nothing sits below the player.
export function ScanNotice() {
  const progress = useLibraryStore((s) => s.scanProgress);
  const message = useLibraryStore((s) => s.externalDeleteNotice);
  const scanning = progress.isScanning || progress.queued > 0;
  if (!scanning && !message) return null;
  return (
    <div
      role="status"
      className="fixed bottom-[68px] right-4 z-40 flex items-center gap-3 rounded-md border border-gray-600 bg-gray-800 px-3 py-2 text-xs text-gray-200 shadow-lg"
    >
      {scanning ? (
        <>
          <span className="tabular-nums">
            {tr("正在索引")} {progress.indexed.toLocaleString()} / {progress.total.toLocaleString()}
          </span>
          <button aria-label={tr("取消索引")} onClick={() => libraryService.cancelScan()}>
            <CloseCircle size={15} color="currentColor" />
          </button>
        </>
      ) : (
        message
      )}
    </div>
  );
}
