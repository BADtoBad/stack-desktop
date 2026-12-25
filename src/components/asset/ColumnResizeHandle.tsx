import { tr } from '../../studio/i18n';
/**
 * The grab edge on a column header cell. Rendered in the header only — never
 * in a row, which is what keeps `AssetRow`'s memo boundary and its props
 * untouched by a drag.
 *
 * The one rect read of the whole interaction happens on `pointerdown`, on the
 * header's own cells. Nothing measures a row, and nothing re-renders: every
 * frame is a single custom-property write on the root element.
 */
import { useCallback, useEffect, useRef } from 'react';
import {
  COLUMN_DEFS,
  applyWidth,
  clampWidth,
  currentWidth,
  resetColumnWidth,
  saveColumnWidths,
  type ColumnId,
} from '../../utils/columnWidths';

/** How far one arrow press moves the edge; shift is the fine adjustment. */
const NUDGE = 8;
const FINE_NUDGE = 1;

interface DragState {
  startX: number;
  startW: number;
  min: number;
  max: number;
  /** The saved preference can be wider than the space available now. */
  original: number | null;
  last: number;
}

/** A preview has a bounded width. Resize into the spare space to its
 * right, including the part of the path that can be truncated. */
function slackBeside(handle: HTMLElement): number {
  const band = handle.closest('[data-column-header]');
  if (band?.hasAttribute('data-preview-band')) {
    const folder = band.querySelector<HTMLElement>('[data-column-folder]');
    // Wide bands share the free space among auto margins. Only the header
    // is measured, once at the start of a resize, never the virtual rows.
    let free = 0;
    const cells = band.querySelectorAll<HTMLElement>(
      '[data-column-time], [data-column-key], [data-column-bpm], ' +
      '[data-column-folder], [data-column-spec], [data-column-actions]'
    );
    for (const cell of cells) free += parseFloat(getComputedStyle(cell).marginLeft) || 0;
    const path = folder ? folder.getBoundingClientRect().width - COLUMN_DEFS.folder.min : 0;
    return free + Math.max(0, path);
  }
  const centre = band?.querySelector('[data-column-absorb]') as HTMLElement | null;
  if (!centre) return 0;
  const style = getComputedStyle(centre);
  const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  let used = 0;
  for (const child of Array.from(centre.children) as HTMLElement[]) {
    used += child.getBoundingClientRect().width;
  }
  const free = centre.getBoundingClientRect().width - pad - used;
  return Math.max(0, free);
}

export function ColumnResizeHandle({ col }: { col: ColumnId }) {
  const drag = useRef<DragState | null>(null);
  const frame = useRef<number | null>(null);
  const pointerX = useRef(0);
  const escape = useRef<((e: KeyboardEvent) => void) | null>(null);

  const stopFrame = () => {
    if (frame.current != null) cancelAnimationFrame(frame.current);
    frame.current = null;
  };

  // The cursor is held on the root for the length of the drag: the hit area is
  // ten pixels wide and the pointer outruns it constantly, which otherwise
  // flickers between the resize cursor and whatever is underneath.
  const setDragCursor = (on: boolean) => {
    const root = document.documentElement;
    root.style.cursor = on ? 'col-resize' : '';
    root.style.userSelect = on ? 'none' : '';
  };

  const applyDrag = useCallback((state: DragState) => {
    const raw = state.startW + pointerX.current - state.startX;
    const next = clampWidth(col, Math.min(state.max, Math.max(state.min, raw)));
    if (next === state.last) return;
    state.last = next;
    applyWidth(col, next);
  }, [col]);

  const finish = useCallback((commit: boolean) => {
    const state = drag.current;
    if (!state) return;
    // A quick drag can end before the next animation frame.
    if (commit && frame.current != null) applyDrag(state);
    stopFrame();
    drag.current = null;
    setDragCursor(false);
    if (escape.current) window.removeEventListener('keydown', escape.current, true);
    escape.current = null;
    if (commit) saveColumnWidths();
    else if (state.original != null) {
      applyWidth(col, state.original);
      saveColumnWidths();
    } else resetColumnWidth(col);
  }, [applyDrag, col]);

  useEffect(() => () => {
    stopFrame();
    setDragCursor(false);
    if (escape.current) window.removeEventListener('keydown', escape.current, true);
  }, []);

  const begin = (el: HTMLElement, clientX: number) => {
    const cell = el.parentElement;
    const stored = currentWidth(col);
    const startW = cell?.getBoundingClientRect().width ?? stored ?? COLUMN_DEFS[col].min;
    const limit = COLUMN_DEFS[col];
    const max = col === 'name' ? Math.min(limit.max, startW + slackBeside(el)) : limit.max;
    drag.current = {
      startX: clientX,
      startW,
      min: limit.min,
      max: Math.max(limit.min, max),
      original: stored,
      last: startW,
    };
    setDragCursor(true);
    // Escape has to be heard at the window: dragging gives the handle pointer
    // capture, not focus, so its own key handler never sees the press.
    escape.current = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      finish(false);
    };
    window.addEventListener('keydown', escape.current, true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    pointerX.current = e.clientX;
    if (frame.current != null) return;
    // Pointer events arrive faster than the screen redraws, so they are
    // coalesced into one write per frame rather than one per event.
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (drag.current) applyDrag(drag.current);
    });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    begin(el, e.clientX);
    el.setPointerCapture(e.pointerId);
  };

  const nudge = (el: HTMLElement, direction: 1 | -1, fine: boolean) => {
    const step = (fine ? FINE_NUDGE : NUDGE) * direction;
    const from = el.parentElement?.getBoundingClientRect().width ?? COLUMN_DEFS[col].min;
    const delta = col === 'name' && step > 0 ? Math.min(step, slackBeside(el)) : step;
    if (!delta) return;
    applyWidth(col, from + delta);
    saveColumnWidths();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    // `useKeyboard` owns the window-level arrows: left and right skip through
    // the sample being auditioned. Without this the edge moves and the
    // playhead jumps with it.
    e.preventDefault();
    e.stopPropagation();
    nudge(e.currentTarget, e.key === 'ArrowRight' ? 1 : -1, e.shiftKey);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={tr("Resize {0} column", COLUMN_DEFS[col].label)}
      tabIndex={0}
      title={col === 'name' ? tr("拖动调整文件名列宽，双击恢复自动宽度") : tr("拖动调整列宽，双击恢复默认宽度")}
      className="group/handle absolute inset-y-0 -right-[5px] z-20 flex w-[10px] cursor-col-resize touch-none select-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => finish(true)}
      onLostPointerCapture={() => finish(true)}
      onKeyDown={onKeyDown}
      onDoubleClick={(e) => {
        e.stopPropagation();
        resetColumnWidth(col);
      }}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <div className={`pointer-events-none mx-auto my-auto h-3.5 w-px transition-colors group-hover/handle:bg-stack-fire group-focus-visible/handle:bg-stack-fire ${
        col === 'name' ? 'bg-gray-600' : 'bg-transparent'
      }`} />
    </div>
  );
}
