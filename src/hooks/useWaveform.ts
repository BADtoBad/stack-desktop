import { useQuery } from '@tanstack/react-query';
import { type RefObject, useLayoutEffect } from 'react';
import { usePlayerStore } from '../stores/playerStore';
import { previewPeaks } from '../utils/previewPeaks';
import { assetService } from '../services/assetService';
import { assetQueryKeys } from './useAssets';
import { subscribeToTheme } from './useThemeEpoch';
import { waitForScrollSettled } from './useScrollActivity';

/**
 * A waveform that is not cached yet makes the backend decode the file to build
 * one, so a fast flick through an un-analysed folder would queue one decode
 * per row it passed. The wait lives inside the query function rather than on
 * `enabled`, so no component subscribes to the scroll state and nothing
 * re-renders when it changes. A waveform react-query already holds is returned
 * instantly either way — only a genuine fetch waits.
 */
export function useWaveformData(id: string | null) {
  return useQuery({
    queryKey: id ? assetQueryKeys.waveform(id) : ['waveform', 'null'],
    queryFn: async () => {
      if (!id) return new Uint8Array();
      await waitForScrollSettled();
      return previewPeaks(await assetService.getWaveform(id));
    },
    enabled: Boolean(id),
    staleTime: Infinity,
    // A file that will not decode will not decode three times either, and
    // every attempt is a full read plus a decode on a background thread. The
    // verdict is kept for the session the way a cached waveform is, so
    // scrolling back past a broken row does not re-attempt it.
    retry: false,
    retryOnMount: false,
  });
}

type Palette = { played: string; idle: string; placeholder: string };

let palette: Palette | null = null;

function colors(): Palette {
  if (!palette) {
    const cs = getComputedStyle(document.documentElement);
    const read = (name: string, fallback: string) => (cs.getPropertyValue(name) || fallback).trim();
    palette = {
      played: `rgb(${read('--stack-fire', '242 97 63')})`,
      idle: `rgb(${read('--wave-idle', '88 88 99')})`,
      placeholder: `rgb(${read('--gray-700', '36 36 36')})`,
    };
  }
  return palette;
}

subscribeToTheme(() => {
  palette = null;
});

// One observer for every canvas in the app. N observers for N rows is itself
// a per-mount cost, and the callback hands us `contentRect` — the size we
// need, already measured, without asking the layout engine again.
type SizeHandler = (width: number, height: number) => void;
const sizeHandlers = new WeakMap<Element, SizeHandler>();
let sharedObserver: ResizeObserver | null = null;

function observeSize(el: Element, handler: SizeHandler): () => void {
  if (!sharedObserver) {
    sharedObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) sizeHandlers.get(entry.target)?.(width, height);
      }
    });
  }
  sizeHandlers.set(el, handler);
  sharedObserver.observe(el);
  return () => {
    sizeHandlers.delete(el);
    sharedObserver?.unobserve(el);
  };
}

// Most thumbnails in a list share a width. Seed newly mounted rows without
// forcing a layout, then let the observer correct the guess if needed.
const widths = new Map<number, number>();
type Playback = ReturnType<typeof usePlayerStore.getState>;

export function useWaveformCanvas(
  ref: RefObject<HTMLCanvasElement>,
  data: Uint8Array | undefined,
  assetId: string,
  height: number
) {
  useLayoutEffect(() => {
    const element = ref.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    const canvas = element;
    const ctx = context;
    let bars = new Uint8Array();
    let colored = 0;
    let width = 0;
    let h = height;
    let ink = colors();

    function paint(from: number, to: number, color: string) {
      if (from >= to) return;
      ctx.fillStyle = color;
      for (let i = from; i < to; i++) {
        const x = Math.floor((i * width) / bars.length);
        const end = Math.floor(((i + 1) * width) / bars.length);
        ctx.fillRect(x, Math.floor((h - bars[i]) / 2), end - x - 1, bars[i]);
      }
    }

    function update(state: Playback) {
      const live = state.currentAsset?.id === assetId && state.isPlaying && state.duration > 0;
      const next = live
        ? Math.min(
            bars.length,
            Math.max(0, Math.floor((state.currentTime / state.duration) * bars.length))
          )
        : 0;
      if (next === colored) return;
      // Touch only bars crossed since the last tick, including seeks and resets.
      if (next > colored) paint(colored, next, ink.played);
      else paint(next, colored, ink.idle);
      colored = next;
    }

    function render() {
      if (width < 3 || h < 2) return;
      ink = colors();
      // One backing pixel per CSS pixel is enough for these integer-aligned bars.
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== h) canvas.height = h;
      ctx.clearRect(0, 0, width, h);
      colored = 0;
      if (!data?.length) {
        ctx.fillStyle = ink.placeholder;
        ctx.fillRect(0, Math.floor(h / 2), width, 1);
        return;
      }
      bars = new Uint8Array(Math.floor(width / 3));
      for (let i = 0; i < bars.length; i++) {
        const first = Math.floor((i * data.length) / bars.length);
        const last = Math.max(first + 1, Math.floor(((i + 1) * data.length) / bars.length));
        let peak = 0;
        for (let j = first; j < last; j++) peak = Math.max(peak, data[j]);
        bars[i] = Math.max(2, Math.round((peak / 255) * h));
      }
      paint(0, bars.length, ink.idle);
      update(usePlayerStore.getState());
    }

    function resize(w: number, measuredHeight: number) {
      const nextW = Math.round(w);
      const nextH = Math.round(measuredHeight);
      if (width === nextW && h === nextH) return;
      width = nextW;
      h = nextH;
      widths.set(height, width);
      render();
    }

    resize(widths.get(height) ?? 0, height);
    const unobserve = observeSize(canvas, resize);
    const unsubscribeTheme = subscribeToTheme(render);
    const unsubscribe = usePlayerStore.subscribe((state, previous) => {
      if (state.currentAsset?.id === assetId || previous.currentAsset?.id === assetId)
        update(state);
    });
    return () => {
      unsubscribe();
      unsubscribeTheme();
      unobserve();
    };
  }, [ref, data, assetId, height]);
}
