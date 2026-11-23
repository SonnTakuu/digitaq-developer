export class ConfigError extends Error {}

const LANGS = ['en', 'zh', 'ja'];
export function parseServiceName(raw, key = 'service') {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  if (!value.includes('|') && !/^[A-Za-z]{2}:/.test(value)) return Object.fromEntries(LANGS.map((lang) => [lang, value]));
  const names = {};
  for (const part of value.split('|')) {
    const at = part.indexOf(':');
    if (at < 1) throw new ConfigError(`${key} must use lang:name segments`);
    const lang = part.slice(0, at); const name = part.slice(at + 1).trim();
    if (!LANGS.includes(lang) || !name || names[lang]) throw new ConfigError(`${key} contains an invalid language segment`);
    names[lang] = name;
  }
  return Object.fromEntries(LANGS.map((lang) => [lang, names[lang] ?? names.en ?? null]));
}
