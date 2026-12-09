/* T-122 walk-through fixture: the demo data of the approved prototype (kit-staging/handover/design-t122-progress-proto/source: v3/demo.js + demo2.js,
   release plan T122.REL / PLAN, progress table PGR.D), written into the board's real ticket fields so that the production code paints it:
   release, releaseFrom, workload {done, total, text}, releaseRequest, releaseSuggest, lanes (their count = the ticket's weight), sd (steps done), and
   products[].prodVersion. Run in the page after it has loaded (?demo=1&product=collab&cbsim=0); nothing is sent anywhere. */
(function () {
  var H = 3600e3, now = Date.now(), s = CBD.of(PJDC.seed.id);
  /* v3/demo.js: more demo tickets so that every column has something in it, a third product */
  var more = [
    ['T-003', '「回到底部」按钮不收起', 'bug', 'run', 'integ', 'pm', 'nweb', 5, {proto: 1, canary: 1}, '聊天已在底部时，按钮要收起，不盖住最后一条。'],
    ['T-009', '卡片里的图片点开放大', 'feature', 'run', 'integ', 'pm', 'nweb', 7, {proto: 1, canary: 1}, '卡片里的图片点一下放大，再点收起。'],
    ['T-005', '语音草稿切页不丢', 'change', 'run', 'review', 'review', 'nweb', 3, {proto: 1}, '录到一半切走再回来，草稿还在。'],
    ['T-006', '手表上直接回卡', 'feature', 'run', 'build', 'dev', 'nweb', 4, {proto: 1}, '手表上看到等你的卡，直接点通过或说一句。'],
    ['T-007', '通知点开直达那张卡', 'bug', 'run', 'integ', 'pm', 'nweb', 6, {proto: 1, canary: 1}, '点通知直接打开对应的卡，不停在首页。'],
    ['T-008', '相册导出显示进度', 'feature', 'wait', 'canary', 'owner', 'nweb', 2, {proto: 1, canary: 1}, '导出相册时显示已完成几张、还剩多久。'],
    ['T-004', '设置页字号跟随系统', 'change', 'done', 'close', 'pm', 'nweb', 30, {proto: 1, canary: 1, dev: 1, prod: 1}, '设置页的字号跟系统的文字大小走。'],
    ['T-011', '地图涂色边界修正', 'bug', 'run', 'integ', 'pm', 'demo', 8, {proto: 1, canary: 1}, '涂色不越过海岸线。'],
    ['T-012', '收藏夹排序', 'change', 'run', 'review', 'review', 'demo', 3, {proto: 1}, '收藏夹可以按时间或名称排。'],
    ['T-013', '工单列表按项目折叠', 'feature', 'queue', 'intake', 'pm', 'demo', 1, {}, '工单多的时候按项目收起。'],
    ['T-010', '深色模式下气泡文字看不清', 'bug', 'run', 'build', 'dev', 'nweb', 2, {proto: 1}, '深色模式下聊天气泡里的字要看得清。'],
    ['T-014', '相册打不开，一点就退', 'bug', 'run', 'build', 'dev', 'demo', 1, {}, '点相册就退出，完全用不了。'],
    ['T-021', '横屏时字幕被挡住', 'bug', 'run', 'review', 'review', 'play', 3, {proto: 1}, '横屏播放时字幕不被控制条挡住。'],
    ['T-022', '倍速播放', 'feature', 'run', 'build', 'dev', 'play', 5, {proto: 1}, '播放时可以选 1.25、1.5、2 倍速。'],
    ['T-023', '离线下载', 'feature', 'queue', 'intake', 'pm', 'play', 1, {}, '视频可以先下载，没网时也能看。']];
  /* demo2.js: the five real tickets the plan page worked through by hand, in a "Developer" product, plus T-163 */
  var dev = [
    ['T-129', '底部聊天输入条改成液态透明', 'bug', 'run', 'build', 'dev', 9, {proto: 1}, '输入条改成液态透明，元素之间能看到底下内容。'],
    ['T-149', '点链接用内置浏览器打开', 'bug', 'run', 'merge', 'pm', 8, {proto: 1}, '点链接不再整页跳走，用内置浏览器打开。'],
    ['T-136', '看板卡片：每个选项配缩略图', 'feature', 'run', 'merge', 'pm', 12, {proto: 1}, '每个选项配一张缩略图，点开看大图，逐项答。'],
    ['T-122', '按发布版本看卡组、工作量和加急／缓发', 'feature', 'run', 'merge', 'dev', 35, {proto: 1}, '按版本看这一版有哪些卡、还差多少，可以加急或缓发。'],
    ['T-162', 'Developer 素材库：活样例＋参数拉条', 'feature', 'wait', 'canary', 'owner', 3, {proto: 1, canary: 1}, '素材库里看活样例、拉参数、看三语名称。'],
    ['T-163', '原型设计器：在画布上改，提交改动清单', 'feature', 'run', 'build', 'dev', 6, {proto: 1}, '在画布上直接改原型，提交改动清单给 agent。']];
  var mk = function (r, p) { return {id: r[0], title: r[1], type: r[2], g: r[3], step: r[4], who: r[5], p: p, since: now - r[p ? 6 : 7] * H, ch: r[p ? 7 : 8], said: [], got: r[p ? 8 : 9], added: []}; };
  s.projects.unshift({id: 'dev', name: 'Developer', color: '#0a84ff'});
  s.projects.push({id: 'play', name: 'Sample Player', color: '#30a46c'});
  more.forEach(function (r) { var tk = mk(r, null); tk.p = r[6]; if (r[3] === 'done') tk.closedAt = now - 26 * H; s.tickets.push(tk); });
  dev.forEach(function (r) { s.tickets.push(mk(r, 'dev')); });
  s.cards.push({id: 'c-003', kind: 'canary', ticket: 'T-008', at: now - 2 * H, todo: '在测试通道导出一本相册，看进度显示对不对。', ifnot: '这一张停在测试通道，不进下一版。', see: {text: '相册 → 导出。', path: ['相册', '导出']}, steps: [{d: '导出一本相册', e: '能看到已完成几张'}], reply: {mode: 'pass'}, after: {ok: {step: 'integ', who: 'pm', say: '进入合包'}, fix: {step: 'build', who: 'dev', say: '按意见修改'}}});
  s.cards.push({id: 'c-151', kind: 'canary', ticket: 'T-162', at: now - 3 * H, todo: '在测试通道打开素材库，点开一张卡拉一下参数。', ifnot: '素材库停在测试通道，不进这一版。', see: {text: '看板顶上页面胶囊 → 素材库。', path: ['看板', '素材库']}, steps: [{d: '点开「液态玻璃」卡', e: '能拉透明度，样例跟着变'}], reply: {mode: 'pass'}, after: {ok: {step: 'integ', who: 'pm', say: '进入合包'}, fix: {step: 'build', who: 'dev', say: '按意见修改'}}});
  s.msgs.push({id: 'm-3', kind: 'info', ticket: 'T-006', at: now - 3 * H, text: '手表上直接回卡：还差手表真机验收。'});
  s.msgs.push({id: 'm-4', kind: 'ready', ticket: 'T-007', at: now - 5 * H, text: '通知直达已在测试通道验过。'});
  /* the live versions (products[].prodVersion): next release = Y+1, the one after = Y+2 */
  s.products = [{id: 'dev', prodVersion: '0.11.0', stale: false}, {id: 'nweb', prodVersion: '0.11.0', stale: false},
    {id: 'demo', prodVersion: '1.2.0', stale: false}, {id: 'play', prodVersion: '0.4.0', stale: false}];
  /* ticket: [release, did plan / prototype, build done / total, lanes (weight), step override, waiting note] — the prototype's PLAN / M and PGR.D */
  var P = {
    'T-129': ['0.12.0', 0, [1, 3], 4], 'T-149': ['0.12.0', 0, [1, 1], 2], 'T-136': ['0.12.0', 0, [4, 4], 4], 'T-122': ['0.12.0', 0, [5, 10], 10],
    'T-162': ['0.12.0', 0, [1, 3], 4, '', '第 1 版在测试通道'], 'T-163': ['0.13.0', 1, [2, 25], 6],
    'T-001': ['0.13.0', 1, [0, 1], 3, 'trial'], 'T-002': ['1.0.0', 1, [0, 1], 1, 'research'], 'T-003': ['0.12.0', 0, [1, 1], 2], 'T-007': ['0.12.0', 0, [1, 1], 2],
    'T-010': ['0.12.0', 0, [1, 2], 2], 'T-005': ['0.12.0', 1, [2, 3], 3], 'T-006': ['0.12.0', 1, [2, 5], 5], 'T-008': ['0.12.0', 1, [1, 1], 3, '', '第 1 版在测试通道'],
    'T-009': ['0.13.0', 1, [1, 1], 3], 'T-004': ['0.11.0', 1, [1, 1], 1], 'T-011': ['1.3.0', 0, [1, 1], 2], 'T-012': ['1.3.0', 1, [2, 3], 2],
    'T-013': ['1.4.0', 1, [0, 1], 1, 'research'], 'T-014': ['1.2.1', 0, [3, 10], 1], 'T-021': ['0.5.0', 0, [2, 3], 2], 'T-022': ['0.5.0', 1, [3, 10], 3], 'T-023': ['0.6.0', 1, [0, 1], 1, 'research']};
  /* T-122 follow-up fields: the prototype's goal (GOALS: T-162 + T-163), its App builds (v3 PLAN[3]) and its two reworks (PGR.D[4]: T-129, T-122).
     progressMax = the percentage the prototype shows; the live one is lower (one more build piece found), so they read 返工中 at the same number */
  var GOAL = {'T-162': '素材库与原型设计器', 'T-163': '素材库与原型设计器'}, APP = {'T-007': 1, 'T-006': 1, 'T-021': 1, 'T-022': 1}, MAX = {'T-129': 50, 'T-122': 45};
  var F = CBD.FLOW.full, PP = ['intake', 'research', 'plan', 'proto', 'trial'];
  s.tickets.forEach(function (tk) { var x = P[tk.id]; if (!x) return; if (x[4]) tk.step = x[4];
    tk.release = x[0]; tk.releaseFrom = null; tk.releaseRequest = null; tk.releaseSuggest = null;
    tk.workload = {size: 'm', text: '', done: x[2][0], total: x[2][1], stuck: ''};
    tk.sd = x[1] ? PP.filter(function (k) { return F.indexOf(k) < F.indexOf(tk.step); }) : [];
    /* lanes only carry the weight here (the build share comes from workload); all done, so that the cards show no extra lane line */
    tk.ln = []; for (var i = 0; i < x[3]; i++) tk.ln.push({id: 'L' + (i + 1), title: tk.title, state: 'done', phase: 'build', assignee: 'dev', changedAt: new Date(now - 30 * H).toISOString()});
    if (x[5]) tk.whoNote = x[5];
    tk.goal = GOAL[tk.id] || null; tk.appBuild = !!APP[tk.id]; tk.pmax = MAX[tk.id] || 0; });
  var blk = CBD.tk(s, 'T-022'); blk.blocked = 1;   /* one stuck ticket, so that the row can say which one */
  /* the PM's suggestion on T-122 (the prototype worked it out: 35 hours in one stage, four times the others) */
  CBD.tk(s, 'T-122').releaseSuggest = {to: '0.13.0', reason: 'T-122 在同一步停了 35 小时，是这一版其它几张的 4 倍，又不是修复。'};
  CB.pre = null; cbPaint();
})();
