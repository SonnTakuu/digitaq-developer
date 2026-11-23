// 眼镜看板（Rokid AIUI 智能体）用的配对、令牌范围和探针。
//
// 配对：眼镜 POST /api/glasses/pair 拿到 6 位配对码和一个只有它知道的 pairId，镜片上显示配对码；
// Owner 在已登录的浏览器打开 /glasses，输入配对码点「允许这副眼镜」（POST /api/glasses/pair/approve，只认 Cookie 会话）；
// 眼镜轮询 POST /api/glasses/pair/poll {pairId}，批准后拿到一次令牌原文（nwgl_…），以后放在请求头 X-Glasses-Token。
// 令牌就是 nweb_session 里 kind='glasses' 的一行（server/session.mjs），在「已登录设备」里点「退出这台」即作废。
// 配对码只在内存里，10 分钟过期；进程重启后要重新配对。
//
// 令牌只能用 GLASSES_ALLOWED 里的接口：读看板、收实时事件、回卡、在 PM 会话里说一句（后端现在没有撤回接口）。
//
// 探针：GET /api/glasses/probe 不要登录、不写库，只回服务器时间和它看到的来源，供真机第 0 步确认
// 「经 Hi Rokid 转发能不能到看板」；最近 100 次来访留在内存，Owner 登录后 GET /api/glasses/probe/recent 查看。

import { Hono } from 'hono';
import { randomBytes, randomInt } from 'node:crypto';
import { apiError } from './errors.mjs';
import { requireLogin } from './routes/auth.mjs';
import { createLimiter, clientAddr, addrPrefixOf } from './ratelimit.mjs';

const GLASSES_ALLOWED = [
  ['GET', /^\/api\/collab$/],
  ['GET', /^\/api\/collab\/board$/],
  ['GET', /^\/api\/chat\/events$/],
  ['POST', /^\/api\/collab\/cards\/[^/]+\/reply$/],
  ['POST', /^\/api\/chat\/conversations\/[^/]+\/messages$/],
];
export const glassesAllowed = (method, path) => GLASSES_ALLOWED.some(([m, p]) => m === method && p.test(path));

const PAIR_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING = 20;
const PROBE_KEEP = 100;
const PROBE_FIELDS = ['from', 'net', 'online', 'battery', 'charging', 'v'];

export function glassesRoutes({ sessions, config, now = Date.now }) {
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

  r.get('/probe', (c) => {
    const seen = { at: new Date(now()).toISOString(), addrPrefix: addrPrefixOf(clientAddr(c, config.trustProxy)),
      userAgent: String(c.req.header('user-agent') ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) };
    for (const k of PROBE_FIELDS) {
      const v = c.req.query(k);
      if (typeof v === 'string') seen[k] = v.replace(/[^\w.:-]/g, '').slice(0, 32);
    }
    probes.unshift(seen);
    probes.length = Math.min(probes.length, PROBE_KEEP);
    return c.json({ ok: true, product: 'Digitaq Developer', serverTime: seen.at, seen });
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
