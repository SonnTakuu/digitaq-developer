// 眼镜看板（Rokid AIUI 智能体）用的配对、令牌范围和探针。
//
// 配对：眼镜 POST /api/glasses/pair 拿到 6 位配对码和一个只有它知道的 pairId，镜片上显示配对码；
// Owner 在已登录的浏览器打开 /glasses，输入配对码点「允许这副眼镜」（POST /api/glasses/pair/approve，只认 Cookie 会话）；
// 眼镜轮询 POST /api/glasses/pair/poll {pairId}，批准后拿到一次令牌原文（nwgl_…），以后放在请求头 X-Glasses-Token。
// 令牌就是 nweb_session 里 kind='glasses' 的一行（server/session.mjs），在「已登录设备」里点「退出这台」即作废。
// 配对码只在内存里，10 分钟过期；进程重启后要重新配对。
//
// 令牌只能用 GLASSES_ALLOWED 里的接口：读看板（含只给眼镜的精简看板）、收实时事件、回卡、在 PM 会话里说一句、
// 把一段录音转成文字（1.0.3 的后备，不存录音）、在 PM 会话里传语音文件（1.0.4 起：录音不在眼镜上识别，
// 原声和 App 语音消息走同一条路：先传文件 kind=voice，再发 kind=voice 消息，由服务端转写）。后端现在没有撤回接口。
//
// 探针：GET /api/glasses/probe 不要登录、不写库，只回服务器时间和它看到的来源，供真机第 0 步确认
// 「经 Hi Rokid 转发能不能到看板」；最近 100 次来访留在内存，Owner 登录后 GET /api/glasses/probe/recent 查看。

import { Hono } from 'hono';
import { randomBytes, randomInt } from 'node:crypto';
import { apiError } from '../errors.mjs';
import { requireLogin } from '../app-base/routes-auth.mjs';
import { createLimiter, clientAddr, addrPrefixOf } from '../app-base/ratelimit.mjs';

const GLASSES_ALLOWED = [
  ['GET', /^\/api\/collab$/],
  ['GET', /^\/api\/collab\/board$/],
  ['GET', /^\/api\/collab\/glasses-board$/],
  ['POST', /^\/api\/collab\/draft-transcription$/],
  ['GET', /^\/api\/chat\/events$/],
  ['POST', /^\/api\/collab\/cards\/[^/]+\/reply$/],
  ['POST', /^\/api\/chat\/conversations\/[^/]+\/messages$/],
  ['POST', /^\/api\/chat\/conversations\/[^/]+\/files$/],
  ['POST', /^\/api\/glasses\/probe$/],
];
export const glassesAllowed = (method, path) => GLASSES_ALLOWED.some(([m, p]) => m === method && p.test(path));

const PAIR_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING = 20;
const PROBE_KEEP = 100;
const PROBE_FIELDS = ['from', 'net', 'online', 'battery', 'charging', 'v', 'err'];
const RECORDING_ERROR_FIELDS = { step: 48, name: 64, message: 240, runtime: 32 };
const cleanField = (v) => v.replace(/[^\w.:-]/g, '').slice(0, 32);

function cleanRecordingError(value, max) {
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\bnwgl_[\w-]+|\b[A-Za-z0-9_-]{32,}\b|\b\d{3}\s?\d{3}\b/g, '[redacted]').slice(0, max);
}

// T-081 下一版「打开后一屏看全」：精简看板里附带的一屏汇总，眼镜按这四段从上往下画：
// 待处理几件 → 执行中几张、近 1 小时完成几项 → 最近一件预计几点（带进度）→ 出事才有的一行提醒。
// 数据都来自看板已有的：等你的卡、工单进度（progressMax）、Mac 推来的运行状况快照（pulse）。
// 没有依据就写 null（眼镜显示「暂无法预估」），不按进度猜时间；快照超过 15 分钟没更新也不再用它的预计时间。
const PULSE_STALE_MS = 15 * 60 * 1000;
const ALERT_ORDER = ['gateway', 'board', 'blocked', 'late'];
const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: false });
const clipText = (s, n) => { const a = [...String(s ?? '').replace(/\s+/g, ' ').trim()]; return a.length > n ? `${a.slice(0, n).join('')}…` : a.join(''); };
// 卡上「缺信息：」「环境故障：」这类内部开头不上镜片，只留后面的原因。
const plainWhy = (s) => clipText(String(s ?? '').replace(/^[^：:]{1,8}[：:]\s*/, ''), 14);

