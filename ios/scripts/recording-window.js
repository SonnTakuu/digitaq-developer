// Load with -NWEBEval on the authenticated loopback chat. No simulated input.
(() => {
  if (!['localhost', '127.0.0.1'].includes(location.hostname) || !window.isSecureContext)
    throw Error('Expected secure loopback');
  const check = (ok, msg) => { if (!ok) throw Error(msg); return msg; };
  let trace = [], held = false, released = false, ticks = new Set(), start, dx, dy;
  addEventListener('pointerdown', e => {
    if (!e.isTrusted || e.pointerType !== 'touch' || !e.target.closest('#imgo:not(.go),#cbsyb.mic,[data-cbdmic]')) return;
    trace = ['touch hit voice key']; ticks.clear(); held = true; released = false;
    start = [e.pointerId, e.clientX, e.clientY]; dx = dy = 0;
  }, true);
  addEventListener('pointerup', e => {
    if (!held || e.pointerId !== start[0]) return;
    held = false; released = true; dx = e.clientX-start[1]; dy = e.clientY-start[2];
    trace.push('touch released');
  }, true);
  addEventListener('pointercancel', () => { held = released = false; }, true);
  setInterval(() => {
    const r = CH.rec, text = document.querySelector('#imrt')?.textContent;
    if (held && r?.ph === 'hold' && r.real && r.on && r.mr?.state === 'recording' && text) ticks.add(text);
  }, 100);
  window.recordingCheck = state => {
    const r = CH.rec;
    check(ticks.size >= 2, 'No held touch with advancing real recorder timer');
    if (state === 'hold') check(held && r?.on, 'Not still held');
    else {
      check(released, 'Missing trusted touch release');
      if (state === 'cancel') check(dx < -60 && !r && !CH.hold, 'Expected left-cancel without draft');
      else if (state === 'lock') check(dy < -60 && r?.lk && r.on && r.mr?.state === 'recording', 'Expected hands-free recording');
      else if (state === 'preview') check(r?.ph === 'prev' && !r.on && r.real && r.bytes > 0 && r.pm?.voice.url, 'Expected recorded audio draft');
      else throw Error('Unknown state');
    }
    return {state, trace: [...trace], timer: [...ticks], dx, dy};
  };
})();
