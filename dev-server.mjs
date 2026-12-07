// Local server: static files from public/ plus the same API handlers the
// Netlify functions use, with the same security headers as netlify.toml.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRun, handleGrade, handleFix, handleFixRun } from './src/server/api.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
const securityHeaders = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};
const api = { '/api/run': handleRun, '/api/grade': handleGrade, '/api/fix': handleFix, '/api/fix/run': handleFixRun };

export function startServer(port = Number(process.env.PORT || 8787)) {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (api[url.pathname]) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const request = new Request(url, {
          method: req.method,
          headers: req.headers,
          body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
        });
        const response = await api[url.pathname](request);
        res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...securityHeaders });
        res.end(await response.text());
        return;
      }
      let file = path.normalize(url.pathname);
      if (file === '/' || file === '/fix' || file.startsWith('/lesson/')) file = '/index.html';
      const full = path.join(root, file);
      if (!full.startsWith(root)) throw new Error('outside root');
      const data = await readFile(full);
      res.writeHead(200, { 'content-type': types[path.extname(full)] ?? 'application/octet-stream', ...securityHeaders });
      res.end(data);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...securityHeaders });
      res.end('Not found');
    }
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = await startServer();
  console.log(`Nine to Fluent on http://localhost:${server.address().port}`);
}
