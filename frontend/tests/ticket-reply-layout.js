/* Real-page assertions: open a scrollable ticket with a reply bar, scroll to the end, then run this function. */
() => {
  const win = document.querySelector('#cbW');
  const list = win.querySelector('#cbwv');
  const bar = win.querySelector(':scope > .cbsay');
  const add = bar.querySelector('#baaddw');
  const last = list.lastElementChild.getBoundingClientRect();
  const reply = bar.getBoundingClientRect();
  const safeArea = document.createElement('span');
  safeArea.style.cssText = 'position:absolute;visibility:hidden;height:var(--sb)';
  bar.append(safeArea);
  const safe = safeArea.getBoundingClientRect().height;
  safeArea.remove();
  const remaining = list.scrollHeight - list.clientHeight - list.scrollTop;
  if (remaining > 1 || last.bottom > reply.top || parseFloat(getComputedStyle(list).paddingBottom) < reply.height + safe) {
    throw new Error(`Ticket end does not clear the reply bar: remaining=${remaining}, gap=${reply.top - last.bottom}, safe=${safe}`);
  }
  if (getComputedStyle(add).backdropFilter !== 'none' || getComputedStyle(add, '::before').clipPath === 'none') {
    throw new Error('Add button backdrop is not clipped to its glass surface');
  }
  const label = t('cb.k.canary');
  if (/验收\s+卡|検収\s+カード/u.test(label)) throw new Error(`Unexpected spacing: ${label}`);
  return { gap: reply.top - last.bottom, safe, label };
};
