import { metadataLabel } from '../../studio/metadataLabels';
import { tr, language } from '../../studio/i18n';
import { useMemo, useState } from 'react';
import {
  Dropdown,
  DropdownDivider,
  DropdownActions,
  DropdownClear,
  DropdownClose,
} from '../ui/Dropdown';
import { Checkbox } from '../ui/Checkbox';
import { SearchNormal } from '../ui/icons';
import type { FacetCount } from '../../services/assetService';

interface FacetDropdownProps {
  /** Dropdown label when nothing is selected, e.g. "Instrument". */
  title: string;
  options: FacetCount[];
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
  /** Pack IDs have separate display names. Search aliases never replace editable text. */
  labels?: Record<string, string>;
  searchLabels?: Record<string, string>;
  editableValues?: boolean;
  /** Show a filter box once the list is longer than this. */
  searchThreshold?: number;
  /**
   * Cap on rendered rows. The list isn't virtualized, and a Splice library has
   * ~1,800 packs — rendering them all locks the dropdown open for a second.
   * Anything beyond the cap is reachable through the filter box.
   */
  maxVisible?: number;
}

/**
 * Multi-select facet list with counts — the shared shape behind the
 * Instrument and Genre filters.
 */
export function FacetDropdown({
  title,
  options,
  selected,
  onToggle,
  onClear,
  labels,
  searchLabels,
  editableValues = false,
  searchThreshold = 12,
  maxVisible = 400,
}: FacetDropdownProps) {
  const [filter, setFilter] = useState('');
  const display = (value: string) =>
    labels && Object.hasOwn(labels, value) ? labels[value] : editableValues ? value : metadataLabel(value);

  // Keep a selected value visible even when the current filters drop it to
  // zero, otherwise it becomes impossible to untick.
  const live = useMemo(
    () => options.filter((f) => f.count > 0 || selected.includes(f.value)),
    [options, selected],
  );

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return live;
    return live.filter(
      ({ value }) =>
        value.toLowerCase().includes(q) ||
        display(value).toLowerCase().includes(q) ||
        (searchLabels && Object.hasOwn(searchLabels, value) && searchLabels[value].toLowerCase().includes(q)),
    );
  }, [live, filter, labels, searchLabels, editableValues, language()]);

  const visible = shown.length > maxVisible ? shown.slice(0, maxVisible) : shown;
  const hiddenCount = shown.length - visible.length;

  const isActive = selected.length > 0;
  const label = isActive
    ? selected.length === 1
      ? display(selected[0])
      : `${title} · ${selected.length}`
    : title;

  return (
    <Dropdown label={label} active={isActive} minWidth={260}>
      {(close) => (
        <>
      {live.length > searchThreshold && (
        <div className="border-b border-gray-700/70 p-2">
          <div className="flex h-8 items-center gap-2 rounded-md border border-gray-700 bg-gray-900 px-2.5">
            <SearchNormal size={13} color="var(--color-text-muted)" variant="Linear" />
            <input
              autoFocus
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={tr("搜索{0}", title)}
              className="w-full bg-transparent text-xs text-stack-white outline-none placeholder:text-gray-400"
            />
          </div>
        </div>
      )}

      <div className="max-h-72 overflow-y-auto py-1">
        {shown.length === 0 && (
          <p className="px-4 py-3 text-sm text-gray-400">
            {live.length === 0 ? tr("暂无{0}", title) : tr("没有匹配项")}
          </p>
        )}
        {visible.map((f) => {
          const active = selected.includes(f.value);
          return (
            <label
              key={f.value}
              className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2 text-sm transition-colors ${
                active ? 'text-stack-fire' : 'text-gray-300 hover:bg-gray-800 hover:text-stack-white'
              }`}
            >
              <Checkbox
                checked={active}
                onChange={() => onToggle(f.value)}
                aria-label={display(f.value)}
              />
              <span className="flex-1 truncate text-left">
                {display(f.value)}
              </span>
              <span
                className={`mono text-xs tabular-nums ${active ? 'text-stack-fire/70' : 'text-gray-400'}`}
              >
                {f.count.toLocaleString()}
              </span>
            </label>
          );
        })}
        {hiddenCount > 0 && (
          <p className="px-4 py-2 text-xs text-gray-400">
            {tr("另有")} {hiddenCount.toLocaleString()} {tr("项，可输入关键词缩小范围")}
          </p>
        )}
      </div>

      <DropdownDivider />
      <DropdownActions>
        {isActive ? <DropdownClear onClick={onClear} /> : <span />}
        <DropdownClose onClick={close} />
      </DropdownActions>
        </>
      )}
    </Dropdown>
  );
}
