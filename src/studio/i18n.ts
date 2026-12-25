import { useSyncExternalStore } from 'react';
import translations from './messages.json';

export type Language = 'zh' | 'en';
const key = 'studio:language';
const listeners = new Set<() => void>();
const initial = import.meta.env.VITE_STUDIO_DEMO === '1' ? 'en' : 'zh';
function read(): Language {
  try {
    const saved = localStorage.getItem(key);
    return saved === 'en' || saved === 'zh' ? saved : initial;
  } catch {
    return initial;
  }
}

let current = read();
const setDocumentLanguage = () => {
  document.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en';
};
setDocumentLanguage();

export const language = () => current;
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const useLanguage = () => useSyncExternalStore(subscribe, language);
function apply(next: Language) {
  if (current === next) return;
  current = next;
  setDocumentLanguage();
  listeners.forEach(notify => notify());
}
export function setLanguage(next: Language) {
  apply(next);
  try { localStorage.setItem(key, current); } catch { /* session only */ }
}
window.addEventListener('storage', e => {
  if (e.key === key || e.key == null) apply(read());
});

// Only UI message keys enter the catalog. Interpolated names, tags and
// file paths are opaque values, even if they coincide with a message.
const catalog: Record<string, string[]> = translations;
export function tr(key: string, ...args: unknown[]): string {
  const pair = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
  const text = pair ? pair[current === 'zh' ? 0 : 1] : key;
  if (!args.length) return text;
  return text.replace(/\{(\d+)\}/g, (token, n) => Number(n) < args.length ? String(args[Number(n)]) : token);
}
