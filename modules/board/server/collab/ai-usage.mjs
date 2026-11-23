import { readFileSync, lstatSync } from 'node:fs';

// AI quota strip for the board owner. Reads the quota snapshot file
// (codex-pool-data.php, written by the quota job); nothing is fetched upstream.
// A row whose data is older than its limit is returned as unknown (windows: null), never as stale numbers.
const OPENAI_MAX_AGE = 600, CLAUDE_MAX_AGE = 900, SKEW = 30;
const CLAUDE = ['pro', 'ultra'];   // snapshot account ids, in display order; display names come from NWEB_AI_USAGE_NAMES
const KEYS = { '5h': 18000, weekly: 604800, fable_weekly: 604800 };
const num = n => typeof n === 'number' && Number.isFinite(n);
const unknown = (id, name, sub) => ({ id, name, sub, until: null, windows: null });

function windows(list, keyOf, allowIdle) {
  if (!Array.isArray(list) || !list.length || list.length > 3) return null;
  const out = [];
  for (const w of list) {
    const k = keyOf(w);
    if (!k || !num(w?.used) || w.used < 0 || w.used > 100) return null;
    if (!num(w.reset_at) && !(allowIdle && w.reset_at === null && w.used === 0)) return null;
    out.push({ k, left: Math.round((100 - w.used) * 10) / 10, resetAt: w.reset_at });
  }
  return out;
}

export function readAiUsage(file, names, now = Date.now() / 1000) {
  let data = null;
  try {
    const st = lstatSync(file);
    if (st.isFile() && st.size <= 30000) {
      const m = /^<\?php return json_decode\(base64_decode\('([A-Za-z0-9+/=]+)'\), true\);\s*$/.exec(readFileSync(file, 'utf8'));
      if (m) data = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8'));
    }
  } catch { /* missing or unreadable file: everything shows unknown */ }
  const rows = [];
  const stamp = data?.updated_at;
  const openaiFresh = num(stamp) && now - stamp <= OPENAI_MAX_AGE && stamp - now <= SKEW && Array.isArray(data.accounts) && data.accounts.length === 2;
  for (let i = 0; i < 2; i++) {
    const a = Array.isArray(data?.accounts) ? data.accounts[i] : null;
    const name = typeof a?.username === 'string' ? a.username : `OpenAI ${i + 1}`;   // the name only; numbers need a fresh snapshot
    if (!openaiFresh) { rows.push(unknown(`openai${i}`, name, 'Reset=? · Auto=?')); continue; }
    const w = a.error ? null : windows(a.windows, x => ({ 604800: 'weekly', 18000: '5h' })[x?.seconds], false);
    const n = a.reset_credits?.available_count;
    const auto = { enabled: 'ON', disabled: 'OFF' }[a.auto_reset] ?? '?';
    const sub = w ? `Reset=${Number.isSafeInteger(n) && n >= 0 ? n : '?'} · Auto=${auto}` : 'Reset=? · Auto=?';
    rows.push({ id: a.id, name, sub, until: w ? stamp + OPENAI_MAX_AGE : null, windows: w });
  }
  const claude = Array.isArray(data?.claude?.accounts) && data.claude.accounts.length === 2 ? data.claude.accounts : null;
  CLAUDE.forEach((id, i) => {
    const name = names[i];
    const a = claude?.[i];
    const f = a?.fetched_at;
    const ok = a?.id === id && !a.error && num(f) && now - f <= CLAUDE_MAX_AGE && f - now <= SKEW;
    const w = ok ? windows(a.windows, x => (KEYS[x?.key] === x?.seconds ? x.key : null), true) : null;
    rows.push(w ? { id, name, sub: 'Claude', until: f + CLAUDE_MAX_AGE, windows: w } : unknown(id, name, 'Claude'));
  });
  return { rows };
}
