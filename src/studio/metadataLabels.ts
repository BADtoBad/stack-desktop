import aliases from './bilingual.json';
import { tr } from './i18n';

// The database and filter state always use the original metadata tokens.
const names: Record<string, string> = {
  drum: 'Drums', fx: 'FX', midi: 'MIDI', edm: 'EDM', ethnic: 'World / Ethnic',
  oneshot: 'One Shot', one_shot: 'One Shot', sub_bass: 'Sub bass', field_recording: 'Field recording',
  lofi: 'Lo-fi', lo_fi: 'Lo-fi', songstarter: 'Songstarter', bpm: 'BPM',
};
export function metadataLabel(raw: string) {
  const key = raw.toLowerCase();
  const title = Object.hasOwn(names, key) ? names[key] : (raw.charAt(0).toUpperCase() + raw.slice(1)).replaceAll('_', ' ');
  return tr(title);
}

const tags: Record<string, string[]> = aliases;
// Aliases are search terms only. Display and edit the actual library value.
export function tagSearchTerms(tag: string): string[] {
  return Object.hasOwn(tags, tag) ? [tag, ...tags[tag]] : [tag];
}
