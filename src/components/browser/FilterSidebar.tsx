import { metadataLabel } from '../../studio/metadataLabels';
import { tr } from '../../studio/i18n';
import { useMemo } from 'react';
import { useFilterStore, type SmartCombo } from '../../stores/filterStore';
import { ScrollArea } from '../ui/ScrollArea';
import { CHROMATIC_KEYS } from '../../utils/keyUtils';
import { useFacetCounts } from '../../hooks/useFacetCounts';
import type { AssetType, KeyScale } from '../../types';

// ─── Static config ────────────────────────────────────────────────────────────

const TYPES: Array<{ value: AssetType; label: string }> = [
  { value: 'sample',  get label() { return tr("Samples"); } },
  { value: 'midi',    label: 'MIDI' },
  { value: 'preset',  get label() { return tr("Presets"); } },
  { value: 'project', get label() { return tr("Projects"); } },
];

const SUBTYPE_GROUPS: Array<{
  label: string;
  items: Array<{ value: string; label: string }>;
}> = [
  {
    get label() { return tr("Drums"); },
    items: [
      { value: 'kick',         get label() { return tr("Kick"); } },
      { value: 'snare',        get label() { return tr("Snare"); } },
      { value: 'clap',         get label() { return tr("Clap"); } },
      { value: 'hihat',        get label() { return tr("Hi-Hat"); } },
      { value: 'open_hihat',   get label() { return tr("Open Hat"); } },
      { value: 'closed_hihat', get label() { return tr("Closed Hat"); } },
      { value: 'rimshot',      get label() { return tr("Rimshot"); } },
      { value: 'tom',          get label() { return tr("Tom"); } },
      { value: 'crash',        get label() { return tr("Crash"); } },
      { value: 'ride',         get label() { return tr("Ride"); } },
      { value: 'cymbal',       get label() { return tr("Cymbal"); } },
      { value: 'shaker',       get label() { return tr("Shaker"); } },
      { value: 'tambourine',   get label() { return tr("Tambourine"); } },
      { value: 'cowbell',      get label() { return tr("Cowbell"); } },
      { value: 'conga',        get label() { return tr("Conga"); } },
      { value: 'bongo',        get label() { return tr("Bongo"); } },
      { value: 'percussion',   get label() { return tr("Perc"); } },
    ],
  },
  {
    get label() { return tr("Bass"); },
    items: [
      { value: '808',      label: '808' },
      { value: 'sub_bass', get label() { return tr("Sub"); } },
      { value: 'reese',    get label() { return tr("Reese"); } },
      { value: 'wobble',   get label() { return tr("Wobble"); } },
    ],
  },
  {
    get label() { return tr("Synth"); },
    items: [
      { value: 'lead',  get label() { return tr("Lead"); } },
      { value: 'pad',   get label() { return tr("Pad"); } },
      { value: 'pluck', get label() { return tr("Pluck"); } },
      { value: 'stab',  get label() { return tr("Stab"); } },
      { value: 'chord', get label() { return tr("Chord"); } },
      { value: 'arp',   get label() { return tr("Arp"); } },
    ],
  },
  {
    get label() { return tr("FX"); },
    items: [
      { value: 'riser',           get label() { return tr("Riser"); } },
      { value: 'sweep',           get label() { return tr("Sweep"); } },
      { value: 'impact',          get label() { return tr("Impact"); } },
      { value: 'downlifter',      get label() { return tr("Downlifter"); } },
      { value: 'uplifter',        get label() { return tr("Uplifter"); } },
      { value: 'reverse',         get label() { return tr("Reverse"); } },
      { value: 'ambience',        get label() { return tr("Ambience"); } },
      { value: 'texture',         get label() { return tr("Texture"); } },
      { value: 'noise',           get label() { return tr("Noise"); } },
      { value: 'glitch',          get label() { return tr("Glitch"); } },
      { value: 'foley',           get label() { return tr("Foley"); } },
      { value: 'transition',      get label() { return tr("Transition"); } },
      { value: 'field_recording', get label() { return tr("Field Rec"); } },
    ],
  },
  {
    get label() { return tr("Vocal"); },
    items: [
      { value: 'hook',   get label() { return tr("Hook"); } },
      { value: 'adlib',  get label() { return tr("Ad-lib"); } },
      { value: 'choir',  get label() { return tr("Choir"); } },
      { value: 'chant',  get label() { return tr("Chant"); } },
      { value: 'rap',    get label() { return tr("Rap"); } },
      { value: 'spoken', get label() { return tr("Spoken"); } },
    ],
  },
  {
    get label() { return tr("Format"); },
    items: [
      { value: 'loop',    get label() { return tr("Loop"); } },
      { value: 'oneshot', get label() { return tr("One-shot"); } },
      { value: 'fill',    get label() { return tr("Fill"); } },
      { value: 'buildup', get label() { return tr("Buildup"); } },
      { value: 'drop',    get label() { return tr("Drop"); } },
      { value: 'break',   get label() { return tr("Break"); } },
      { value: 'intro',   get label() { return tr("Intro"); } },
      { value: 'outro',   get label() { return tr("Outro"); } },
    ],
  },
  {
    get label() { return tr("Character"); },
    items: [
      { value: 'punchy',    get label() { return tr("Punchy"); } },
      { value: 'fat',       get label() { return tr("Fat"); } },
      { value: 'tight',     get label() { return tr("Tight"); } },
      { value: 'dark',      get label() { return tr("Dark"); } },
      { value: 'bright',    get label() { return tr("Bright"); } },
      { value: 'warm',      get label() { return tr("Warm"); } },
      { value: 'hard',      get label() { return tr("Hard"); } },
      { value: 'soft',      get label() { return tr("Soft"); } },
      { value: 'distorted', get label() { return tr("Distorted"); } },
      { value: 'saturated', get label() { return tr("Saturated"); } },
      { value: 'layered',   get label() { return tr("Layered"); } },
      { value: 'dry',       get label() { return tr("Dry"); } },
      { value: 'wet',       get label() { return tr("Wet"); } },
      { value: 'pitched',   get label() { return tr("Pitched"); } },
    ],
  },
];

