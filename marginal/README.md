# MARGINAL — Costa do Sol

An original open-world driving game for the browser, set on the real Cascais–Estoril coast.
Static site, no build step: three.js and Rapier through an import map, plain ES modules.

```sh
npm ci                                       # three and rapier, for local runs
node tools/serve.mjs                         # http://127.0.0.1:8080/
node --test "tests/unit/*.test.mjs"          # unit tests
node tests/e2e/run.mjs [prefix…]             # browser tests (needs Playwright, installed globally)
```

- `docs/DESIGN.md` — architecture and rules. `docs/GAME_DESIGN.md` — the game. `docs/DATA_FORMAT.md` — world data.
- `docs/systems/core.md` — start here to write a system; one file per system beside it.
- `tests/harness/index.html?sys=<id>` — run one system alone. Without `data/` the small fixture world is used.

Map data © OpenStreetMap contributors (ODbL), via Overture Maps Foundation. Elevation: Mapzen Terrain
Tiles on AWS (EU-DEM, SRTM, GMTED, ETOPO1).
