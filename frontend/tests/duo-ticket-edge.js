/* Run in the Developer WK inspector with a ticket open on the Duo outer screen. */
(() => {
  const root = document.documentElement, column = window.NWEB_NATIVE?.column;
  const sheet = document.querySelector('#cbW[data-det^="T-"]');
  if (!sheet || !root.matches('.rail.natchrome') || !(column?.width > 0) || column.side === 'left')
    throw Error('Open a ticket with the native right column active');
  const expected = innerWidth - Number(column.width), saved = window.DQCBX;
  const rows = [];
  try {
    for (const fallback of [false, true]) {
      window.DQCBX = fallback; dqcbSync();
      const edge = el => el.getBoundingClientRect().right;
      const body = edge(sheet), title = edge(sheet.querySelector(':scope > .cbwh'));
      rows.push({fallback, expected, body, title});
      if (root.classList.contains('dqcb') === fallback || Math.abs(body - expected) > 0.5 || Math.abs(title - expected) > 0.5)
        throw Error(JSON.stringify(rows));
    }
    return rows;
  } finally {
    if (saved === undefined) delete window.DQCBX; else window.DQCBX = saved;
    dqcbSync();
  }
})()
