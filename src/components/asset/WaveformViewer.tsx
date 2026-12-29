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

  // Handle the press once and let it bubble for selection only.
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onSeek || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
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
