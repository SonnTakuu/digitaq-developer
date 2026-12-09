// Disposable child: start the real host against the caller's synthetic database only.
import { serve } from '@hono/node-server';
import { createApp } from '../../../../server/index.mjs';

process.once('message', config => {
  const app = createApp({ config, webDir: config.dataDir });
  serve({ hostname: '127.0.0.1', port: 0, fetch: app.fetch }, ({ port }) => process.send(port));
});
