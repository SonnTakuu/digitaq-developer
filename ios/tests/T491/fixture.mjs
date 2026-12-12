// T-491 prototype check: loopback board with the idea pool and a stub speech-to-text, on a fixed port, plus a control
// port that takes the board offline (closes the listener: connection refused, like no network) and back online.
// Only on this Mac, synthetic owner, nothing touches the real board.
// Usage: node ios/tests/T491/fixture.mjs <port> <controlPort> <out.json>
//   GET http://127.0.0.1:<controlPort>/down | /up | /ideas | /log
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { serve } from '@hono/node-server';
import { poolFamily } from '../../../modules/board/tests/fixtures/idea-pool.mjs';

const [port, ctl, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const pool = await poolFamily(), f = pool.fam;
const TEXT = '手表上录的一句测试想法：表盘上点一下就能记下来。';
const log = [];
const stamp = (what) => { const line = `${new Date().toISOString()} ${what}`; log.push(line); console.log(line); };
f.app.chat.setBridges({ stt: { available: true, transcribe: async ({ bytes }) => { stamp(`stt ${bytes.length} bytes`); return { text: TEXT }; } } });

let server = null;
const handler = request => {
  const u = new URL(request.url);
  stamp(`req ${request.method} ${u.pathname}`);
  return f.app.fetch(request);
};
async function up() {
  if (server) return;
  server = serve({ fetch: handler, port, hostname: '127.0.0.1' });
  await new Promise(r => server.once('listening', r));
  f.app.config.publicOrigin = `http://127.0.0.1:${port}`;
  stamp('board up');
}
async function down() {
  if (!server) return;
  const s = server; server = null;
  s.closeAllConnections?.();
  await new Promise(r => s.close(r));
  stamp('board down');
}
await up();

async function ideas() {
  const r = await f.owner.req('GET', '/api/collab/ideas');
  return r.body;
}

createServer(async (req, res) => {
  const send = (o) => { res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(o, null, 1)); };
  try {
    if (req.url === '/down') { await down(); return send({ online: false }); }
    if (req.url === '/up') { await up(); return send({ online: true }); }
    if (req.url === '/ideas') return send(await ideas());
    if (req.url === '/log') return send(log);
    res.statusCode = 404; res.end();
  } catch (e) { res.statusCode = 500; res.end(String(e)); }
}).listen(ctl, '127.0.0.1');

const sid = f.owner.cookie.replace(/^nweb_sid=/, '');
writeFileSync(out, JSON.stringify({ origin: `http://127.0.0.1:${port}`, sid }), { mode: 0o600 });
stamp(`ready board ${port} control ${ctl}`);
process.on('SIGTERM', async () => { await down(); pool.close(); process.exit(0); });
