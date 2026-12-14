import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Read the clerk's authoritative files, not lane assignees and not release
// estimates. Only the seat is exposed; no paths, notes or document text.
export function readReleaseOwners(root, ticketIds) {
  const result = Object.create(null);
  if (!root) return result;
  const read = path => {
    const st = lstatSync(path);
    if (!st.isFile() || st.size > 2_000_000) return '';
    return readFileSync(path, 'utf8');
  };
  let ownership;
  try { ownership = JSON.parse(read(join(root, 'tools', 'clerk', '工单归属表.json'))); }
  catch { return result; }
  const seats = new Map();
  for (const id of ticketIds) {
    const file = ownership?.[id]?.版本单;
    if (typeof file !== 'string' || !/^[^./\\][^/\\]*\.md$/u.test(file)) continue;
    if (!seats.has(file)) {
      let seat = null;
      try { seat = /^负责人\s*[＝=]\s*(vl-[1-3])\s*$/m.exec(read(join(root, 'handover', '版本单', file)))?.[1] ?? null; }
      catch { /* missing or unavailable: use the contact */ }
      seats.set(file, seat);
    }
    if (seats.get(file)) result[id] = seats.get(file);
  }
  return result;
}