const SCALES: KeyScale[] = ['major', 'minor'];

// ─── Smart Combos ─────────────────────────────────────────────────────────────

const SMART_COMBOS: Array<{ value: SmartCombo; label: string; description: string; emoji: string }> = [
  {
    value: 'global_tech',
    get label() { return tr("Global Tech"); },
    get description() { return tr("World melodies + House groove (122–126 BPM)"); },
    emoji: '🌍',
  },
  {
    value: 'aggressive_color',
    get label() { return tr("Aggressive Color"); },
    get description() { return tr("Future Bass + Dubstep Glitch (high energy, synthetic)"); },
    emoji: '⚡',
  },
  {
    value: 'retro_tape',
    get label() { return tr("Retro Tape"); },
    get description() { return tr("Warm vocals + analog textures (organic, wet)"); },
    emoji: '📼',
  },
  {
    value: 'transitional_impact',
    get label() { return tr("Transitional Impact"); },
    get description() { return tr("Risers, sweeps & downlifters (FX transitions)"); },
    emoji: '🚀',
  },
  {
    value: 'rhythm_construction',
    get label() { return tr("Rhythm Construction"); },
    get description() { return tr("Drum fills + buildups at 125–152 BPM"); },
    emoji: '🥁',
  },
];

// ─── Component ────────────────────────────────────────────────────────────────

