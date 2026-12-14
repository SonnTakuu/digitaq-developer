import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// async, so the runner's event loop is never blocked for the minute a build + WebKit run takes
const run = (cmd, args, opts) => new Promise(res => { let out = ''; const c = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
  c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d); c.on('close', status => res({ status, out })); });

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

// cbFoldCalc in isolation (no build): its inputs are faked, its decision is asserted directly.
let SRC = null;
const src = () => { if (!SRC) SRC = readFileSync(join(ROOT, 'frontend', 'pages', 'board-home.js'), 'utf8'); return SRC; };
const foldCalc = ({ w, cols, sidebar, g293, prodBoardOnly = true, viewW, viewH }) => {
  const calc = src().slice(src().indexOf('function cbFoldCalc('), src().indexOf('/* T-382：只有看板', src().indexOf('function cbFoldCalc(')));
  const R = { classList: { contains: c => c === 'g293' && !!g293 } };
  const $ = id => id === 'cbB' ? { clientWidth: w } : { classList: { contains: () => id === 'chat' && !!sidebar } };
  const run = Function('$', 'getComputedStyle', 'cbCols', 'cbCfLoad', 'cbColsMin', 'prodBoardOnly', 'document', 'R', calc + ';return cbFoldCalc()');
  return run($, () => ({ paddingLeft: '0', paddingRight: '0' }), () => cols, () => ({}), (_, v) => v, () => !!prodBoardOnly, { documentElement: { clientWidth: viewW, clientHeight: viewH } }, R);
};

// The board's column thresholds are one shared value (Digitaq Kit tokens/shape.css), never a number written in the board code.
test('board column count reads the shared kit thresholds (--dq-cols2-min / --dq-cols3-min)', () => {
  const s = src();
  const calc = s.slice(s.indexOf('function cbFoldCalc('), s.indexOf('function cbMode('));
  assert.ok(calc.includes('"--dq-cols2-min"') && calc.includes('"--dq-cols3-min"'), 'cbFoldCalc must read both shared values');
  assert.ok(calc.includes('Math.min(document.documentElement.clientWidth,document.documentElement.clientHeight)'), 'cbFoldCalc keeps the Duo cover screen (short side) at one column even wide in landscape');
  const named = [...s.matchAll(/(.{0,10})"--dq-cols2-min"/g)];
  assert.ok(named.length >= 1 && named.every(m => m[1].endsWith('cbColsMin(')), 'the threshold is only ever read through cbColsMin, never written as a number');
  // T-382: the project side list folds away by default when it would squeeze the board below two columns (Duo inner screen upright: 669 wide, list 201, board 468)
  const side = s.slice(s.indexOf('function cbSideAuto('), s.indexOf('function cbColsMin('));
  assert.ok(side.includes('cbColsMin("--dq-cols2-min"') && side.includes('prodBoardOnly()'), 'side list auto-fold reads the same shared two-column value, board-only page only');
  assert.ok(s.includes('&&!cbSideHidden();') && s.includes('CB.menuSidebarHidden=!cbSideHidden();'), 'cbApply and the side-list button both go through cbSideHidden');
  // the open-column order: 进行中 and 待处理 stay open first, the rest fold beside them
  assert.ok(calc.includes('["run","wait","idea","done"]'), 'two columns = 进行中 + 待处理');
  // T-382 rework: in the g293 shell the side list is never drawn, so cbFoldCalc must not take its compact column widths
  const fold = s.slice(s.indexOf('function cbFoldCalc('), s.indexOf('/* T-382：只有看板', s.indexOf('function cbFoldCalc(')));
  assert.ok(fold.includes('!R.classList.contains("g293")&&$("chat").classList.contains("cb-project-sidebar")'), 'cbFoldCalc treats g293 (list display:none, --cbL 0) as no side list even when #chat keeps the class');
});

test('a 1200×500 board-only window keeps all four columns when its 1100px content fits them', () => {
  assert.deepEqual(foldCalc({ w: 1100, cols: ['idea', 'run', 'wait', 'done'], sidebar: false, g293: false, viewW: 1200, viewH: 500 }), { md: 'k4', set: {} });
});

// T-382 native rework: the Duo inner screen upright inside the g293 shell (669×951) keeps #chat.cb-project-sidebar, but the list is
// display:none and --cbL is 0, so the board is full width and must fold to 进行中 + 待处理 — not the old "done folds itself" three columns.
test('the g293 shell sizes columns without the side list: 669×951 upright = 进行中 + 待处理, not three columns', () => {
  assert.deepEqual(foldCalc({ w: 669, cols: ['idea', 'run', 'wait', 'done'], sidebar: true, g293: true, viewW: 669, viewH: 951 }), { md: 'k4', set: { idea: 1, done: 1 }, max: 2 });
});

test('a real (non-g293) project side list keeps its compact column widths', () => {
  assert.deepEqual(foldCalc({ w: 900, cols: ['idea', 'run', 'wait', 'done'], sidebar: true, g293: false, viewW: 1200, viewH: 700 }), { md: 'k4', set: {} });
});

// browser run: only where the team's shared WebKit Playwright exists; asserts >= 2 columns at 700x700 and 800x720, and on the Duo inner screen upright
// inside the native shell (669x951, project side list would leave the board 468 wide: T-382)
const PY = process.env.BOARD_COLS_PY || '~/DigitaqAgent/kit-staging/.venv/bin/python';
test('browser: the board shows at least two columns at 700x700, 800x720 and Duo inner upright in the native shell (WebKit, isolated fixture)', { timeout: 300000, skip: !existsSync(PY) && `no Playwright python at ${PY}` }, async () => {
  const env = { ...process.env };
  delete env.PYTHONPATH;
  const build = await run('python3', ['build.py'], { cwd: join(ROOT, 'frontend'), env: { ...env, NWEB_BRAND: 'brands/developer', NWEB_OUT_NAME: 'developer' } });
  assert.equal(build.status, 0, build.out);
  const html = join(ROOT, 'frontend', 'out', 'web-developer', 'index.html');
  const out = join(process.env.TMPDIR || '/tmp', `board-cols-${process.pid}`);
  const fx = join(out, 'f.json');
  spawnSync('mkdir', ['-p', out]);
  const server = spawn('node', [join(ROOT, 'tools', 'board-cols-fixture.mjs'), fx, html], { cwd: ROOT, stdio: 'ignore' });
  try {
    for (let i = 0; i < 80 && !existsSync(fx); i++) await new Promise(r => setTimeout(r, 500));
    assert.ok(existsSync(fx), 'fixture did not start');
    const check = await run(PY, [join(ROOT, 'tools', 'board-cols-check.py'), fx, out], { env });
    assert.equal(check.status, 0, check.out);
  } finally { server.kill('SIGTERM'); }
});
