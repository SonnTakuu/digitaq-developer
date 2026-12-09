// 运行管理（T-414）：App「设置 › 运行管理」只转发到本机 ops-ctl 的 HTTP 入口（和菜单栏小工具同一个），这里不写任何启停逻辑。
// 入口地址来自 NWEB_OPS_URL（原生运行填 http://127.0.0.1:18790）；只放行下面这几种命令，其余一律拒绝。
const ID = /^[a-z][a-z0-9-]{0,31}$/;
export const ACTOR = 'App·产品负责人按';
const TIMEOUT_MS = 120_000;

// 命令 → 校验。返回要交给 ops-ctl 的参数表，不合格返回 null。
export function opsArgs(body) {
  const a = Array.isArray(body?.args) ? body.args : null;
  if (!a || !a.length || a.length > 6 || a.some(x => typeof x !== 'string' || x.length > 40)) return null;
  const [cmd, p, q] = a;
  const only = (n) => a.length === n;
  switch (cmd) {
    case 'status': case 'restore-all': case 'impact': return only(1) ? [cmd, '--json'] : null;
    case 'start': case 'stop': case 'restart': return only(2) && ID.test(p) ? [cmd, p, '--json'] : null;
    case 'logs': {
      if (!ID.test(p ?? '')) return null;
      let n = 60;
      if (a.length === 4 && a[2] === '-n' && /^\d{1,3}$/.test(a[3])) n = Math.min(200, Math.max(1, Number(a[3])));
      else if (!only(2)) return null;
      return ['logs', p, '-n', String(n), '--json'];
    }
    case 'keep-sora': case 'pause-intake': return only(2) && (p === 'on' || p === 'off') ? [cmd, p, '--json'] : null;
    case 'restart-team': return only(2) && (p === '--wait' || p === '--now') ? [cmd, p, '--json'] : null;
    default: return null;
  }
}

export async function callOps(url, args, fetchImpl = fetch) {
  const r = await fetchImpl(url.replace(/\/+$/, '') + '/ops', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ args, actor: ACTOR }), signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const j = await r.json();
  let out = null;
  try { out = JSON.parse(j.out || 'null'); } catch { out = null; }
  return { rc: j.rc, out, err: String(j.err || '').slice(-300) };
}
