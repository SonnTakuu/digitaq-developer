/* Real-page assertion: run after product font changes and responsive reflow. */
() => {
  const overview = document.querySelector('#cbT');
  const board = document.querySelector('#cbk');
  if (!overview || !board) throw new Error('Board overview is not mounted');
  const runColumn = board.querySelector(':scope > [data-cbg="run"]:not(.fold)');
  if (runColumn) {
    const pulse = (board.classList.contains('one') ? runColumn : overview).querySelector('[data-cbpu="open"]');
    if (!pulse) throw new Error('Running status must remain available from the overview');
    if (runColumn.querySelector('[data-cbdn]')) throw new Error('Running status is duplicated in the in-progress column');
  }
  if (board.classList.contains('one')) return { mode: 'one', separateOverview: false };
  const bottom = overview.getBoundingClientRect().bottom;
  const columns = [...board.querySelectorAll(':scope > .cbkc')];
  if (!columns.length) throw new Error('Board columns are not mounted');
  const tops = columns.map(e => e.getBoundingClientRect().top);
  if (tops.some(top => top < bottom)) {
    throw new Error(`Overview intersects columns: bottom=${bottom}, tops=${tops}`);
  }
  return { mode: board.className, separateOverview: true, bottom, tops };
};
