import { tr } from './i18n';
// Single-stroke silhouettes shared by the tree, heading, editor and scope chip.
const sounds = {
  list: ['归类单', 'M3 5h13M3 10h9M3 15h6M16 17V8l5-1v4l-5 1M16 17a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0Z'],
  film: ['电影', 'M3 4h18v16H3zM7 4v16M17 4v16M7 12h10M3 9h4m10 0h4M3 15h4m10 0h4'],
  rise: ['渐强', 'M3 19c8 0 13-5 17-15M12 6l8-2 1 8'],
  hit: ['冲击', 'M12 2l2 6 6-4-3 6 5 2-6 2 3 7-7-5-6 5 2-7-6-2 6-2-3-6 5 4z'],
  spark: ['强调', 'M10 4c1 7 2 8 8 9-6 1-7 2-8 9-1-7-2-8-8-9 6-1 7-2 8-9ZM18 2v6m-3-3h6'],
  switch: ['转场', 'M3 8h17l-4-4M21 16H4l4 4'],
  swoosh: ['掠过', 'M2 16C10 16 14 4 22 5 16 8 13 22 2 16ZM3 10l5-2M12 20l5-4'],
  fall: ['下坠', 'M3 5c8 0 13 5 17 15M12 18l8 2 1-8'],
  bass: ['低频', 'M4 10v4m4-8v12m4-15v18m4-14v10m4-7v4'],
  wave: ['环境声', 'M2 13h3l2-6 3 12 4-16 3 13 2-5h3'],
  tree: ['森林', 'M12 2L5 11h3l-5 7h18l-5-7h3zM12 18v4'],
  leaf: ['自然', 'M5 18C1 10 8 5 21 3c0 14-6 20-16 15ZM3 21l12-11'],
  room: ['室内', 'M3 11l9-8 9 8M5 10v11h14V10M10 21v-7h4v7'],
  wind: ['风', 'M3 8h9a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2.5-2.5M4 16h9a3 3 0 1 1-3 3'],
  rain: ['雨', 'M5 15a4.5 4.5 0 0 1 1-9 6 6 0 0 1 11 2 4 4 0 0 1 2 7M9 14l-2 6m7-6-2 6m6-3-1 3'],
  bolt: ['雷电', 'M14 2 4 14h7l-1 8 10-12h-7z'],
  water: ['水', 'M12 2C8 8 5 11 5 15a7 7 0 0 0 14 0c0-4-3-7-7-13ZM9 15q0 2 2 3'],
  planet: ['科幻', 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM4 12C-7 25 30 8 20 6'],
  signal: ['信号', 'M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14'],
  gear: ['机械', 'M9 5l1-3h4l1 3 3 1 2 1 2 4-3 2v2l1 3-4 3-3-2h-2l-3 2-4-3 1-3v-2l-3-2 2-4 2-1zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z'],
  target: ['武器', 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM2 12h6m8 0h6M12 2v6m0 8v6'],
  car: ['交通', 'M3 11l3-7h12l3 7v7H3zM3 11h18M6 15h2m8 0h2M5 18v3m14-3v3'],
  mic: ['拟音与人声', 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8'],
  drum: ['鼓与打击', 'M3 10q9 4 18 0v9q-9 4-18 0zM7 12l4 8 5-8 3 8M4 3l8 5m8-6-4 5'],
  note: ['旋律', 'M9 17V6l12-3v12M9 10l12-3M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0ZM21 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0Z'],
  keys: ['键盘', 'M2 5h20v14H2zM7 5v8h2V5m6 0v8h2V5M8 13v6m8-6v6'],
  guitar: ['吉他', 'M13 8q-5-3-6 3c-7 0-6 10 1 10q5 0 5-5 6-1 3-6l5-5-2-2-6 5ZM10 14a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM10 13l8-8'],
  pad: ['氛围', 'M2 7c6-7 14 7 20 0M2 12c6-7 14 7 20 0M2 17c6-7 14 7 20 0'],
  loop: ['循环', 'M18 3l3 4-3 4M21 7H8q-5 0-5 5M6 21l-3-4 3-4M3 17h13q5 0 5-5'],
  layers: ['图层', 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5'],
} as const;
type IconId = keyof typeof sounds;
const rules: [IconId, RegExp][] = [
  ['swoosh', /whoo?sh|swoosh|掠过/], ['rise', /riser|蓄势|渐强/], ['fall', /downer|suckback|下坠/],
  ['bass', /boom|braam|bass|贝斯|低频/], ['hit', /impact|\bhits?\b|冲击|重击/],
  ['spark', /stinger|强调|superhero|英雄/], ['switch', /transition|转场|teleport|传送/],
  ['bolt', /thunder|雷|超能力/], ['rain', /rain|雨/], ['wind', /wind|风声/],
  ['water', /water|river|sink|bath|水|河流/], ['tree', /forest|森林/], ['leaf', /nature|自然|公园/],
  ['room', /indoors|roomtone|室内|街景|校园|door/], ['signal', /signal|device|信号|通信/],
  ['gear', /mech|gear|machine|机械|齿轮|蒸汽/], ['target', /weapon|武器/],
  ['car', /vehicle|交通|汽车/], ['planet', /sci[- ]?fi|科幻|space|太空|飞船|空间站/],
  ['drum', /drum|kick|snare|perc|clap|hat\b|鼓|打击/], ['keys', /piano|keys|钢琴|键盘/],
  ['guitar', /guitar|吉他/], ['note', /music|melod|旋律|配乐/], ['pad', /pad|atmosphere|氛围/],
  ['mic', /foley|vocal|拟音|人声|布料/], ['loop', /loop|循环/],
  ['film', /film|电影|视频|trailer|预告/], ['wave', /ambien|环境声/], ['layers', /texture|材质/],
];
function resolve(name: string, icon?: string | null): IconId {
  if (icon && Object.hasOwn(sounds, icon)) return icon as IconId;
  const title = name.trim().toLowerCase();
  return rules.find(([, test]) => test.test(title))?.[0] ?? 'list';
}
type Props = { name: string; icon?: string | null; color?: string; size?: number };
export function SoundIcon({ name, icon, color = 'currentColor', size = 16 }: Props) {
  const key = resolve(name, icon);
  return (
    <svg data-sound-icon={key} aria-hidden width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={sounds[key][1]} />
    </svg>
  );
}

export function IconPicker({ name, icon, color, onChange }: Props & { onChange: (id: string | null) => void }) {
  const label = sounds[resolve(name, icon)][0];
  return (
    <div className="st-picker" role="group" aria-label={tr("归类单图标")}>
      <div className="st-line">
        <span>{tr("图标")}</span>
        <button type="button" aria-pressed={!icon} onClick={() => onChange(null)}>{tr("自动匹配")}</button>
        <span style={{color}}><SoundIcon name={name} icon={icon} />{tr(label)}</span>
      </div>
      <div className="st-symbols">
        {Object.entries(sounds).map(([id, [title]]) => (
          <button type="button" key={id} title={tr(title)} aria-label={tr(title)}
            aria-pressed={icon === id} onClick={() => onChange(id)}>
            <SoundIcon name="" icon={id} size={18} color={icon === id ? color : undefined}/>
          </button>
        ))}
      </div>
    </div>
  );
}
