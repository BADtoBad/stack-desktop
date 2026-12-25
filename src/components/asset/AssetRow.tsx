import { metadataLabel } from '../../studio/metadataLabels';
import { tr, language, useLanguage } from '../../studio/i18n';
import { useState, useRef, memo, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import type { Asset } from "../../types";
import {
  Heart,
  HeartAdd,
  Music,
  Cpu,
  DocumentText,
  Element3,
  More,
} from "../ui/icons";
import { OrganizeButton } from "../../studio/Studio";
import { Checkbox } from "../ui/Checkbox";
import { WaveformViewer } from "./WaveformViewer";
import { MidiViewer } from "./MidiViewer";
import { DawBadge } from "./DawBadge";
import { PlaybackGlyph } from "../ui/PlaybackGlyph";
import { PackCover } from "./PackCover";
import { DawIcon, hasDawIcon } from "./DawIcon";
import { usePlayerStore } from "../../stores/playerStore";
import { rowHeight, coverSize } from "./rowMetrics";
import { assetService } from "../../services/assetService";
import { projectService } from "../../services/projectService";
import { dragService } from "../../services/dragService";
import {
  formatDuration,
  formatBpm,
  formatKey,
  formatProjectDate,
} from "../../utils/formatters";
import { useQueryClient } from "@tanstack/react-query";
import { assetQueryKeys } from "../../hooks/useAssets";
import { usePacks } from "../../hooks/usePacks";
import { ContextMenu, type ContextMenuItem } from "../ui/ContextMenu";
import { useFilterStore } from "../../stores/filterStore";
import { useUiStore } from "../../stores/uiStore";
import { useSelectionStore } from "../../stores/selectionStore";
import { useStackDropZoneStore } from "../../stores/stackDropZoneStore";
import { audioEngine } from "../../services/audioEngine";
import { isScrollingNow } from "../../hooks/useScrollActivity";
import { cellWidthStyle, nameCellStyle } from "../../utils/columnWidths";
import { parentDir } from "../../utils/fileUtils";
import { useAssetLabels } from "../../hooks/useAssetLabels";
import { LabelDots } from "./LabelDots";
import { LabelCreateModal } from "./LabelCreateModal";
import type { MidiMeta, MidiNote, ProjectMeta } from "../../types";

type ViewType = "sample" | "midi" | "preset" | "project" | "favorites";

// Stable identity: `?? []` would allocate on every render and retrigger the
// MidiViewer canvas redraw.
const NO_NOTES: MidiNote[] = [];

interface AssetRowProps {
  asset: Asset;
  isSelected?: boolean;
  isMultiSelected?: boolean;
  /** When this row is part of an active multi-selection, the full selected set — dragged together. */
  dragSelection?: Asset[] | null;
  isLast?: boolean;
  viewType?: ViewType;
  onPreview?: (asset: Asset) => void;
  onOpenDetail?: (asset: Asset) => void;
  /** Row position, passed back so the handler can stay reference-stable. */
  index?: number;
  onRowClick?: (index: number, e: React.MouseEvent) => void;
  showWaveform?: boolean;
  showBpmBadge?: boolean;
  showKeyBadge?: boolean;
  showTimeBadge?: boolean;
  showFolderColumn?: boolean;
  compact?: boolean;
}

export const AssetRow = memo(function AssetRow({
  asset,
  isSelected = false,
  isMultiSelected = false,
  dragSelection = null,
  isLast = false,
  viewType = "sample",
  onPreview,
  onOpenDetail,
  index = 0,
  onRowClick,
  showWaveform = true,
  showBpmBadge = true,
  showKeyBadge = true,
  showTimeBadge = true,
  showFolderColumn = false,
  compact = false,
}: AssetRowProps) {
  useLanguage();
  const hasPreview = showWaveform && viewType !== 'preset' && viewType !== 'project';
  // The preview canvas owns time updates. Only the outgoing and incoming rows
  // need to change their styling when playback switches files.
  const { isActive, isActivePlaying, play, stop, resume } = usePlayerStore(
    useShallow((s) => ({
      isActive: s.currentAsset?.id === asset.id,
      isActivePlaying: s.currentAsset?.id === asset.id && s.isPlaying,
      play: s.play,
      stop: s.stop,
      resume: s.resume,
    })),
  );

  const qc = useQueryClient();
  const { labels, applied: appliedLabels, toggle: toggleLabel } = useAssetLabels(asset);
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const setPathPrefix = useFilterStore((s) => s.setPathPrefix);
  const setActivePage = useUiStore((s) => s.setActivePage);
  const isDetailOpenForRow = useUiStore((s) => s.detailAssetId === asset.id);
  const toggleDetail = useUiStore((s) => s.toggleDetail);
  const isEditorOpen = useUiStore((s) => s.editorAssetId !== null);
  const openEditor = useUiStore((s) => s.openEditor);
  const isDetailOpen = isDetailOpenForRow;

  const toggleSelection = useSelectionStore((s) => s.toggleId);
  // Only subscribe to whether *any* selection is active (for hover checkbox hint)
  // — avoids re-rendering every row on each selection change.
  const hasAnySelection = useSelectionStore((s) => s.selectedIds.size > 0);

  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // The three-dot button, so the menu can leave a press on it alone and let
  // the toggle below decide what that press means.
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const canPlay = asset.type !== "preset" && asset.type !== "project";
  const canOpenInDaw = asset.type === "project";

  // Start (or seek) this row at a 0–1 position along its length.
  const playFrom = (fraction: number) => {
    if (isActive) {
      const { seekTo, duration: d } = usePlayerStore.getState();
      if (seekTo && d > 0) seekTo(fraction * d);
      if (!isActivePlaying) resume();
      return;
    }
    const isEdited = isEditorOpen && asset.type === "sample";
    if (isEdited) {
      openEditor(asset.id);
    }
    const totalSec = asset.durationMs ? asset.durationMs / 1000 : 0;
    const offsetSec = totalSec > 0 ? fraction * totalSec : 0;
    if (asset.type === "sample" && !isEdited) {
      // Fire audio immediately like arrow keys do, before React state update
      audioEngine.playBuffer(asset.path, offsetSec);
    }
    play(asset, offsetSec);
    onPreview?.(asset);
  };

  const toggleRowPlayback = () => {
    if (isActive) {
      isActivePlaying ? stop() : resume();
    } else {
      playFrom(0);
    }
  };

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleRowPlayback();
  };

  // Whole row is clickable: plain click auditions, modifier clicks only select.
  const lastRowClickRef = useRef(0);
  const handleRowClick = (e: React.MouseEvent) => {
    onRowClick?.(index, e);
    if (e.metaKey || e.ctrlKey || e.shiftKey || !canPlay) return;
    // Second click of a double-click: keep playing and let onDoubleClick open details.
    const now = performance.now();
    if (now - lastRowClickRef.current < 300) return;
    lastRowClickRef.current = now;
    toggleRowPlayback();
  };

  const toggleFav = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const willBeFavorite = !asset.isFavorite;

    // Optimistically flip isFavorite on the asset in all cached lists
    qc.setQueriesData<{ assets: Asset[]; total: number } | undefined>(
      { queryKey: assetQueryKeys.all },
      (result) => {
        if (!result || !Array.isArray(result.assets)) return result;
        return {
          ...result,
          assets: result.assets.map((a) =>
            a.id === asset.id ? { ...a, isFavorite: willBeFavorite } : a,
          ),
        };
      },
    );

    // For favorites-only queries: remove the asset immediately and decrement total
    if (!willBeFavorite) {
      qc.setQueriesData<{ assets: Asset[]; total: number } | undefined>(
        {
          queryKey: assetQueryKeys.all,
          predicate: (query) => {
            // Query key shape: ['assets', 'search', filters, sort, limit, offset]
            const key = query.queryKey as unknown[];
            if (key[1] !== "search") return false;
            const filters = key[2] as Record<string, unknown> | undefined;
            return filters?.favoritesOnly === true;
          },
        },
        (result) => {
          if (!result || !Array.isArray(result.assets)) return result;
          const filtered = result.assets.filter((a) => a.id !== asset.id);
          if (filtered.length === result.assets.length) return result;
          return { assets: filtered, total: Math.max(0, result.total - 1) };
        },
      );
    }

    try {
      await assetService.toggleFavorite(asset.id);
    } finally {
      // Deliberately NOT `assetQueryKeys.all`.
      //
      // Invalidating every asset query re-runs the open list query, and the
      // list that comes back is not the list that went out: the default sort
      // is "Recently played", `increment_play_count` writes `last_played` on
      // every audition, so whatever the user was listening to is ranked first
      // by the time the refetch lands. It moves to the top, the selection
      // follows it there, and the view jumps with it — from a click on a
      // heart.
      //
      // Nothing about a favourite requires that query to run again. The flag
      // is already flipped in every cached list above, which is the whole of
      // what changed. Only two things genuinely need the server: this asset's
      // own detail row, and favourites-only lists, whose membership is what
      // was just edited.
      qc.invalidateQueries({ queryKey: assetQueryKeys.byId(asset.id) });
      qc.invalidateQueries({
        queryKey: assetQueryKeys.all,
        predicate: (query) => {
          const key = query.queryKey as unknown[];
          if (key[1] !== "search") return false;
          const filters = key[2] as Record<string, unknown> | undefined;
          return filters?.favoritesOnly === true;
        },
      });
    }
  };

  // Show the *project* folder's icon (its custom macOS Finder icon, or any
  // cover.* it has) on every file under it — not the file's immediate parent
  // directory, which usually has no artwork. Falls back to the parent dir if
  // we can't resolve the pack root yet (cache miss / asset has no packId).
  const { data: allPacks } = usePacks();
  const packRoot = (() => {
    if (asset.packId && allPacks) {
      const found = allPacks.find((p) => p.id === asset.packId);
      if (found?.rootPath) return found.rootPath;
    }
    if (!asset.path) return null;
    return parentDir(asset.path);
  })();

  // A project row leads with its DAW's mark instead of generic folder art —
  // which program a file opens in is the thing you scan this list for. It is
  // shown once: the DAW column keeps the lettered badge only for the DAWs
  // that have no mark.
  const projectDaw =
    asset.type === "project" ? ((asset.meta as ProjectMeta | undefined)?.daw ?? null) : null;
  const showsDawIcon = hasDawIcon(projectDaw);

  // The folder this file actually sits in. A "pack" is whatever folder sits
  // immediately under a watched root, which for a library organised by genre
  // is the genre: `Samples/Future House` holds 8,506 files, and sending
  // someone there when they asked to see where a sample lives is not an
  // answer. Navigation goes to the containing folder; the pack is still
  // reachable, as its own menu entry, when it is somewhere different.
  const assetFolder = (() => {
    if (!asset.path) return null;
    const norm = asset.path.replace(/\\/g, "/");
    const cut = norm.lastIndexOf("/");
    return cut > 0 ? norm.slice(0, cut) : null;
  })();

  const navigateTo = (path: string | null) => {
    if (!path) return;
    setPathPrefix(path);
    setActivePage("browser");
  };

  const goToFolder = () => navigateTo(assetFolder);

  const packName = packRoot?.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? null;
  const folderName = assetFolder?.split("/").filter(Boolean).pop() ?? null;
  const packIsElsewhere = !!packRoot && !!assetFolder && packRoot !== assetFolder;

  // "PackName/sub/folder" when the file lives under its pack, else the last
  // two path segments — enough to place the sample without the full path.
  const folderLabel = (() => {
    const norm = asset.path.replace(/\\/g, "/");
    const dir = norm.slice(0, norm.lastIndexOf("/"));
    if (packRoot) {
      const rootNorm = packRoot.replace(/\\/g, "/");
      const rootName = rootNorm.split("/").filter(Boolean).pop() ?? "";
      if (dir.startsWith(rootNorm)) return rootName + dir.slice(rootNorm.length);
    }
    return dir.split("/").filter(Boolean).slice(-2).join("/");
  })();

  const category = [asset.instrument, asset.subtype].filter(Boolean).join(" · ");
  const description = asset.type === "sample"
    ? appliedLabels.map((label) => label.name).join(" · ") || category
    : category || metadataLabel(asset.type);
  const format = [
    asset.extension.toUpperCase(),
    asset.sampleRate ? asset.sampleRate / 1000 + " kHz" : null,
  ].filter(Boolean).join(" · ");
  const channels = asset.channels === 1 ? tr("单声道") : asset.channels === 2 ? tr("立体声")
    : asset.channels ? asset.channels + tr(" 声道") : null;
  const spec = [format, channels].filter(Boolean).join(" · ");
  // Reserve the second line even while tags load or the format moves
  // to a dedicated column. Filenames stay aligned across mixed libraries.
  const details = description || asset.packName || folderName || format;
  const displayName =
    asset.type === "preset"
      ? asset.filename.replace(/\.[^.]+$/, "")
      : asset.filename;

  const Icon =
    asset.type === "midi"
      ? Cpu
      : asset.type === "preset"
        ? DocumentText
        : asset.type === "project"
          ? Element3
          : Music;

  const openInDaw = () => {
    projectService.openProject(asset).catch((err) => {
      console.error("Failed to open project in DAW:", err);
    });
  };

  const openProjectTimeline = () => {
    window.dispatchEvent(new CustomEvent("stack:open-project-timeline"));
  };

  const menuItems: ContextMenuItem[] = useMemo(() => [
    // ── Selection ──
    {
      label: isMultiSelected ? tr("Deselect") : tr("Select (add to bulk)"),
      onSelect: () => toggleSelection(asset.id),
    },
    { label: "—", disabled: true, onSelect: () => {} },
    // ── Playback / Open ──
    ...(canPlay
      ? [
          {
            label: isActivePlaying ? tr("Stop") : isActive ? tr("Resume") : tr("Play"),
            onSelect: () =>
              togglePlay({ stopPropagation: () => {} } as React.MouseEvent),
          },
        ]
      : []),
    ...(canOpenInDaw
      ? [
          {
            label: tr("Open in DAW"),
            onSelect: openInDaw,
          },
        ]
      : []),
    // ── Discovery ──
    {
      label: tr("Find similar sounds"),
      onSelect: () => useUiStore.getState().openDetail(asset.id),
      disabled: asset.type === "project",
    },
    // ── Favorites ──
    {
      label: asset.isFavorite ? tr("Remove from favorites") : tr("Add to favorites"),
      onSelect: () =>
        toggleFav({ stopPropagation: () => {} } as React.MouseEvent),
    },
    // ── Separator ──
    { label: "—", disabled: true, onSelect: () => {} },
    // ── File operations ──
    {
      label: tr("Copy file path"),
      onSelect: () => navigator.clipboard.writeText(asset.path).catch(() => {}),
    },
    {
      label: tr("Reveal in Finder"),
      onSelect: () => revealItemInDir(asset.path).catch(() => {}),
    },
    {
      label: tr("Drag to DAW"),
      onSelect: () =>
        dragService.startFileDrag([asset.path], { packRoot }).catch(() => {}),
    },
    // ── Navigation ──
    {
      label: folderName ? tr("Go to {0}", folderName) : tr("Go to folder"),
      onSelect: goToFolder,
      disabled: !assetFolder,
    },
    ...(packIsElsewhere
      ? [
          {
            label: packName ? tr("Go to pack · {0}", packName) : tr("Go to pack folder"),
            onSelect: () => navigateTo(packRoot),
          },
        ]
      : []),
    {
      label: tr("Open detail view"),
      onSelect: () => onOpenDetail?.(asset),
      disabled: !onOpenDetail,
    },
    // ── Labels ──
    { label: "—", disabled: true, onSelect: () => {} },
    ...labels.map((l) => ({
      label: l.name,
      swatch: l.color,
      checked: appliedLabels.some((a) => a.name === l.name),
      onSelect: () => {
        toggleLabel(l.name).catch(() => {});
      },
    })),
    {
      label: tr("New label…"),
      onSelect: () => setLabelModalOpen(true),
    },
  // `asset.userTags` is in here because the ticks are read from it: without
  // it the menu keeps showing the state from before the optimistic patch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [language(), asset.id, asset.isFavorite, asset.path, asset.type, asset.userTags, isActive, isActivePlaying, isMultiSelected, packRoot, onOpenDetail, labels, appliedLabels, toggleLabel]);

  const openMenuAt = (x: number, y: number) => {
    setMenu({ x, y });
  };

  return (
    <div
      className={`group st-asset flex items-center px-2 sm:px-3 ${
        canPlay ? "cursor-pointer" : ""
      } ${
        isLast ? "" : "st-divider"
      } ${
        isActivePlaying
          ? "bg-stack-fire/10"
          : isMultiSelected
            ? "bg-gray-700 ring-1 ring-inset ring-gray-600"
            : isSelected
              ? "bg-gray-700/40"
              : "hover:bg-gray-800/70"
      }`}
      style={{ height: rowHeight(compact) }}
      data-playing={isActivePlaying}
      data-preview-band={hasPreview ? (showKeyBadge || showBpmBadge ? 'music' : 'standard') : undefined}
      draggable
      onDragStart={(e) => {
        e.preventDefault();
        // If this row is part of an active multi-selection, drag the whole
        // selection together instead of just the row under the cursor.
        // Recorded so a drop onto a Favorites folder card (caught via
        // Tauri's window-level onDragDropEvent, not this callback) knows
        // which assets to add.
        const dragAssets = dragSelection && dragSelection.length > 0 ? dragSelection : [asset];
        // NOTE: startFileDrag resolves the instant the OS drag *starts*, not
        // when it ends, so we must NOT clear draggingAssets here — the drop
        // (and its clearing) is handled by FavoritesFolderStrip's
        // onDragDropEvent listener, which fires when the drag actually lands.
        useStackDropZoneStore.getState().setDraggingAssets(dragAssets);
        dragService
          .startFileDrag(dragAssets.map((a) => a.path), { packRoot })
          .catch((err) => {
            console.error("drag-out failed", err);
          });
      }}
      // Audition on PRESS, not on release.
      //
      // A click is delivered to whatever sits under the pointer when the
      // button comes back up. Anything that changes the height of what is
      // above this list between press and release — a header that renders
      // only while not loading, a hero appearing — slides every row, and the
      // click lands on the neighbour of the one that was aimed at. That is
      // the "it registered on the wrong sample" report, and no amount of
      // care inside the row can fix it, because by then the event has already
      // been addressed to the wrong element.
      //
      // Acting on pointerdown removes the window entirely: the row that was
      // under the pointer when it went down is the row that responds. It also
      // takes the press-to-release time out of the perceived latency, which
      // is how hardware samplers have always behaved.
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // Let the row's own controls — play, favourite, checkbox, menu —
        // handle their own presses.
        if ((e.target as HTMLElement).closest('button,input,a,[role="slider"]')) return;
        // The waveform owns where it was pressed, and has already started the
        // sample from there. Auditioning from the top as well is the second
        // sound in issue #15. Select the row and stop — the audition has
        // happened, it just did not happen here.
        if ((e.target as HTMLElement).closest('canvas[aria-label="Waveform"]')) {
          onRowClick?.(index, e);
          return;
        }
        handleRowClick(e);
      }}
      onDoubleClick={() => {
        if (asset.type === "project") {
          openProjectTimeline();
          return;
        }
        onOpenDetail?.(asset);
      }}
      // Decode before the click, not after it. Only keyboard navigation was
      // prefetched (the rows either side of the selection), so clicking any
      // row you had not arrowed to meant waiting for a decode before anything
      // was heard — a small delay, on every mouse-driven audition. Hovering is
      // the cheapest honest signal of intent. Skipped while the list is
      // moving, because rows sliding under a stationary cursor fire this for
      // every one they pass.
      onPointerEnter={() => {
        // Samples only. `canPlay` also covers MIDI, and a .mid handed to the
        // audio decoder is a whole-file read that always ends in
        // `EncodingError` — five of them in the recorded log, one per hover.
        if (asset.type === "sample" && !isScrollingNow())
          audioEngine.prefetch(asset.path, asset.durationMs);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenuAt(e.clientX, e.clientY);
      }}
    >
      {/* ══ CHECKBOX: leftmost column, always present ══ */}
      <div
        className={`mr-1 flex w-7 shrink-0 items-center justify-center sm:mr-2 sm:w-7 ${
          isMultiSelected || hasAnySelection
            ? "opacity-100"
            : "st-reveal"
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <Checkbox
          checked={isMultiSelected}
          onChange={() => toggleSelection(asset.id)}
          aria-label={isMultiSelected ? tr("Deselect sample") : tr("Select sample")}
        />
      </div>

      {/* ══ LEFT: Artwork · Play · Filename/Category ══ */}
      <div
        // Width comes from a custom property the header's resize handle
        // writes, so a drag restyles this cell without re-rendering the row.
        className="flex min-w-[120px] items-center gap-2 sm:min-w-[200px] sm:gap-2"
        data-column-name=""
        style={nameCellStyle}
      >
        {/* Artwork — clean, no overlay */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            goToFolder();
          }}
          style={{width:coverSize(compact),height:coverSize(compact)}}
          className="flex shrink-0 overflow-hidden rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-stack-fire"
          title={folderName ? tr("打开 {0}", folderName) : tr("打开所在文件夹")}
          aria-label={tr("Go to folder")}
        >
          {showsDawIcon ? (
            <span
              className="flex items-center justify-center rounded-md bg-gray-800"
              style={{ width: coverSize(compact), height: coverSize(compact) }}
              title={projectDaw ?? undefined}
            >
              <DawIcon daw={projectDaw} size={compact ? 14 : 18} />
            </span>
          ) : (
            <PackCover asset={asset} packRoot={packRoot} packName={asset.packName} size={coverSize(compact)} />
          )}
        </button>

        {/* Play / Open */}
        {canPlay ? (
          <button
            onClick={togglePlay}
            className={`-mx-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-gray-700/60 focus-visible:ring-1 focus-visible:ring-stack-fire ${
              isActivePlaying
                ? "text-stack-fire"
                : "text-gray-300 group-hover:text-stack-white"
            }`}
            aria-label={isActivePlaying ? tr("Stop") : tr("Play")}
          >
            <PlaybackGlyph playing={isActivePlaying} />
          </button>
        ) : canOpenInDaw ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openProjectTimeline();
            }}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${
              "text-gray-400 group-hover:text-stack-fire"
            }`}
            aria-label={tr("Open project timeline")}
            title={tr("Open project timeline")}
          >
            <Element3 size={14} variant="Linear" color="currentColor" />
          </button>
        ) : (
          <div className="h-7 w-7 sm:h-7 sm:w-7 shrink-0" />
        )}

        {/* Filename + category */}
        <div className="st-row-caption">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (asset.type === "project") {
                openProjectTimeline();
                return;
              }
              toggleDetail(asset.id);
            }}
            className={`st-filename text-left text-xs sm:text-sm font-medium focus:outline-none ${
              isActivePlaying ? "text-stack-fire" : "text-stack-white"
            }`}
            title={
              asset.type === "project"
                ? tr("Open project timeline")
                : isDetailOpen
                  ? displayName + tr(" · 收起详情")
                  : displayName + tr(" · 查看详情")
            }
            aria-label={displayName}
            aria-expanded={isDetailOpen}
          >
            <span>{displayName}</span>
          </button>
          {!compact && (
            <div
              className="st-row-meta mt-0.5 flex min-w-0 items-center gap-1.5"
            >
              <span className="truncate text-xs text-gray-400" title={details}>{details}</span>
              <LabelDots labels={appliedLabels} />
            </div>
          )}
        </div>
      </div>

      {/* ══ CENTRE: type-specific columns ══ */}
      <div data-column-absorb="" className="flex min-w-0 flex-[0.92] items-center justify-center gap-1 px-1 max-sm:flex-none sm:gap-3 sm:px-4">
        {viewType === "preset" ? (
          /* Presets: Plugin only */
          <div className="flex flex-1 items-center justify-end pr-2 text-xs sm:text-sm text-gray-300">
            {(() => {
              const synth = (asset.meta as { synth?: string } | undefined)
                ?.synth;
              if (synth)
                return <span className="text-stack-white">{synth}</span>;
              return <span className="text-gray-700">—</span>;
            })()}
          </div>
        ) : viewType === "project" ? (
          /* Projects: DAW + Date */
          <>
            <div className="flex flex-1 items-center justify-center gap-2">
              {!showsDawIcon && <DawBadge meta={asset.meta as ProjectMeta} />}
            </div>
            <div
              className="mono shrink-0 text-right text-xs sm:text-sm text-gray-400"
              style={cellWidthStyle("date")}
            >
              {formatProjectDate(asset.updatedAt)}
            </div>
          </>
        ) : (
          /* Samples / MIDI / Favorites: Waveform · Time · Key · BPM */
          <>
            {showWaveform && (
              <div data-column-wave="" className="flex-1 min-w-0 overflow-hidden items-center">
                {asset.type === "sample" ? (
                  <WaveformViewer
                    assetId={asset.id}
                    height={compact ? 18 : 24}
                    onSeek={playFrom}
                  />
                ) : asset.type === "midi" ? (
                  <MidiViewer
                    notes={(asset.meta as MidiMeta)?.pianoRoll ?? NO_NOTES}
                    height={compact ? 18 : 24}
                  />
                ) : (
                  <div className={`flex w-full items-center justify-center rounded-lg bg-gray-800 ${compact ? "h-5" : "h-9"}`}>
                    <Icon
                      size={18}
                      color="var(--color-text-muted)"
                      variant="Linear"
                    />
                  </div>
                )}
              </div>
            )}

            {showTimeBadge && (
              <div
                className="mono hidden shrink-0 text-right text-xs text-gray-300 sm:block"
                data-column-time="" style={cellWidthStyle("time")}
              >
                {formatDuration(asset.durationMs)}
              </div>
            )}

            {showKeyBadge && (
              <div
                className="mono shrink-0 text-center text-xs sm:text-sm"
                data-column-key="" style={cellWidthStyle("key")}
              >
                {asset.keyNote ? (
                  <span className="text-stack-white font-medium">
                    {formatKey(asset.keyNote, asset.keyScale)}
                  </span>
                ) : (
                  <span className="text-gray-700">—</span>
                )}
              </div>
            )}

            {showBpmBadge && (
              <div
                className="mono shrink-0 text-center text-xs sm:text-sm"
                data-column-bpm="" style={cellWidthStyle("bpm")}
              >
                {asset.bpm != null ? (
                  <span className="text-stack-white font-medium">
                    {formatBpm(asset.bpm)}
                  </span>
                ) : (
                  <span className="text-gray-700">—</span>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ══ FOLDER: optional path column ══ */}
      {showFolderColumn && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            goToFolder();
          }}
          className="hidden shrink-0 truncate pl-3 text-left text-xs text-gray-300 transition-colors hover:text-stack-white xl:block"
          data-column-folder="" style={cellWidthStyle("folder")}
          title={asset.path}
        >
          {folderLabel}
        </button>
      )}

      {hasPreview && (
        <span data-column-spec="" className="mono hidden truncate text-xs text-gray-400" title={spec}>
          {spec}
        </span>
      )}

      {/* ══ RIGHT: Favorite · More ══ */}
      <div
        className="flex min-w-[44px] shrink-0 items-center justify-end gap-0.5 sm:min-w-[50px] sm:gap-1"
        data-column-actions=""
      >
        <OrganizeButton id={asset.id} />
        <button
          onClick={toggleFav}
          className={`shrink-0 rounded-lg p-2.5 transition-colors sm:p-1.5 ${
            asset.isFavorite
              ? "text-gray-200"
              : "st-reveal text-gray-300 hover:text-stack-white"
          }`}
          title={asset.isFavorite ? tr("取消收藏") : tr("收藏")}
          aria-label={asset.isFavorite ? tr("Unfavorite") : tr("Favorite")}
        >
          {asset.isFavorite ? (
            <HeartAdd size={16} variant="Bulk" color="currentColor" />
          ) : (
            <Heart size={16} variant="Linear" color="currentColor" />
          )}
        </button>

        <button
          ref={menuButtonRef}
          onClick={(e) => {
            e.stopPropagation();
            // A toggle: the second press on the same button closes it.
            if (menu) {
              setMenu(null);
              return;
            }
            const rect = (
              e.currentTarget as HTMLButtonElement
            ).getBoundingClientRect();
            openMenuAt(rect.left, rect.bottom);
          }}
          className="hidden sm:flex shrink-0 rounded-md p-1.5 text-gray-400 transition-colors hover:bg-gray-700 hover:text-stack-white"
          title={tr("更多操作")}
          aria-label={tr("More options")}
        >
          <More size={18} variant="Linear" color="currentColor" />
        </button>
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={menuItems}
          onClose={() => setMenu(null)}
          trigger={menuButtonRef}
        />
      )}

      {labelModalOpen && (
        <LabelCreateModal
          onCreated={(name) => {
            toggleLabel(name).catch(() => {});
          }}
          onClose={() => setLabelModalOpen(false)}
        />
      )}
    </div>
  );
});
