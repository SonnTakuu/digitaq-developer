import { readFileSync } from 'node:fs';

function readJSON(file) {
  return JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
}

export const modules = readJSON('./modules.json');
export const schema = [
  ...readJSON('./schema.json'),
  ...modules.flatMap(name => readJSON(`../modules/${name}/config.json`)),
];

export function withDefaults(env = process.env) {
  const values = {};
  for (const { name, default: value } of schema) {
    values[name] = env[name] === undefined || env[name] === '' ? value : env[name];
  }
  return values;
}
