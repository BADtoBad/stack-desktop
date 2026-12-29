import { metadataLabel } from '../../studio/metadataLabels';
import { tr } from '../../studio/i18n';
import { useState, useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { usePlayerStore } from "../../stores/playerStore";
import { useUiStore } from "../../stores/uiStore";
import { usePlayer } from "../../hooks/usePlayer";
import { VolumeControl } from "./VolumeControl";
import { usePacks } from "../../hooks/usePacks";
import { PlaybackGlyph } from "../ui/PlaybackGlyph";
import { PackCover } from "../asset/PackCover";
import { NowPlayingWaveform } from "./NowPlayingWaveform";
import {
  Previous,
  Next,
  Copy,
  CopySuccess,
  Edit2,
  Repeat,
  RepeateOne,
} from "../ui/icons";
import { formatKey, formatBpm } from "../../utils/formatters";
import { audioEngine } from "../../services/audioEngine";
import { assetService } from "../../services/assetService";
import { dragService } from "../../services/dragService";
import { useStackDropZoneStore } from "../../stores/stackDropZoneStore";
import { parentDir } from "../../utils/fileUtils";

export function PlayerBar() {
  usePlayer();

  const currentAsset = usePlayerStore((s) => s.currentAsset);
  const { data: packs } = usePacks();
  const coverRoot = currentAsset?.packId
    ? packs?.find((pack) => pack.id === currentAsset.packId)?.rootPath
    : null;
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const resume = usePlayerStore((s) => s.resume);
  const pause = usePlayerStore((s) => s.pause);
  const clearCurrent = usePlayerStore((s) => s.clearCurrent);
  const loopOn = usePlayerStore((s) => s.loopOn);
  const setLoop = usePlayerStore((s) => s.setLoop);
  const playlist = usePlayerStore((s) => s.playlist);
  const setPlaylist = usePlayerStore((s) => s.setPlaylist);
  const openEditor = useUiStore((s) => s.openEditor);
  const editorOpen = useUiStore((s) => s.editorAssetId !== null);

  const [copied, setCopied] = useState(false);

  // Validate current asset still exists when database changes
  useEffect(() => {
    if (!currentAsset) return;

    const validateAsset = async () => {
      try {
        // Check if the current asset still exists in the database
        const exists = await assetService.assetExists(currentAsset.id);
        if (!exists) {
          // Genuinely gone from disk — drop it rather than leaving a dead
          // track in the player bar.
          clearCurrent();
        }
      } catch {
        // A failed lookup is not evidence the file is gone — a dropped IPC
        // call should never interrupt what the user is listening to.
      }
    };

    validateAsset();
  }, [currentAsset, clearCurrent]);

  // Listen for library changes that might affect the current playlist
  useEffect(() => {
    const handleLibraryChange = async () => {
      // When library changes, validate the current asset
      if (currentAsset) {
        const exists = await assetService
          .assetExists(currentAsset.id)
          .catch(() => false);
        if (!exists) {
          clearCurrent();
        }
      }
    };

    const handleFolderDeleted = async () => {
      // Clear audio engine cache when folders are deleted
      audioEngine.clearCache();

      // Clear the entire playlist since folder deletion likely invalidates it
      // The playlist will be repopulated when user navigates to a page with AssetGrid
      console.log("Folder deleted: clearing playlist to prevent stale data");
      setPlaylist([]);

      await handleLibraryChange();
    };

    // Listen for the same events that useLibrarySync listens to
    const unsubscribePromises: Array<Promise<() => void>> = [];

    unsubscribePromises.push(
      listen("stack://reconcile-complete", handleLibraryChange),
    );

    unsubscribePromises.push(
      listen("stack://asset-indexed", handleLibraryChange),
    );

    // Use special handler for pack/folder deletion that clears audio cache and playlist
    unsubscribePromises.push(
      listen("stack://pack-deleted", handleFolderDeleted),
    );

    return () => {
      Promise.all(unsubscribePromises).then((unsubscribeFns) => {
        unsubscribeFns.forEach((fn) => fn());
      });
    };
  }, [currentAsset, clearCurrent, setPlaylist]);

  const disabled = !currentAsset;
  const canEdit = currentAsset?.type === "sample";

  // Derive pack root for cover art
  const packRoot = currentAsset?.path ? parentDir(currentAsset.path) : null;

  // Can we go prev/next?
  const currentIdx = currentAsset
    ? playlist.findIndex((a) => a.id === currentAsset.id)
    : -1;
  const hasPrev = currentIdx > 0;
  const hasNext = currentIdx >= 0 && currentIdx < playlist.length - 1;

  const handlePlayNext = () => {
    const { currentAsset, playlist, play } = usePlayerStore.getState();
    if (!playlist.length) return;
    const idx = currentAsset
      ? playlist.findIndex((a) => a.id === currentAsset.id)
      : -1;
    const next = playlist[idx + 1];
    if (next) {
      // Check if we're already playing this exact track to avoid double-play
      if (audioEngine.isPlayingPath(next.path)) {
        return;
      }

      // Fire audio immediately FIRST like arrow keys do - before React state update
      if (next.type === "sample") {
        audioEngine.playBuffer(next.path, 0);
      }
      // React state update happens AFTER audio starts - use play(asset) like arrow keys
      play(next);
      // Prefetch neighbours so they're ready - exactly like arrow keys
      audioEngine.prefetchAround(playlist, idx + 1);
    }
  };

  const handlePlayPrev = () => {
    const { currentAsset, playlist, currentTime, seekTo, play } =
      usePlayerStore.getState();
    if (!playlist.length) return;
    // If more than 3 seconds in, restart current track instead of going back
    if (currentTime > 3 && seekTo) {
      seekTo(0);
      return;
    }
    const idx = currentAsset
      ? playlist.findIndex((a) => a.id === currentAsset.id)
      : 1;
    const prev = playlist[idx - 1];
    if (prev) {
      // Check if we're already playing this exact track to avoid double-play
      if (audioEngine.isPlayingPath(prev.path)) {
        return;
      }

      // Fire audio immediately FIRST like arrow keys do - before React state update
      if (prev.type === "sample") {
        audioEngine.playBuffer(prev.path, 0);
      }
      // React state update happens AFTER audio starts - use play(asset) like arrow keys
      play(prev);
      // Prefetch neighbours so they're ready - exactly like arrow keys
      audioEngine.prefetchAround(playlist, idx - 1);
    }
  };

  const handleCopy = async () => {
    if (!currentAsset) return;
    try {
      await navigator.clipboard.writeText(currentAsset.path);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback: do nothing
    }
  };

  // Friendly type label
  const typeLabel = currentAsset
    ? currentAsset.instrument
      ? `${currentAsset.instrument}${currentAsset.subtype ? ` · ${currentAsset.subtype}` : ""}`
      : metadataLabel(currentAsset.type)
    : null;
  const displayName = currentAsset
    ? currentAsset.type === "preset"
      ? currentAsset.filename.replace(/\.[^.]+$/, "")
      : currentAsset.filename
    : tr("选择音效试听");

  const keyText = currentAsset?.keyNote
    ? formatKey(currentAsset.keyNote, currentAsset.keyScale)
    : null;
  const bpmText =
    currentAsset?.bpm != null ? `${formatBpm(currentAsset.bpm)} BPM` : null;

  // Show different text when in editor mode
  const playerDisplayName =
    editorOpen && currentAsset ? tr("{0} (editing)", displayName) : displayName;

  return (
    <div data-studio-player="" className="relative flex h-14 shrink-0 items-center gap-3 bg-gray-900 px-3 md:gap-4 md:px-4">
      {/* ── LEFT: Prev / Play / Next ──
          On a phone the transport moves to the right of the metadata
          (`order-2`) and shrinks to the one control that matters: play/pause.
          Prev/next and the editor button are desktop-only — the editor needs
          a mouse drag anyway, and skipping is a rare action next to
          previewing whatever was just tapped in the list. */}
      {!editorOpen && (
        <div className="order-2 flex shrink-0 items-center gap-1 md:order-none">
          <button
            onClick={handlePlayPrev}
            disabled={disabled || !hasPrev}
            className="hidden h-7 w-7 items-center justify-center rounded text-gray-400 transition-colors hover:text-stack-white disabled:cursor-not-allowed disabled:opacity-25 md:flex"
            aria-label={tr("Previous")}
          >
            <Previous size={16} color="currentColor" variant="Linear" />
          </button>

          <button
            onClick={() => (isPlaying ? pause() : resume())}
            disabled={disabled}
            className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors disabled:opacity-30 md:h-7 md:w-7 md:rounded ${
              isPlaying
                ? "bg-stack-fire/15 text-stack-fire md:bg-transparent"
                : "bg-gray-800 text-gray-300 hover:text-stack-white md:bg-transparent md:text-gray-400"
            }`}
            aria-label={isPlaying ? tr("Pause") : tr("Play")}
          >
            <PlaybackGlyph playing={isPlaying} />
          </button>

          <button
            onClick={handlePlayNext}
            disabled={disabled || !hasNext}
            className="hidden h-7 w-7 items-center justify-center rounded text-gray-400 transition-colors hover:text-stack-white disabled:cursor-not-allowed disabled:opacity-25 md:flex"
            aria-label={tr("Next")}
          >
            <Next size={16} color="currentColor" variant="Linear" />
          </button>

          {/* Loop lives out here, not in the editor.
              Auditioning a loop is browsing, not editing: having to open the
              editor to hear a bar twice was the ask in issue #16. The setting
              is the transport's, so it holds while you arrow through the
              list. */}
          <button
            onClick={() => setLoop(!loopOn)}
            className={`hidden h-7 w-7 items-center justify-center rounded transition-colors md:flex ${
              loopOn
                ? "bg-stack-fire/15 text-stack-fire"
                : "text-gray-400 hover:text-stack-white"
            }`}
            aria-label={loopOn ? tr("Loop on") : tr("Loop off")}
            aria-pressed={loopOn}
            title={loopOn ? tr("Looping — click to play once") : tr("Loop the sample")}
          >
            {loopOn ? (
              <RepeateOne size={16} color="currentColor" variant="Bulk" />
            ) : (
              <Repeat size={16} color="currentColor" variant="Linear" />
            )}
          </button>

          <button
            onClick={() => {
              if (currentAsset) openEditor(currentAsset.id);
            }}
            disabled={!canEdit}
            className={`ml-1 hidden h-7 items-center gap-1.5 rounded px-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed md:flex ${editorOpen ? "bg-stack-fire/15 text-stack-fire" : canEdit ? "text-gray-300 hover:bg-gray-800 hover:text-stack-white" : "text-gray-600"}`}
            aria-label={tr("Edit sample")}
            title={
              canEdit
                ? tr("Open sample editor")
                : tr("Select a sample to enable the editor")
            }
          >
            <Edit2
              size={15}
              color="currentColor"
              variant={editorOpen ? "Bulk" : "Linear"}
            />
            {tr("编辑")}
          </button>
        </div>
      )}

      {/* ── CENTRE-LEFT: Artwork + name + type ──
          Also the drag-out handle. The asset row was the only way to drag a
          file into a DAW, and the list is virtualized: scroll away from what
          you are auditioning and the row that could be dragged no longer
          exists. The player bar always holds the current asset, so it is the
          one drag source that cannot scroll out from under you. */}
      <div
        draggable={!!currentAsset}
        onDragStart={(e) => {
          if (!currentAsset) return;
          // Hand the OS the drag instead of the webview — same path the rows
          // take, so the DAW receives a real file reference.
          e.preventDefault();
          useStackDropZoneStore.getState().setDraggingAssets([currentAsset]);
          dragService
            .startFileDrag([currentAsset.path], { packRoot })
            .catch((err) => console.error("drag-out failed", err));
        }}
        title={currentAsset ? tr("拖到音频工作站") : undefined}
        className={`order-1 flex min-w-0 flex-1 items-center gap-3 rounded-md md:order-none lg:max-w-[22rem] ${
          currentAsset ? "cursor-grab active:cursor-grabbing" : ""
        }`}
      >
        {currentAsset && (
          <div className="shrink-0 overflow-hidden rounded">
            <PackCover asset={currentAsset} packRoot={coverRoot ?? packRoot} packName={currentAsset.packName} size={32} />
          </div>
        )}
        <div className="flex min-w-0 flex-col">
          <span className={currentAsset
            ? "truncate text-sm font-medium text-stack-white leading-tight"
            : "truncate text-sm text-gray-400 leading-tight"}>
            {playerDisplayName}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 truncate text-xs leading-tight text-gray-400">
            {typeLabel && (
              <span className="truncate capitalize">
                {editorOpen ? tr("Sample Editor") : typeLabel}
              </span>
            )}
            {/* The stacked Key/BPM readout below is too wide for a phone, so
                key and tempo fold into this subtitle instead of vanishing. */}
            {currentAsset && (keyText || bpmText) && (
              <span className="mono shrink-0 text-gray-400 md:hidden">
                {typeLabel ? "· " : ""}
                {[keyText, bpmText].filter(Boolean).join(" · ")}
              </span>
            )}
          </span>
        </div>
      </div>

      {/* ── CENTRE: waveform of what is playing ──
          Only for samples, and only from `lg` up, where the bar is wide
          enough that it is a waveform rather than a smear. Hidden while the
          editor is open, since its own full-size waveform sits right above.

          The container itself is unconditional: it is what absorbs the bar's
          free space now that the name block is capped. Rendering it only when
          a sample is loaded left that space unclaimed, and the key/tempo and
          volume controls slid leftward whenever nothing was playing. */}
      <div className="hidden min-w-0 flex-1 items-center justify-center lg:flex">
        {currentAsset?.type === "sample" && !editorOpen && (
          <NowPlayingWaveform assetId={currentAsset.id} />
        )}
      </div>

      {/* ── CENTRE: Key | BPM ── */}
      {currentAsset && (keyText || bpmText) && (
        <div className="hidden shrink-0 items-center gap-px md:flex">
          {/* Key */}
          <div className="flex flex-col items-center px-4 border-r border-gray-700">
            <span className="text-xs uppercase tracking-wide text-gray-500 leading-none mb-1">
              {tr("Key")}
            </span>
            <span className="mono text-sm font-medium text-stack-white leading-none">
              {currentAsset.keyNote ? (
                formatKey(currentAsset.keyNote, currentAsset.keyScale)
              ) : (
                <span className="text-gray-600">—</span>
              )}
            </span>
          </div>

          {/* BPM */}
          <div className="flex flex-col items-center px-4">
            <span className="text-xs uppercase tracking-wide text-gray-500 leading-none mb-1">
              BPM
            </span>
            <span className="mono text-sm font-medium text-stack-white leading-none">
              {currentAsset.bpm != null ? (
                formatBpm(currentAsset.bpm)
              ) : (
                <span className="text-gray-600">—</span>
              )}
            </span>
          </div>
        </div>
      )}

      {/* ── RIGHT: Copy + Volume ──
          Hidden on phones: a file path is of no use without a file manager
          to paste it into, and the OS hardware keys already own volume. */}
      <div className="hidden shrink-0 items-center gap-3 md:flex">
        <button
          onClick={handleCopy}
          disabled={disabled}
          title={copied ? tr("Copied!") : tr("Copy file path")}
          className={`flex h-7 w-7 items-center justify-center rounded transition-colors disabled:opacity-30 ${
            copied
              ? "text-stack-fire"
              : "text-gray-400 hover:text-stack-white hover:bg-gray-700"
          }`}
          aria-label={tr("Copy file path")}
        >
          {copied ? (
            <CopySuccess size={16} color="currentColor" variant="Bold" />
          ) : (
            <Copy size={16} color="currentColor" variant="Linear" />
          )}
        </button>

        <VolumeControl />
      </div>
    </div>
  );
}
