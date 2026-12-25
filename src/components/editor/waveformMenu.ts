import { tr } from '../../studio/i18n';
import { editorEngine } from '../../services/editorEngine';
import { useEditorStore, WAVE_COLORS, type WaveStyle } from '../../stores/editorStore';
import type { ContextMenuItem } from '../ui/ContextMenu';

export interface WaveformMenuActions {
  addCue: (pos: number) => void;
  removeCue: (id: string) => void;
  zoomTo: (z: number, at: number) => void;
  zoom: number;
  waveColor: string;
  waveStyle: WaveStyle;
  setWaveColor: (c: string) => void;
  setWaveStyle: (s: WaveStyle) => void;
  showBeatGrid: boolean;
  setShowBeatGrid: (v: boolean) => void;
  hasBpm: boolean;
}

/**
 * Assembles the right-click menu for the editor waveform: cue + loop
 * actions, zoom, and waveform appearance (color / style).
 */
export function buildWaveformMenu(
  posSec: number,
  cues: { id: string; position: number }[],
  loopStart: number,
  loopEnd: number,
  loopOn: boolean,
  a: WaveformMenuActions
): ContextMenuItem[] {
  const SEP: ContextMenuItem = { label: '—', disabled: true, onSelect: () => {} };
  return [
    { label: tr("Add cue at {0}s", posSec.toFixed(2)), onSelect: () => a.addCue(posSec) },
    {
      label: tr("Remove nearest cue"),
      disabled: !cues.length,
      onSelect: () => {
        if (!cues.length) return;
        const nearest = cues.reduce((x, y) =>
          Math.abs(x.position - posSec) < Math.abs(y.position - posSec) ? x : y
        );
        a.removeCue(nearest.id);
      },
    },
    SEP,
    {
      label: tr("Set loop start here"),
      onSelect: () => editorEngine.setLoop(true, posSec, Math.max(loopEnd, posSec + 0.05)),
    },
    {
      label: tr("Set loop end here"),
      onSelect: () => editorEngine.setLoop(true, Math.min(loopStart, posSec - 0.05), posSec),
    },
    { label: tr("Clear loop"), disabled: !loopOn, onSelect: () => editorEngine.setLoop(false) },
    SEP,
    { label: tr("Zoom in"), onSelect: () => a.zoomTo(a.zoom * 1.5, posSec) },
    { label: tr("Zoom out"), onSelect: () => a.zoomTo(a.zoom / 1.5, posSec) },
    { label: tr("Reset view"), onSelect: () => useEditorStore.getState().resetView() },
    SEP,
    ...WAVE_COLORS.map((c) => ({
      label: tr("{0}Color · {1}", a.waveColor.toLowerCase() === c.hex.toLowerCase() ? '● ' : '  ', c.name),
      onSelect: () => a.setWaveColor(c.hex),
    })),
    SEP,
    {
      label: tr("{0}Style · Filled", a.waveStyle === 'filled' ? '● ' : '  '),
      onSelect: () => a.setWaveStyle('filled'),
    },
    {
      label: tr("{0}Style · Line", a.waveStyle === 'line' ? '● ' : '  '),
      onSelect: () => a.setWaveStyle('line'),
    },
    SEP,
    {
      label: tr("{0}Beat grid{1}", a.showBeatGrid ? '● ' : '  ', a.hasBpm ? '' : ' (track has no BPM)'),
      disabled: !a.hasBpm,
      onSelect: () => a.setShowBeatGrid(!a.showBeatGrid),
    },
  ];
}
