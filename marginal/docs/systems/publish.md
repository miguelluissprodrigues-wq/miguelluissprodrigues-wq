# Publishing the page (`tools/publish`)

The repository is a plain-module static site and runs from `index.html` without a build. The
published page is a **package** made from the same files: the code in one file, the map data
copied. One version of the hosted page may hold at most **512 files**; the package may hold
at most 440 (DESIGN A.9).

## Build

```
npm install          # once: esbuild, the only development dependency
npm run dist         # = node tools/publish/build.mjs [--out <directory>]
```

It takes about two seconds and writes `dist/` (git-ignored), replacing an earlier package.
It refuses to replace a directory without a `publish.json`. When anything is wrong it exits
with 1, says what, and leaves no package. Same input, same bytes: the list holds no dates and no local paths.

| in `dist/` | from |
|---|---|
| `index.html` | the repository's; its root element gets `data-build`, the first 16 hex digits of the SHA-256 of `src/app.js`, by which the pace keeper knows a new build (`buildOf` in `src/core/gfx/pace.js`) |
| `src/boot/importmap.js` | unchanged: three.js and Rapier come from the CDN, never from the package |
| `src/boot/start.js` | the repository's; the one string `'src/main.js'` becomes `'src/app.js'` (it, not `index.html`, names the entry module) |
| `src/app.js` | `src/main.js`, the systems of the manifest and all they import |
| `data/**` | byte for byte |
| `publish.json` | the list `{ files: [{ as, size, sha256 }] }`, sorted; **not uploaded**, not in itself |

## The bundle

`bundle.mjs`, esbuild, ES module output, target `esnext`: nothing is translated. It is **not
minified**: names stay as written (a name used in two files gets a number: `clamp2`) and each module
starts with a `// src/…` line, so a stack trace from a player can be read.

**Systems.** The registry imports systems by computed path, which a bundler cannot follow. The
generated entry fills `bundled.systems` of `src/core/systems.js`: `{ [registry path]: () => import(…) }`,
exactly the ids of `src/systems.manifest.js`. `SystemHost.load` takes a system from that table when it is
there and otherwise imports as always. That is the only difference in the engine. A system still
evaluates when it is loaded, so one that throws is recorded under its id and the rest go on. Systems outside the manifest are not shipped. The
harness is not in the package.

**Rapier.** A static `import RAPIER from '@dimforge/rapier3d-compat'` would be lifted to the top of
the bundle and hold back everything, the progress bar included, until 4 MB have arrived. The build turns it into
an awaited import inside the module that has it: the physics system waits for it, as in the plain form.
`three` and `three/addons/…` stay static imports.

**One file.** Everything in the manifest is needed before first play, so chunks cannot postpone anything.
Measured with `measure.mjs --runs 1` on 24 December 2026 (real map, `low`, twelve systems, 150 ms round trips, 8 Mbit/s, HTTP/2 and gzip,
software rendering on a busy machine), without the 21 library requests (6.7 MB, 2.1 MB gzipped):

| | plain modules | package | split at every import |
|---|---|---|---|
| own code: requests | 255 | 4 | 30 |
| own code: bytes raw / gzipped | 2 865 138 / 981 931 | 2 641 175 / 750 801 | 2 489 965 / 737 302 |
| map data up to the title menu: requests, bytes gzipped | 15, 6.0 MB | 16, 6.1 MB | 16, 6.1 MB |
| from Play until the car can be driven | 1 request, 0.07 MB | none | none |
| **all before the car can be driven**: requests, bytes gzipped | 271, 7.06 MB | 20, 6.83 MB | 46, 6.81 MB |
| title card painted | 0.44 s | 0.38 s | 0.41 s |
| progress bar starts to move | 1.9 s | 3.0 s | 1.6 s |
| title menu | 27.1 s | 27.2 s | 27.4 s |
| Play until the car can be driven | under 0.1 s | under 0.1 s | under 0.1 s |

The one request after Play is a file (0.2 MB) that the package had already got before the menu: the world caches the remaining data in the background, and
driving does not wait for it.

The bundle saves requests and a quarter of the code's transfer. It does **not** make the menu appear sooner here:
building the world in software rendering takes most of that time. The bar starts 1.1 s later, because the code runs only when
all of it has arrived. Splitting brings that back but not an earlier menu, and gives far more than the six chunks
allowed, so the package keeps one file. A phone on a mobile network was not measured. Data are nearly nine tenths of the
transfer without the libraries: that is where a faster start has to come from.

## Audit

`audit.mjs`, part of every build, over the finished directory:

- at most 440 files, `publish.json` included; none over 32 MiB; no symbolic links;
- only the file types of DESIGN 1.5;
- no host in any `.html .js .json .css .svg`, comments included, except `https://cdn.jsdelivr.net/npm/` (exactly that, as
  `src/boot/importmap.js` writes it: anybody can publish below it), `https://fonts.googleapis.com`, `https://fonts.gstatic.com` and
  `http://www.w3.org/<year>/…` namespaces. A URL put together from parts (`` `https://${x}` ``) fails too, and so do `https:host`,
  `//host` at the start of a string or of an entry of a `srcset`, and a string that begins with a bare host name (`'example.org/x'`) or IPv4 address;
