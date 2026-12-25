import { tr } from '../../studio/i18n';
import { useRef } from 'react';
import { useWaveformCanvas, useWaveformData } from '../../hooks/useWaveform';

interface WaveformViewerProps {
  assetId: string;
  className?: string;
  height?: number;
  /** Called with a 0–1 fraction when the user clicks to seek */
  onSeek?: (fraction: number) => void;
}

export function WaveformViewer({
  assetId,
  className = '',
  height = 40,
  onSeek,
}: WaveformViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const { data, isError } = useWaveformData(assetId);

  // A sample the backend cannot read used to draw the same flat placeholder as
  // one whose waveform has simply not been computed yet, so a file Stack could
  // not decode was indistinguishable from an empty one and from a silent one
  // (issue #21). Saying so is the whole fix: there is nothing to retry and
  // nothing the user did wrong.
  const failed = isError;

  useWaveformCanvas(canvasRef, data, assetId, height);

  // There is deliberately no sizing effect here. The canvas is stretched by
  // CSS (`absolute inset-0 h-full w-full`) and measured by the shared
  // ResizeObserver in `useWaveformCanvas`, so a row can mount without forcing
  // a layout — which, multiplied by every row a fling passes, is the
  // difference between a smooth list and a stuttering one.

  /**
   * Seek on PRESS, for the same reason the row auditions on press — and
   * because doing it on release made one gesture into two sounds.
   *
   * The row around this canvas starts the sample from the top on
   * `pointerdown`. Seeking here on `click` meant the press went up to the row
   * and played from 0, and then the release played again from wherever the
   * pointer was: issue #15, "sound plays once on click and again on release".
   * The `stopPropagation` that used to sit here was on the click, which is far
   * too late — by then the press had already bubbled and been acted on.
   *
   * Claiming the press instead fixes it and makes the waveform behave like
   * every other control in the app. The row still gets its selection: the
   * press is not stopped, and `AssetRow` recognises a press on a waveform and
   * selects without auditioning.
   */
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onSeek || e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = (e.clientX - rect.left) / rect.width;
    onSeek(Math.max(0, Math.min(1, fraction)));
  };

  return (
    <div
      className={`relative w-full ${className}`}
      style={{ height }}
    >
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full ${onSeek ? 'cursor-pointer' : ''}`}
        onPointerDown={handlePointerDown}
        aria-label={tr("Waveform")}
      />
      {failed && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
          title={tr("Stack could not decode this file")}
        >
          <span className="rounded border border-gray-700 bg-gray-800/85 px-1.5 py-0.5 text-[10px] uppercase tracking-widest text-gray-400">
            {tr("couldn&rsquo;t decode")}
          </span>
        </div>
      )}
    </div>
  );
}
