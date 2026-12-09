import { readFileSync, lstatSync } from 'node:fs';

// One-line owner-only board notice: the quota guard's own line first (T-150), else (T-151) the line derived from the execution lanes.
const MAX_AGE = 600, SKEW = 30;
const num = n => typeof n === 'number' && Number.isFinite(n);

// Quota guard state: shows `banner` only while paused and checked recently; anything else (missing, bad JSON, stale) is null.
function quotaGuard(file, now) {
  let d = null;
  try {
    const st = lstatSync(file);
    if (st.isFile() && st.size <= 30000) d = JSON.parse(readFileSync(file, 'utf8'));
  } catch { /* missing or unreadable file: no notice */ }
  const t = d?.checked_at;
  const fresh = num(t) && now - t <= MAX_AGE && t - now <= SKEW;
  return d?.paused === true && typeof d.banner === 'string' && d.banner.trim() && fresh ? d.banner : null;
}

// Development is paused as a whole: no lane is doing, queued or in review, and at least one lane is paused (lane.pause, written by the lane sync).
// Lanes that cannot start anyway (really blocked, waiting for a parent card) do not count. The resume time is the earliest known one.
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
const md = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', month: '2-digit', day: '2-digit' });
const dayOf = (ms) => md.format(ms).split('/').reverse().join('-');
function lanesPaused(db, nowMs) {
  let paused = 0, active = 0, resume = null;
  for (const { lanes } of db.prepare("SELECT lanes FROM nweb_collab_ticket WHERE state NOT IN ('done','dropped')").all()) {
    for (const l of JSON.parse(lanes)) {
      if (l.state === 'done' || l.state === 'dropped') continue;
      if (l.pause) {
        paused++;
        const at = Date.parse(l.resumeAt);
        if (at > nowMs && (resume === null || at < resume)) resume = at;
      } else if (['doing', 'review'].includes(l.state) || Number.isInteger(l.queueAhead)) active++;
    }
  }
  if (!paused || active) return null;
  if (resume === null) return '开发已暂停';
  return `开发已暂停，${dayOf(resume) === dayOf(nowMs) ? '' : dayOf(resume) + ' '}${hm.format(resume)} 恢复`;
}

export function readBoardNotice(cfg, db, now = Date.now() / 1000) {
  return { banner: (cfg.quotaGuardFile ? quotaGuard(cfg.quotaGuardFile, now) : null) ?? lanesPaused(db, now * 1000) };
}