- no `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `EventSource`, `Worker` or relatives in shipped code,
  also as a string (`window['fetch']`), except two exact statements, once each: the fetch of `ctx.assets` and the
  question of `src/main.js` whether `data/manifest.json` exists, which only a local page asks. If one of them is
  rewritten the build fails; then change `OWN_FETCH` knowingly;
- no `globalThis[…]`, `window[…]`, `self[…]`, `navigator[…]` with anything but a written-out name in the brackets;
- no `import()` of a computed path except the registry importer of `src/main.js` and the entry in `src/boot/start.js`, once each: the file would not be in the
  package. `tests/unit/core.repo.test.mjs` says the same of `src/`;
- no `eval`, `Function(…)`, audio worklet, `new Image` or `createElement('img')` (DESIGN 1.4, 1.5);
- no `data-cdn` in the page.

**What still gets through.** The audit reads text; it is a net for mistakes, not a wall against somebody who wants to hide something. It does not see: a host
name whose ending is not in `SUFFIXES` (rare ones, and those that are also ends of file names or of our own debug commands: `.md`, `.info`, `.at`, `.to`, `.run`, `.page`),
one in the middle of a longer sentence without `//`, or one put together from pieces that do not look like one; a network function reached through another name for the global
object (`const w = window; w[k]`, `Reflect.get`, `document.defaultView`). The Content-Security-Policy of the host is the wall.

## Republish

1. `npm run dist`, then `node tests/e2e/run.mjs dist.smoke`. The test builds a package of its own from
   the same sources.
2. `node tools/publish/diff.mjs .cache/publish/live.json > /tmp/plan.json`. `live.json` describes the version
   that is live now: any object with `files: [{ as, sha256 }]`. The answer is

   ```json
   { "batches": [{ "files": [{ "as": "src/app.js", "path": "/…/dist/src/app.js" }], "remove": ["src/main.js"] }] }
   ```

   One upload call per batch, in order: `files` is what to send (new and changed), `remove` what to
   delete. A batch holds at most 250 files and 60 MiB, and at most 250 removals. Give each call the version that the call before returned.
   `--dist <directory>` names another package. The tool first checks that the package is still what was built.
3. After the last batch, put the `files` of `dist/publish.json` in place of those in
   `.cache/publish/live.json`, and the new version id beside them.

Each batch goes live by itself. Data go first; the code goes last, in one batch, with the removals, so until then
the old version finds all its files. In between, the old code runs on whatever new data were sent: when
the data format changed, do not pause between batches. If old and new files together would pass 512, the removals go first and the
tool says so; the page is then broken until the last batch.

## API

| function | |
|---|---|
| `build({ root, out })` (`build.mjs`) | → `{ out, files, bytes, modules }`; throws with every problem of the audit |
| `bundle({ root, split })` (`bundle.mjs`) | → `{ files: [{ as, bytes }], modules }`; `split`: esbuild's chunks, for measuring only |
| `systemPaths(manifest, registry)`, `entrySource(paths)` | the static table |
| `auditPackage(dir)`, `auditHosts(path, text)`, `auditNetwork(path, text)` (`audit.mjs`) | → problems as text; empty is a pass |
| `plan(live, next)` (`diff.mjs`) | → `{ batches: [{ files, remove }], peak, removeFirst }`, paths only |
| `stage()` (`stage.mjs`) | for tests: a frozen copy of the game and its package in temporary directories, each served by its own copy of `tools/serve.mjs`; `launcher(dir)` gives `launch`, `run`, `runPhone`, `PHONES` for it |

`node tools/publish/measure.mjs [--runs 2] [--latency 150] [--mbit 8]` compares the plain modules, the package
and a split bundle on the real map: requests, bytes and times up to the title menu, and from Play until a car can be driven.

Tests: `tests/unit/dist.package.test.mjs`, `tests/e2e/dist.smoke.mjs`.

## Known limits

- `bundled.systems` is read by the system registry only. Write the path of any other `import()` out, as `vehicles` does for its models; the build refuses a
  computed one.
- The game asks for the pointer lock, which a sandboxed frame may refuse, and Chromium logs the refusal. The smoke test ignores that message only. The screen
  wake lock is not asked for where the frame's permissions policy forbids it.
- Two runs of the *same* form differ by a few hundred triangles of houses when files arrive in another order (the
  picture was the same). The smoke test therefore lets files arrive one at a time, in both forms; then triangles,
  draw calls and pictures are equal to the last one.
- The smoke test drives on two profiles, `high` on a desktop and `low` on the reference phone held wide, each against the plain modules. The third, the reference
  phone upright on `high`, is the package alone: boot, Play, two seconds of the pedal.
