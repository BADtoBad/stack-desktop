import { tr } from '../../studio/i18n';
import { open } from '@tauri-apps/plugin-dialog';
import { notice } from '../../studio/api';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Button } from '../ui/Button';
import { FolderAdd } from '../ui/icons';
import { libraryService } from '../../services/libraryService';
import { packQueryKeys } from '../../hooks/usePacks';
import { assetQueryKeys } from '../../hooks/useAssets';

export function FolderPicker({ toolbar = false }: { toolbar?: boolean }) {
  const qc = useQueryClient();

  const pickFolder = async () => {
    const selected = await open({ directory: true, multiple: true });
    if (!selected) return;
    const folders = Array.isArray(selected) ? selected : [selected];
    await importFolders(folders, qc).catch((e) => notice(String(e)));
  };

  return (
    <Button
      variant={toolbar ? "ghost" : "primary"}
      icon={<FolderAdd size={15} variant="Linear" color="currentColor" />}
      aria-label={tr('添加文件夹')}
      title={tr('添加文件夹')}
      onClick={pickFolder}
    >
      <span className={toolbar ? "st-folder-label" : undefined}>{tr("添加文件夹")}</span>
    </Button>
  );
}

export async function importFolders(folders: string[], qc: QueryClient) {
  if (folders.length === 0) return;

  for (const folder of folders) {
    await libraryService.addWatchedFolder(folder);
    await libraryService.scanFolder(folder);
  }

  qc.invalidateQueries({ queryKey: packQueryKeys.all });
  qc.invalidateQueries({ queryKey: assetQueryKeys.all });
  qc.invalidateQueries({ queryKey: ['watched-folders'] });
  qc.invalidateQueries({ queryKey: ['library-tree'] });
}
