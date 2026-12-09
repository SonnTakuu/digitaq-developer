// T-122: a ticket's percentage, the same rule as the board page (frontend/nweb.tpl.html rvInfo, plan t122-progress ④):
// five weighted stages (plan 10 / prototype 15 / build 50 / merge and check 15 / ship 10; without plan / prototype their 25 go to build).
// Build: workload done / total when the PM set it; else done lanes / (done + build lanes not done); else the steps. Other stages: steps passed.
const SEGS = [['plan', 10, ['intake', 'research', 'plan']], ['proto', 15, ['proto', 'trial']], ['build', 50, ['split', 'build', 'review']],
  ['check', 15, ['merge', 'toProto', 'toCanary', 'canary', 'integ']], ['ship', 10, ['toDev', 'release', 'close']]];

// v = a ticket view (views.ticketView): state, step, steps[{key,state}], lanes[{state,phase}], workload.
export function progressOf(v) {
  if (v.state === 'dropped') return null;
  const done = v.state === 'done';
  const sd = (v.steps ?? []).filter(s => s.state === 'done').map(s => s.key);
  const passed = k => sd.includes(k);
  const pp = SEGS[0][2].concat(SEGS[1][2]).some(passed);
  const lanes = (v.lanes ?? []).filter(l => l.state !== 'dropped' && l.phase !== 'plan'), wl = v.workload;
  let sum = 0;
  for (const [k, w, keys] of SEGS) {
    if (!pp && (k === 'plan' || k === 'proto')) continue;
    let f;
    if (done) f = 1;
    else if (k === 'build' && wl && wl.total > 0) f = Math.min(1, (wl.done || 0) / wl.total);
    else if (k === 'build' && lanes.length) {
      const d = lanes.filter(l => l.state === 'done').length, u = lanes.filter(l => l.state !== 'done' && l.phase !== 'merge' && l.phase !== 'release').length;
      f = d + u ? d / (d + u) : 1;
    } else f = keys.filter(passed).length / keys.length;
    sum += (w + (!pp && k === 'build' ? 25 : 0)) * f;
  }
  return Math.round(sum);
}