function alertLine(alerts) {
  const kinds = ALERT_ORDER.filter((k) => alerts.some((a) => a.kind === k));
  if (!kinds.length) return null;
  const kind = kinds[0];
  const same = alerts.filter((a) => a.kind === kind);
  const first = same[0];
  let text;
  if (kind === 'gateway') text = '主网关异常 · 执行可能停了';
  else if (kind === 'board') text = '任务看板连不上 · 执行可能停了';
  else if (kind === 'blocked') text = `阻塞 ${same.length} 项 · ${first.ticket}${first.why ? ` ${plainWhy(first.why)}` : ''}`;
  else text = `延误 ${same.length} 项 · ${first.ticket} 晚 ${Math.max(1, Math.round(first.byMin ?? 0))} 分钟`;
  return { kind, text, more: alerts.length - same.length };
}

export function glassesSummary({ cards = [], tickets = [], counts = {}, pulse = null, now = Date.now() }) {
  const pending = cards.filter((c) => c.state === 'pending').length;
  const at = pulse ? Date.parse(pulse.receivedAt ?? pulse.generatedAt) : NaN;
  const fresh = Number.isFinite(at) && now - at <= PULSE_STALE_MS;
  const paused = new Set(pulse?.paused?.tickets ?? []);
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const lanes = fresh ? pulse.lanes ?? {} : {};
  const run = { cards: Number.isFinite(lanes.running) ? lanes.running : null, tickets: counts.run ?? 0,
    doneLastHour: Number.isFinite(lanes.doneLastHour) ? lanes.doneLastHour : null };

  // 最近一件：有预计时间的取最早那件；都没有就取执行中、进度最高的那件，时间写不出就留 null。
  const live = (fresh ? pulse.tickets ?? [] : []).filter((t) => t && byId.has(t.ticket) && !paused.has(t.ticket) && byId.get(t.ticket).state !== 'done');
  const timed = live.filter((t) => t.eta && Date.parse(t.eta) > now - 60 * 60 * 1000).sort((a, b) => Date.parse(a.eta) - Date.parse(b.eta));
  let pick = timed[0] ?? null;
  if (!pick) {
    const running = live.filter((t) => t.state === 'running').map((t) => t.ticket);
    const pool = running.length ? running : tickets.filter((t) => t.column === 'run' && !paused.has(t.id)).map((t) => t.id);
    const best = pool.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => (b.progressMax ?? -1) - (a.progressMax ?? -1))[0];
    if (best) pick = live.find((t) => t.ticket === best.id) ?? { ticket: best.id, eta: null, noEta: fresh ? 'no_history' : 'no_pulse' };
  }
  let next = null;
  if (pick) {
    const t = byId.get(pick.ticket);
    const eta = pick.eta && Number.isFinite(Date.parse(pick.eta)) ? pick.eta : null;
    next = { ticket: pick.ticket, title: clipText(t?.title, 40), pct: Number.isFinite(t?.progressMax) ? t.progressMax : null,
      eta, etaText: eta ? hhmm.format(new Date(eta)) : null, noEta: eta ? null : pick.noEta ?? 'no_history' };
  }
  const alerts = (fresh ? pulse.alerts ?? [] : []).filter((a) => a && ALERT_ORDER.includes(a.kind) && !(a.ticket && paused.has(a.ticket)));
  return { pending, run, next, alert: alertLine(alerts), pulseAt: Number.isFinite(at) ? new Date(at).toISOString() : null,
    versions: versionList({ live, tickets, byId, paused, fresh, now }), issues: issueList({ alerts, tickets }) };
}

