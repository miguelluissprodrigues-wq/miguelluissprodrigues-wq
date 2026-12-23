/**
 * Static development server.
 *   node tools/serve.mjs [--port 8080] [--hosted]
 *
 * `--hosted` imitates the game's host: a Content-Security-Policy, an
 * `<iframe sandbox="allow-scripts">` around the page, CORS on every file, and the two
 * libraries under a fake CDN root `/npm/<package>@<version>/`. Only `index.html`, `src/`,
 * `data/` and the fixture world are reachable then.
 */
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.map': 'application/json', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};
const PUBLISHED = /^\/(index\.html$|src\/|data\/|tests\/fixtures\/world\/)/;

function policy(origin) {
  return [
    "default-src 'none'",
    `script-src ${origin}/src/ ${origin}/npm/ 'unsafe-inline' 'wasm-unsafe-eval'`,
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com data:',
    `img-src ${origin} data: blob:`,
    `connect-src ${origin}`,
    `media-src ${origin} data: blob:`,
    "base-uri 'none'", "form-action 'none'",
  ].join('; ');
}

function shellPage(origin, search) {
  const params = new URLSearchParams(search);
  params.set('cdn', origin + '/npm/');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Hosted</title><link rel="icon" href="data:,">
<style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%;display:block}</style></head>
<body><iframe id="game-frame" sandbox="allow-scripts" src="/index.html?${params.toString().replace(/&/g, '&amp;')}"></iframe></body></html>`;
}

/** Map a request path to a file below the root, or null. */
function resolve(path, hosted) {
  let p = path === '/' ? '/index.html' : path;
  if (p.endsWith('/')) p += 'index.html';
  if (hosted) {
    const lib = /^\/npm\/((?:@[^/]+\/)?[^/@]+)@[^/]+\/(.+)$/.exec(p);
    if (lib) p = `/node_modules/${lib[1]}/${lib[2]}`;
    else if (!PUBLISHED.test(p)) return null;
  }
  const file = normalize(join(ROOT, p));
  if (!file.startsWith(ROOT) || file.slice(ROOT.length).split(sep).some((s) => s.startsWith('.'))) return null;
  return file;
}

/**
 * Start a server on 127.0.0.1.
 * @param {{ port?: number, hosted?: boolean }} [o] port 0 picks a free one
 * @returns {Promise<{ origin: string, port: number, close: () => Promise<void> }>}
 */
export async function serve({ port = 0, hosted = false } = {}) {
  let origin = '';
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const headers = { 'cache-control': 'no-cache' };
    if (hosted) headers['access-control-allow-origin'] = '*';
    let path;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, headers).end();
      return;
    }
    if (hosted && path === '/') {
      res.writeHead(200, { ...headers, 'content-type': TYPES['.html'] }).end(shellPage(origin, url.search));
      return;
    }
    const file = resolve(path, hosted);
    try {
      if (!file) throw new Error('not served');
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
      headers['content-type'] = TYPES[extname(file)] || 'application/octet-stream';
      headers['content-length'] = info.size;
      if (hosted && path === '/index.html') headers['content-security-policy'] = policy(origin);
      res.writeHead(200, headers);
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch {
      // Boot asks whether real data exists; "no" must not log a console error.
      const status = path === '/data/manifest.json' ? 204 : 404;
      res.writeHead(status, headers).end(status === 404 ? 'Not found' : undefined);
    }
  });
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', done);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    port: server.address().port,
    close: () => new Promise((done) => {
      server.close(() => done());
      server.closeAllConnections();
    }),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--port');
  const { origin } = await serve({ port: i >= 0 ? Number(args[i + 1]) : 8080, hosted: args.includes('--hosted') });
  console.log(`MARGINAL  ${origin}/\nharness   ${origin}/tests/harness/index.html?sys=`);
}
