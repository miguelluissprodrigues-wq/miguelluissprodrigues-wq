/**
 * What the published package may hold (DESIGN 1.4, 1.5, 1.8, A.9). Every check returns the
 * problems it found as lines of text; an empty array is a pass.
 */
import { lstat, readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { transform } from 'esbuild';

export const MAX_FILES = 440;
export const MAX_FILE_BYTES = 32 * 1024 * 1024;
const TYPES = new Set(['.html', '.js', '.json', '.css', '.png', '.jpg', '.webp', '.svg', '.mp3', '.wav']);
const TEXT = new Set(['.html', '.js', '.json', '.css', '.svg']);
const HOSTS = new Set(['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com']);
/** What `src/boot/importmap.js` writes, and nothing else of that host: anybody can publish there. */
const LIBRARIES = 'https://cdn.jsdelivr.net/npm/';
const NAMESPACE = /^http:\/\/www\.w3\.org\/\d{4}\/[\w/]+$/;

/**
 * Ends of host names that a string must not have. Not all there are: some are also ends of file names (`.md`, `.sh`) or words
 * that end the names of our own commands (`ocean.at`, `post.info`, `.run`, `.to`, `.page`).
 */
const SUFFIXES = 'com|org|net|edu|gov|biz|xyz|site|online|shop|cloud|tech|app|dev|ai|io|co|tv|gg|cc|ly|uk|eu|pt|es|fr|de|nl|ch|ie|br|ca|au|nz|jp|cn|kr|ru|pl|se|fi|dk|cz|gr|ro|ua|tr';
/** A string that begins with a host name or an IPv4 address, with nothing or a port or a path behind it. */
const BARE_HOST = new RegExp(`(?<=["'\`]\\s*)(?:(?:[a-z0-9_-]+\\.)+(?:${SUFFIXES})|\\d{1,3}(?:\\.\\d{1,3}){3})(?=\\.?(?:[/:?#\\\\]|\\s*["'\`,]))`, 'gi');

const NETWORK = /\b(?:fetch|fetchLater|XMLHttpRequest|WebSocket|WebTransport|RTCPeerConnection|sendBeacon|EventSource|Worker|SharedWorker|serviceWorker|importScripts)\b/g;
/** The only uses of the network, without white space, each at most once: `ctx.assets`, and the local-only question whether data exists. */
const OWN_FETCH = [
  /await fetch\(url\d*\(path\d*\)\)/,
  /\(await fetch\(assets\d*\.url\("data\/manifest\.json"\)\)\)\.status===200/,
];

/** Other names that DESIGN 1.4 and 1.5 forbid: code made from text, worklets, pictures loaded by an element. */
const FORBIDDEN = /\beval\b|\bFunction\(|\b[aA]udioWorklet\w*|\bnew Image\b|\bcreateElement\("img"\)/g;
/** `window[key]` with a key that is not written out could be any of the names above. */
const COMPUTED = /\b(?:globalThis|window|self|navigator)(?:\?\.)?\[(?!"[^"\\]*"\])/g;
/** Files that a computed `import()` asks for are not in the package. The two that are meant, each at most once. */
const COMPUTED_IMPORT = /\bimport\((?!"[^"\\]*"\))/g;
const OWN_IMPORT = [
  /import\(new URL\(path\d*,import\.meta\.url\)\.href\)/,                          // the registry without its table, in src/main.js
  /import\(window\.__MARGINAL_ROOT__\+"src\/app\.js"\)/,                          // the entry, in src/boot/start.js
];

/** Hosts named by a shipped text, comments included. */
export function auditHosts(path, text) {
  const plain = text.replace(/\\\//g, '/').replace(/%3A/gi, ':').replace(/%2F/gi, '/');
  const bad = new Set();
  // `scheme://host`, and `//host` where a string, an attribute, an entry of a `srcset` or a CSS url() begins.
  for (const [, url] of plain.matchAll(/((?:\b[a-z][a-z0-9+.-]*:|(?<=["'`(=,]\s*))\/\/[^\s"'`<>()\\,;]*)/gi)) {
    const [, scheme, host] = /^([a-z][a-z0-9+.-]*:)?\/\/([^/?#]*)/i.exec(url);
    if (!scheme && !host) continue;                  // a line comment after a bracket
    const known = HOSTS.has(host) && (!scheme || scheme === 'https:') && (host !== 'cdn.jsdelivr.net' || url === LIBRARIES);
    if (!known && !NAMESPACE.test(url)) bad.add(`${path}: foreign host in "${url.slice(0, 100)}"`);
  }
  // Browsers read `https:host` and `https:/host` as `https://host`, and a backslash as a slash.
  for (const [url] of plain.matchAll(/(?<=["'`(=]\s*)(?:https?|wss?|ftp):(?!\/\/)[\\/]*[\w[$][^\s"'`<>()]*/gi)) bad.add(`${path}: foreign host in "${url.slice(0, 100)}"`);
  for (const [host] of plain.matchAll(BARE_HOST)) if (!HOSTS.has(host.toLowerCase())) bad.add(`${path}: "${host}" looks like a foreign host`);
  return [...bad];
}

/**
 * Network and worker interfaces used by shipped code, and what else could load or run something from elsewhere. Names in comments
 * do not count, names in strings do.
 */
export async function auditNetwork(path, text) {
  let code = extname(path) === '.html'
    ? text.replace(/<!--[\s\S]*?-->/g, '')
    : (await transform(text, { minifyWhitespace: true, charset: 'utf8', legalComments: 'none' })).code;
  for (const own of [...OWN_FETCH, ...OWN_IMPORT]) code = code.replace(own, '');
  const find = (pattern, say) => [...code.matchAll(pattern)].map((m) => (
    `${path}: ${say(m[0])}, at "${code.slice(Math.max(0, m.index - 40), m.index + 50).replace(/\s+/g, ' ')}"`));
  return [
    ...find(NETWORK, (name) => `${name} outside ctx.assets`),
    ...find(FORBIDDEN, (name) => `${name} is not allowed`),
    ...find(COMPUTED, (name) => `${name}…] by a computed name`),
    ...find(COMPUTED_IMPORT, () => 'import() of a computed path'),
  ];
}

/** Files below `dir`, sorted, with `/` in their paths. A link or any other odd entry is listed as a problem, not followed. */
export async function listFiles(dir) {
  const files = [];
  const problems = [];
  const walk = async (below) => {
    for (const name of (await readdir(join(dir, below))).sort()) {
      const as = below ? `${below}/${name}` : name;
      const info = await lstat(join(dir, as));
      if (info.isDirectory()) await walk(as);
      else if (info.isFile()) files.push({ as, size: info.size });
      else problems.push(`${as}: ${info.isSymbolicLink() ? 'a symbolic link' : 'not a plain file'}`);
    }
  };
  await walk('');
  files.sort((a, b) => (a.as < b.as ? -1 : 1));
  return { files, problems };
}

/** Audit a finished package directory. */
export async function auditPackage(dir) {
  const { files, problems } = await listFiles(dir);
  // publish.json is written after the audit and lies in the package too.
  const count = files.filter((f) => f.as !== 'publish.json').length + 1;
  if (count > MAX_FILES) problems.push(`${count} files; at most ${MAX_FILES} are allowed`);
  for (const { as, size } of files) {
    const type = extname(as);
    if (size > MAX_FILE_BYTES) problems.push(`${as}: ${size} bytes; at most ${MAX_FILE_BYTES} are allowed`);
    if (!TYPES.has(type)) problems.push(`${as}: files of type "${type}" cannot be published`);
    if (!TEXT.has(type) || size > MAX_FILE_BYTES) continue;
    const text = await readFile(join(dir, as), 'utf8');
    problems.push(...auditHosts(as, text));
    if (type === '.js' || type === '.html') problems.push(...await auditNetwork(as, text));
    if (type === '.html' && text.includes('data-cdn')) problems.push(`${as}: carries a data-cdn attribute`);
  }
  return problems;
}