// 前滑的版本页：执行中的各件按预计交付排序（有时间的在前、早的在前；没有依据的排后面按进度高低，眼镜写「暂无法预估」）。
const VERSION_MAX = 4;
function versionList({ live, tickets, byId, paused, fresh, now }) {
  const ids = new Set(live.map((t) => t.ticket));
  const extra = fresh && live.length ? [] : tickets.filter((t) => t.column === 'run' && !paused.has(t.id) && !ids.has(t.id))
    .map((t) => ({ ticket: t.id, eta: null, noEta: fresh ? 'no_history' : 'no_pulse' }));
  const rows = [...live, ...extra].map((p) => {
    const t = byId.get(p.ticket);
    const ms = p.eta ? Date.parse(p.eta) : NaN;
    const eta = Number.isFinite(ms) && ms > now - 60 * 60 * 1000 ? p.eta : null;
    return { ticket: p.ticket, title: clipText(t?.title, 24), pct: Number.isFinite(t?.progressMax) ? t.progressMax : null,
      eta, etaText: eta ? hhmm.format(new Date(eta)) : null };
  }).sort((a, b) => (a.eta && b.eta ? Date.parse(a.eta) - Date.parse(b.eta) : a.eta ? -1 : b.eta ? 1 : (b.pct ?? -1) - (a.pct ?? -1)));
  return { items: rows.slice(0, VERSION_MAX), more: Math.max(0, rows.length - VERSION_MAX) };
}

// 后滑的事项页：阻塞原因（每项一行，按提醒的先后）和最近动态（最新一条进度）。待处理的卡眼镜直接用精简看板里的 cards。
const ISSUE_MAX = 3;
function issueList({ alerts, tickets }) {
  const rows = ALERT_ORDER.flatMap((k) => alerts.filter((a) => a.kind === k)).map((a) => ({ kind: a.kind, ticket: a.ticket ?? null,
    text: a.kind === 'gateway' ? '主网关异常' : a.kind === 'board' ? '任务看板连不上'
      : a.kind === 'blocked' ? (a.why ? plainWhy(a.why) : '阻塞') : `晚 ${Math.max(1, Math.round(a.byMin ?? 0))} 分钟` }));
  const latest = tickets.filter((t) => t.lastMessage?.at)
    .sort((x, y) => String(y.lastMessage.at).localeCompare(String(x.lastMessage.at)))[0];
  const ms = latest ? Date.parse(latest.lastMessage.at) : NaN;
  const recent = latest ? { ticket: latest.id, text: clipText(String(latest.lastMessage.text ?? '').replace(/https?:\/\/\S+/g, '〔链接〕'), 40),
    atText: Number.isFinite(ms) ? hhmm.format(new Date(ms)) : null } : null;
  return { blocked: rows.slice(0, ISSUE_MAX), more: Math.max(0, rows.length - ISSUE_MAX), recent };
}

