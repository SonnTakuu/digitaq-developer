/* Run on the real board/digest page after font and layout have settled. */
() => {
  const mic = document.querySelector('#imgo');
  const fold = document.querySelector('.cbkf');
  if (mic && fold && mic.checkVisibility() && fold.checkVisibility()) {
    const a = mic.getBoundingClientRect(), b = fold.getBoundingClientRect();
    if (Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
        Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) {
      throw new Error('Collapsed done control intersects the recording button');
    }
  }
  const titles = [...document.querySelectorAll('html[data-large-fz] .cbpage .dgx')];
  for (const e of titles) {
    if (e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight) {
      throw new Error(`Brief title is clipped: ${e.textContent}`);
    }
  }
  return { folded: !!fold, wrappedTitles: titles.length };
};
