import { readFile, realpath } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

function asset(directory, prefix, fixedName) {
  return async c => {
    const name = fixedName || c.req.path.slice(prefix.length);
    const type = types[extname(name)];
    if (!type || name.split('/').some(part => !part || part.startsWith('.') || /[%\\]/.test(part))) return c.notFound();
    try {
      const folder = await realpath(resolve(root, directory));
      const file = await realpath(resolve(folder, name));
      if (!file.startsWith(folder + sep)) return c.notFound();
      return new Response(await readFile(file), { headers: {
        'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      } });
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) return c.notFound();
      throw error;
    }
  };
}

export function mountStatic(app, registeredNames) {
  const shell = asset('web', '', 'index.html');
  for (const path of ['/', '/chat/', '/chat/list', '/settings']) app.get(path, shell);
  app.get('/sw.js', asset('web', '', 'sw.js'));
  // T-156 第二期：旧的独立预览外壳（NView）撤了，入口只留原型设计器；原来的地址跳过去（带 ?ticket=T-… 就进那张工单的打磨对话）
  for (const path of ['/nview', '/nview/', '/nview/index.html']) app.get(path, c => {
    const ticket = c.req.query('ticket');
    return c.redirect('/?collab=design' + (/^T-\d{3,}$/.test(ticket ?? '') ? `&ticket=${ticket}` : ''), 302);
  });
  for (const dir of ['web', 'brand', ...registeredNames.map(name => `modules/${name}/web`)]) {
    const prefix = '/' + dir + '/';
    if (dir !== 'brand') app.get(prefix, asset(dir, prefix, 'index.html'));
    app.get(prefix + '*', asset(dir, prefix));
  }
  // Path routing for the single-file web client: files at the web root are served as they are,
  // any other page path gets the shell. API paths keep their JSON 404.
  const rootAsset = asset('web', '/');
  app.get('*', c => {
    const path = c.req.path;
    if (path.startsWith('/api/')) return c.notFound();
    return extname(path) ? rootAsset(c) : shell(c);
  });
}