export function FilterSidebar() {
  const filters = useFilterStore((s) => s.filters);
  const toggleType = useFilterStore((s) => s.toggleType);
  const toggleInstrument = useFilterStore((s) => s.toggleInstrument);
  const toggleSubtype = useFilterStore((s) => s.toggleSubtype);
  const toggleKey = useFilterStore((s) => s.toggleKey);
  const toggleScale = useFilterStore((s) => s.toggleScale);
  const setBpmRange = useFilterStore((s) => s.setBpmRange);
  const toggleEnergyLevel = useFilterStore((s) => s.toggleEnergyLevel);
  const toggleTexture = useFilterStore((s) => s.toggleTexture);
  const toggleSpace = useFilterStore((s) => s.toggleSpace);
  const toggleRole = useFilterStore((s) => s.toggleRole);
  const applySmartCombo = useFilterStore((s) => s.applySmartCombo);
  const resetFilters = useFilterStore((s) => s.resetFilters);

  const { data: facets } = useFacetCounts();

  const subCountMap = useMemo(
    () => new Map((facets?.subtypes ?? []).map((f) => [f.value, f.count])),
    [facets?.subtypes],
  );

  const activeSubtypeCount = filters.subtypes.length;
  const activeSmartTagCount =
    filters.energyLevels.length +
    filters.textures.length +
    filters.spaces.length +
    filters.roles.length;

  return (
    <ScrollArea className="w-64 shrink-0 border-r border-gray-700 bg-gray-900">
      <div className="p-4 space-y-6">

        {/* ── Smart Combos ── */}
        <Section title={tr("Smart Combos")}>
          <div className="space-y-1">
            {SMART_COMBOS.map((combo) => (
              <button
                key={combo.value}
                onClick={() => applySmartCombo(combo.value)}
                className="group flex w-full items-start gap-2 rounded-md border border-gray-700 bg-gray-800/50 px-2.5 py-2 text-left transition-colors hover:border-stack-fire/50 hover:bg-stack-fire/5"
              >
                <span className="mt-0.5 text-sm leading-none">{combo.emoji}</span>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-gray-200 group-hover:text-stack-fire">
                    {combo.label}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-tight text-gray-500">
                    {combo.description}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </Section>

        {/* ── Type ── */}
        <Section title={tr("Type")}>
          <div className="flex flex-wrap gap-1.5">
            {TYPES.map((t) => (
              <Pill
                key={t.value}
                active={filters.types.includes(t.value)}
                onClick={() => toggleType(t.value)}
              >
                {t.label}
              </Pill>
            ))}
          </div>
        </Section>

        {/* ── BPM ── */}
        <Section title="BPM">
          <div className="flex items-center gap-2">
            <NumberInput
              value={filters.bpmMin}
              placeholder={tr("Min")}
              onChange={(v) => setBpmRange(v, filters.bpmMax)}
            />
            <span className="text-gray-500">–</span>
            <NumberInput
              value={filters.bpmMax}
              placeholder={tr("Max")}
              onChange={(v) => setBpmRange(filters.bpmMin, v)}
            />
          </div>
        </Section>

        {/* ── Key ── */}
        <Section title={tr("Key")}>
          <div className="grid grid-cols-4 gap-1.5">
            {CHROMATIC_KEYS.map((k) => (
              <Pill
                key={k}
                active={filters.keys.includes(k)}
                onClick={() => toggleKey(k)}
              >
                <span className="mono">{k}</span>
              </Pill>
            ))}
          </div>
          <div className="mt-2 flex gap-1.5">
            {SCALES.map((s) => (
              <Pill
                key={s}
                active={filters.scales.includes(s)}
                onClick={() => toggleScale(s)}
              >
                {metadataLabel(s)}
              </Pill>
            ))}
          </div>
        </Section>

        {/* ── Smart Tags ── */}
        <Section title={tr("Smart Tags")} badge={activeSmartTagCount > 0 ? activeSmartTagCount : undefined}>
          {/* Energy */}
          <div className="mb-3">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-gray-500">
              {tr("Energy")}
            </p>
            <div className="flex gap-1.5">
              {(['high', 'low'] as const).map((level) => {
                const count = (facets?.energyLevels ?? []).find((f) => f.value === level)?.count ?? 0;
                const active = filters.energyLevels.includes(level);
                return (
                  <button
                    key={level}
                    onClick={() => toggleEnergyLevel(level)}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
                      active
                        ? 'border-stack-fire bg-stack-fire/10 text-stack-fire'
                        : 'border-gray-600 text-gray-300 hover:bg-gray-700'
                    }`}
                  >
                    <span>{level === 'high' ? '⚡' : '🌊'}</span>
                    <span className="capitalize">{metadataLabel(level)}</span>
                    {count > 0 && (
                      <span className="mono text-[10px] text-gray-500">{count.toLocaleString()}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Texture */}
          <div className="mb-3">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-gray-500">
              {tr("Texture")}
            </p>
            <div className="flex gap-1.5">
              {(['organic', 'synthetic'] as const).map((tex) => {
                const count = (facets?.textures ?? []).find((f) => f.value === tex)?.count ?? 0;
                const active = filters.textures.includes(tex);
                return (
                  <button
                    key={tex}
                    onClick={() => toggleTexture(tex)}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
                      active
                        ? 'border-stack-fire bg-stack-fire/10 text-stack-fire'
                        : 'border-gray-600 text-gray-300 hover:bg-gray-700'
                    }`}
                  >
                    <span>{tex === 'organic' ? '🌿' : '🔧'}</span>
                    <span className="capitalize">{metadataLabel(tex)}</span>
                    {count > 0 && (
                      <span className="mono text-[10px] text-gray-500">{count.toLocaleString()}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Space */}
          <div className="mb-3">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-gray-500">
              {tr("Space")}
            </p>
            <div className="flex gap-1.5">
              {(['dry', 'wet'] as const).map((sp) => {
                const count = (facets?.spaces ?? []).find((f) => f.value === sp)?.count ?? 0;
                const active = filters.spaces.includes(sp);
                return (
                  <button
                    key={sp}
                    onClick={() => toggleSpace(sp)}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
                      active
                        ? 'border-stack-fire bg-stack-fire/10 text-stack-fire'
                        : 'border-gray-600 text-gray-300 hover:bg-gray-700'
                    }`}
                  >
                    <span>{sp === 'dry' ? '🏜️' : '💧'}</span>
                    <span className="capitalize">{metadataLabel(sp)}</span>
                    {count > 0 && (
                      <span className="mono text-[10px] text-gray-500">{count.toLocaleString()}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Role */}
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-gray-500">
              {tr("Role")}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {([
                { value: 'foundation', label: tr("Foundation"), emoji: '🏗️' },
                { value: 'top_end',    label: tr("Top End"),    emoji: '✨' },
                { value: 'ear_candy',  label: tr("Ear Candy"),  emoji: '🍬' },
              ] as const).map((r) => {
                const count = (facets?.roles ?? []).find((f) => f.value === r.value)?.count ?? 0;
                const active = filters.roles.includes(r.value);
                return (
                  <button
                    key={r.value}
                    onClick={() => toggleRole(r.value)}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors ${
                      active
                        ? 'border-stack-fire bg-stack-fire/10 text-stack-fire'
                        : 'border-gray-600 text-gray-300 hover:bg-gray-700'
                    }`}
                  >
                    <span>{r.emoji}</span>
                    <span>{r.label}</span>
                    {count > 0 && (
                      <span className="mono text-[10px] text-gray-500">{count.toLocaleString()}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </Section>

        {/* ── Instrument — driven entirely by live facet counts ── */}
        <Section title={tr("Instrument")}>
          <div className="space-y-0.5">
            {/* Show instruments that actually exist in the library (count > 0),
                plus any that are currently selected (so they can be deselected) */}
            {(facets?.instruments ?? [])
              .filter((f) => f.count > 0 || filters.instruments.includes(f.value))
              .map((f) => {
                const label = f.value;
                return (
                  <CheckRow
                    key={f.value}
                    label={label}
                    count={f.count}
                    checked={filters.instruments.includes(f.value)}
                    onChange={() => toggleInstrument(f.value)}
                  />
                );
              })}
            {(facets?.instruments ?? []).length === 0 && (
              <p className="text-xs text-gray-600">{tr("No instruments detected yet")}</p>
            )}
          </div>
        </Section>

        {/* ── Sound Type — grouped checkbox list with counts ── */}
        <Section
          title={tr("Sound Type")}
          badge={activeSubtypeCount > 0 ? activeSubtypeCount : undefined}
        >
          <div className="space-y-4">
            {SUBTYPE_GROUPS.map((group) => {
              // Only show items that have count > 0 or are currently selected
              const visibleItems = group.items.filter((item) => {
                const count = subCountMap.get(item.value) ?? 0;
                return count > 0 || filters.subtypes.includes(item.value);
              });
              if (visibleItems.length === 0) return null;

              const anyActive = visibleItems.some((item) =>
                filters.subtypes.includes(item.value)
              );

              return (
                <div key={group.label}>
                  <p
                    className={`mb-1 text-[10px] font-semibold uppercase tracking-widest ${
                      anyActive ? 'text-stack-fire' : 'text-gray-500'
                    }`}
                  >
                    {group.label}
                  </p>
                  <div className="space-y-0.5">
                    {visibleItems.map((item) => {
                      const count = subCountMap.get(item.value) ?? 0;
                      const checked = filters.subtypes.includes(item.value);
                      return (
                        <CheckRow
                          key={item.value}
                          label={item.label}
                          count={count}
                          checked={checked}
                          onChange={() => toggleSubtype(item.value)}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </Section>

        {/* ── Reset ── */}
        {(filters.energyLevels.length > 0 ||
          filters.textures.length > 0 ||
          filters.spaces.length > 0 ||
          filters.roles.length > 0 ||
          filters.instruments.length > 0 ||
          filters.subtypes.length > 0 ||
          filters.keys.length > 0 ||
          filters.bpmMin !== null ||
          filters.bpmMax !== null) && (
          <button
            onClick={resetFilters}
            className="w-full rounded-md border border-gray-700 py-1.5 text-xs text-gray-400 transition-colors hover:border-gray-500 hover:text-gray-200"
          >
            {tr("Clear all filters")}
          </button>
        )}

      </div>
    </ScrollArea>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Section({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: number;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-widest text-gray-500">
          {title}
        </h3>
        {badge !== undefined && (
          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-stack-fire px-1 text-[10px] font-bold text-stack-black">
            {badge}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

/** Checkbox row: [✓] Label ············ 42 */
function CheckRow({
  label,
  count,
  checked,
  onChange,
}: {
  label: string;
  count: number;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      onClick={onChange}
      className={`group flex w-full items-center gap-2 rounded px-1.5 py-1 text-left transition-colors ${
        checked ? 'bg-stack-fire/8' : 'hover:bg-gray-800'
      }`}
    >
      {/* Checkbox */}
      <span
        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border transition-colors ${
          checked
            ? 'border-stack-fire bg-stack-fire'
            : 'border-gray-600 group-hover:border-gray-400'
        }`}
      >
        {checked && (
          <svg
            viewBox="0 0 10 8"
            className="h-2 w-2 fill-none stroke-stack-black stroke-2"
          >
            <polyline points="1,4 4,7 9,1" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>

      {/* Label */}
      <span
        className={`flex-1 text-xs ${
          checked ? 'text-stack-fire' : 'text-gray-300 group-hover:text-stack-white'
        }`}
      >
        {label}
      </span>

      {/* Count */}
      <span
        className={`mono text-[11px] tabular-nums ${
          checked ? 'text-stack-fire/70' : 'text-gray-500'
        }`}
      >
        {count.toLocaleString()}
      </span>
    </button>
  );
}

function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
        active
          ? 'border-stack-fire bg-stack-fire/10 text-stack-fire'
          : 'border-gray-600 bg-transparent text-gray-300 hover:bg-gray-700'
      }`}
    >
      {children}
    </button>
  );
}

function NumberInput({
  value,
  placeholder,
  onChange,
}: {
  value: number | null;
  placeholder: string;
  onChange: (v: number | null) => void;
}) {
  return (
    <input
      type="number"
      placeholder={placeholder}
      value={value ?? ''}
      onChange={(e) => {
        const v = e.target.value === '' ? null : Number(e.target.value);
        onChange(v);
      }}
      className="mono h-8 w-full min-w-0 rounded-md border border-gray-600 bg-gray-700 px-2 text-xs text-stack-white outline-none focus:border-stack-fire"
    />
  );
}
