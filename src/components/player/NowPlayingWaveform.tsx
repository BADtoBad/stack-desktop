import { tr } from '../../studio/i18n';
import { useRef } from "react";
import { usePlayerStore } from "../../stores/playerStore";
import { useStackDropZoneStore } from "../../stores/stackDropZoneStore";
import { dragService } from "../../services/dragService";
import { parentDir } from "../../utils/fileUtils";
import { WaveformViewer } from "../asset/WaveformViewer";

interface NowPlayingWaveformProps {
  assetId: string;
}

/**
 * How far the pointer travels before a press on the waveform stops meaning
 * "seek here" and starts meaning "carry this file out".
 *
 * Five pixels absorbs the wobble in an ordinary click without making the drag
 * feel sticky. There is no scrub-by-dragging on this canvas to collide with —
 * it has only ever answered a single press — so movement is free to mean this.
 */
const DRAG_THRESHOLD_PX = 5;

/**
 * The playing sample's waveform, centered in the space between the
 * file name and the key/tempo readout.
 *
 * It exists for the compact list: with row waveforms turned off there is
 * nowhere else to see the shape of what is playing or where the playhead sits.
 *
 * **It is also a drag source, and owns its own pointer handling to be one.**
 * The artwork and name block beside it could already be dragged into a DAW,
 * but the waveform is the part of the bar that looks grabbable, and reaching
 * past it to the filename is not obvious. `WaveformViewer`'s own `onSeek` is
 * deliberately not used here: that seeks on *press*, which would fire before
 * the drag could be recognised and leave the playhead jumping to wherever the
 * sample was grabbed. So the gesture is split here instead — press and
 * release seeks, press and move carries the file out.
 *
 * Moving the seek to the release does **not** reintroduce issue #15. That bug
 * was the row behind the canvas auditioning on press while the canvas seeked
 * on release, making one gesture into two sounds. Nothing sits behind this
 * canvas: the player bar has no press handler of its own, so the release is
 * the only thing that acts.
 */
export function NowPlayingWaveform({ assetId }: NowPlayingWaveformProps) {
  // `play()` resets the store's duration to 0 and it is only refilled once
  // playback reports one, which the backend does over IPC a tick later rather
  // than synchronously from a decoded buffer. For that window the seek below
  // went dead and the waveform was not clickable at all. The indexer already
  // knows how long the file is, so use that until playback says otherwise —
  // the two agree, and one of them is available immediately.
  const duration = usePlayerStore((s) =>
    s.duration > 0 ? s.duration : (s.currentAsset?.durationMs ?? 0) / 1000,
  );
  const seekTo = usePlayerStore((s) => s.seekTo);

  // Where the press landed, and whether it has become a drag. A ref rather
  // than state: nothing here should repaint the canvas mid-gesture.
  const gesture = useRef<{
    x: number;
    y: number;
    fraction: number;
    dragging: boolean;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = (e.clientX - rect.left) / rect.width;
    gesture.current = {
      x: e.clientX,
      y: e.clientY,
      fraction: Math.max(0, Math.min(1, fraction)),
      dragging: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || g.dragging) return;
    if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < DRAG_THRESHOLD_PX) return;

    // Read the asset at drag time rather than closing over it: the sample can
    // change under a held pointer when a track ends into the next one.
    const asset = usePlayerStore.getState().currentAsset;
    if (!asset) return;

    g.dragging = true;
    // Hand the OS the drag instead of the webview — the same path the rows
    // take, so the DAW receives a real file reference rather than text.
    useStackDropZoneStore.getState().setDraggingAssets([asset]);
    dragService
      .startFileDrag([asset.path], { packRoot: parentDir(asset.path) })
      .catch((err) => console.error("drag-out failed", err));
  };

  const handlePointerUp = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.dragging) return;
    if (seekTo && duration > 0) seekTo(g.fraction * duration);
  };

  return (
    <div
      className="min-w-0 max-w-[360px] flex-1 cursor-grab active:cursor-grabbing"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        gesture.current = null;
      }}
      title={tr("Click to seek · drag into your DAW")}
    >
      <WaveformViewer assetId={assetId} height={26} />
    </div>
  );
}