export function glassesRoutes({ sessions, config, now = Date.now, product = 'Sora' }) {
  const r = new Hono();
  const pending = new Map(); // pairId → { code, expires, token }
  const probes = [];
  const pairByAddr = createLimiter({ max: 10, windowMs: 15 * 60 * 1000, now });
  const approveByUser = createLimiter({ max: 5, windowMs: 15 * 60 * 1000, now });
  const sweep = () => { for (const [id, p] of pending) if (p.expires <= now()) pending.delete(id); };

  r.post('/pair', (c) => {
    sweep();
    const addr = clientAddr(c, config.trustProxy);
    if (pairByAddr.blocked(addr) || pending.size >= MAX_PENDING) return apiError(c, 429, 'rate_limited', '配对请求太多了，请稍后再试');
    pairByAddr.hit(addr);
    const used = new Set([...pending.values()].map((p) => p.code));
    let code;
    do code = String(randomInt(0, 1e6)).padStart(6, '0'); while (used.has(code));
    const pairId = randomBytes(24).toString('base64url');
    pending.set(pairId, { code, expires: now() + PAIR_TTL_MS, token: null });
    return c.json({ code, pairId, expiresIn: PAIR_TTL_MS / 1000 });
  });

  r.post('/pair/poll', async (c) => {
    sweep();
    const b = await c.req.json().catch(() => null);
    const p = typeof b?.pairId === 'string' ? pending.get(b.pairId) : null;
    if (!p) return apiError(c, 404, 'pair_expired', '配对码已过期，请重新配对');
    if (!p.token) return c.json({ status: 'pending' });
    pending.delete(b.pairId);
    return c.json({ status: 'ok', token: p.token });
  });

  r.post('/pair/approve', requireLogin({ sessions }), async (c) => {
    const viewer = c.get('viewer');
    if (viewer.via !== 'session') return apiError(c, 403, 'token_not_allowed', '请在浏览器里登录后操作');
    const key = String(viewer.userId);
    if (approveByUser.blocked(key)) return apiError(c, 429, 'rate_limited', '尝试次数太多了，请稍后再试');
    sweep();
    const b = await c.req.json().catch(() => null);
    const code = typeof b?.code === 'string' ? b.code.replace(/\s+/g, '') : '';
    const hit = [...pending.values()].find((p) => p.code === code && !p.token);
    if (!hit) {
      approveByUser.hit(key);
      return apiError(c, 404, 'bad_code', '配对码不对或已过期');
    }
    approveByUser.reset(key);
    hit.token = sessions.startGlasses(c, viewer.userId);
    return c.json({ ok: true });
  });

  const probeOrigin = (c) => ({ at: new Date(now()).toISOString(), addrPrefix: addrPrefixOf(clientAddr(c, config.trustProxy)),
    userAgent: String(c.req.header('user-agent') ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) });
  const keepProbe = (seen) => {
    probes.unshift(seen);
    probes.length = Math.min(probes.length, PROBE_KEEP);
  };

  r.get('/probe', (c) => {
    const seen = probeOrigin(c);
    for (const k of PROBE_FIELDS) {
      const v = c.req.query(k);
      if (typeof v === 'string') seen[k] = cleanField(v);
    }
    keepProbe(seen);
    return c.json({ ok: true, product, serverTime: seen.at, seen });
  });

  r.post('/probe', requireLogin({ sessions }), async (c) => {
    if (c.get('viewer').via !== 'glasses') return apiError(c, 403, 'glasses_only', '仅接收眼镜的录音诊断');
    const body = await c.req.json().catch(() => null);
    const fields = Object.entries(RECORDING_ERROR_FIELDS);
    if (!fields.every(([k]) => typeof body?.[k] === 'string')) return apiError(c, 400, 'bad_request', '录音诊断缺少字段');
    const { at, addrPrefix, userAgent } = probeOrigin(c);
    if (body.runtime === 'unknown') body.runtime = /\b(?:AIUI|Ink)\/([\w.-]+)/i.exec(userAgent)?.[1] ?? 'unknown';
    keepProbe({ at, addrPrefix, from: 'voice', v: typeof body.v === 'string' ? cleanField(body.v) : '',
      recordingError: Object.fromEntries(fields.map(([k, max]) => [k, cleanRecordingError(body[k], max)])) });
    return c.json({ ok: true });
  });
  r.get('/probe/recent', requireLogin({ sessions }), (c) => {
    if (c.get('viewer').via !== 'session') return apiError(c, 403, 'token_not_allowed', '请在浏览器里登录后操作');
    return c.json({ items: probes });
  });
  return r;
}

// 配对页：Owner 在已登录的浏览器里输入眼镜上显示的 6 位数字。测试版只有中文。
export const PAIR_PAGE = `<!doctype html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>允许这副眼镜</title>
<style>
:root{color-scheme:light dark;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans",sans-serif}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:Canvas;color:CanvasText}
main{width:min(360px,calc(100vw - 48px))}
h1{font-size:22px;margin:0 0 8px}p{margin:0 0 20px;opacity:.7;line-height:1.5}
input{box-sizing:border-box;width:100%;font-size:28px;letter-spacing:.3em;text-align:center;padding:12px;border-radius:14px;border:1px solid color-mix(in srgb,CanvasText 25%,transparent);background:transparent;color:inherit}
button{margin-top:14px;width:100%;min-height:48px;font-size:17px;border:0;border-radius:14px;background:#0a84ff;color:#fff}
#msg{margin-top:16px;min-height:1.5em;opacity:1}
</style></head><body><main>
<h1>允许这副眼镜</h1>
<p>输入眼镜上显示的 6 位配对码。允许后，眼镜只能看看板、回卡和对 PM 说一句；在「设置 → 已登录设备」里可以随时退出它。</p>
<form id="f"><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" aria-label="配对码">
<button type="submit">允许这副眼镜</button></form>
<p id="msg" role="status"></p>
<script>
document.getElementById('f').onsubmit = async (e) => {
  e.preventDefault();
  const msg = document.getElementById('msg');
  msg.textContent = '';
  const res = await fetch('/api/glasses/pair/approve', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: document.getElementById('code').value }) });
  if (res.status === 401) { location.href = '/'; return; }
  const body = await res.json().catch(() => ({}));
  msg.textContent = res.ok ? '已允许，眼镜几秒内会自动连上。' : (body.error && body.error.message) || '没成功，请再试一次';
};
</script></main></body></html>`;
