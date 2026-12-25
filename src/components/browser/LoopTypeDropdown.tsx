import { tr, language } from '../../studio/i18n';
import { useFilterStore } from '../../stores/filterStore';
import { useFacetCounts } from '../../hooks/useFacetCounts';

const options = [
  ['oneshot', 'One Shot', '单次'],
  ['loop', 'Loop', '循环'],
] as const;
export function LoopTypeDropdown() {
  const types = useFilterStore((s) => s.filters.loopTypes);
  const set = useFilterStore((s) => s.setLoopTypes);
  const { data } = useFacetCounts();
  return (
    <div role="group" aria-label={tr("播放类型")} className="st-loop">
      {options.map(([key, en, zh]) => {
        const on = types.includes(key);
        const count = data?.loopTypes.find((f) => f.value === key)?.count;
        return (
          <button
            key={key}
            aria-pressed={on}
            title={(language() === 'zh' ? zh + ' · ' + en : en) + (count == null ? '' : ' · ' + count.toLocaleString() + ' ' + tr('条'))}
            onClick={() => set(on ? [] : [key])}
          >
            {en}
            {language() === 'zh' && <span>{zh}</span>}
          </button>
        );
      })}
    </div>
  );
}
