# matlib — shared surface layers

`src/gfx/matlib/`. Tileable surfaces (asphalt, calçada, plaster, ashlar …) drawn by code on the GPU into **one** RGBA8 array
texture: one sampler in a shader, one copy in memory for all systems that acquire it (today `terrain` and `buildings`; `streets` and `landmarks`
may). The copy is found by `ctx.gfx`, because every system has a `ctx` object of its own. Not a system: a library that takes `ctx`. No events, no commands, no saved state (`terrain.atlas('detail')` shows all layers).

| file | content |
|---|---|
| `layers.js` | `LAYERS`: names, metres of one repeat, average (`mean`), layout; `layout(low)`, `bytes(low)` (pure, Node) |
| `draw.js` | GLSL that draws the layers |
| `index.js` | `acquireMatlib(ctx)` |

## API

```js
import { acquireMatlib } from '../../gfx/matlib/index.js';
const lib = acquireMatlib(ctx);          // in init(), and again in the init after a change across Low
await lib.ready;                         // optional; until then the layers are black
extendMaterial(m, { uniforms: { ...lib.uniforms }, fragmentHead: lib.glsl + '…', fragmentColor: '… matTex(MAT_PLASTER, uv) …' });
lib.release();                           // in dispose(); the last one frees the texture
```

| member | meaning |
|---|---|
| `uniforms` | `{ uMatlib: { value } }`, the only sampler |
| `glsl` | declarations and helpers for a fragment shader; may stand twice in one shader (guarded by `MATLIB`) |
| `layer(name)` | number of a layer for attributes and uniforms; `RangeError` for an unknown name (inherited ones like `toString` too) |
| `texture`, `size`, `layers` | the array texture, texels a side, layers drawn |
| `ready` | promise, settles when all layers and mips are drawn (scheduler job `matlib`, priority 3) |
| `release()` | give the library back; calling it twice does no harm. The texture and its entry `matlib` in `gfx.track` stay until the last holder has let go |

GLSL: constants `MAT_<NAME>` (float layer numbers), `MAT_SIZE` (texels a side);

- `vec4 matTex(float layer, vec2 uv)`, `vec4 matTexGrad(layer, uv, dx, dy)` — uv in repeats. Inside a branch use the second.
- `vec4 matTexSoft(layer, uv, dx, dy)` — one trilinear fetch, no anisotropy: for `noise` and other layers nobody looks at closely. May stand in a branch.
- `vec2 matSlope(vec4 t)` — slope of the relief along u and v; tilt the normal by `normalize(n − (s.x · tangent + s.y · bitangent) · bump)`.
- `float matRough(float rough, float bump, float texels)` — roughness that takes up the relief the mips have smoothed away
  (specular antialiasing); `texels` = layer texels across one pixel = `length(dFdx(uv)) * MAT_SIZE`.

## Layers

R = lightness around 0.5, G = mask, B A = slope around 0.5 (half the height step between texels of a 512² tile). `metres`: size of one repeat the
drawing is made for. Vertical surfaces: u along the wall, v **up**.

| name | metres | mask G | on Low |
|---|---|---|---|
| `asphalt` | 1.9 | pale chips | yes |
| `calcada` | 3 | odd dark stones | yes |
| `setts` | 3 | see below | → `calcada` |
| `cobble` | 3 | dark setts | yes |
| `grass`, `turf` | 3.2, 2.2 | dry blades | yes |
| `soil` | 4 | pebbles | yes |
| `sand` | 5 | shell | yes |
| `trampled` | 4.5 | – | → `sand` |
| `rock` | 7.5 | lighter areas | yes |
| `strata` | 9 | shade under a ledge | → `rock` |
| `litter` | 4 | pale leaves | yes |
| `stones` | 2.2 | pale stones | yes |
| `concrete` | 4 | stains; no joints | yes |
| `covers` | four decals | coverage | yes |
| `spills` | four decals | coverage | yes |
| `plaster` | 2.4 | hairline cracks | → `stains` |
| `roughcast` | 1.6 | – | → `stains` |
| `flaked` | 2.6 | 1 where bricks show | → `stains` |
| `ashlar` | 2.8 | joints; blocks 0.70 × 0.35 m, running bond | → `stains` |
| `rubble` | 2.4 | mortar | → `stains` |
| `boards` | 2.6 | bolt holes, seams; boards 16 cm wide, upright | → `stains` |
| `ribbed` | 1.8 | laps, screws; ribs every 20 cm along v | → `stains` |
| `stains` | 11 | own layout | yes |
| `noise` | 83 | own layout | yes |

- `setts`: R, G = way to the centre of the stone of `calcada` at the same uv, `(255 · rg − 128) / MAT_SETT_STEP` texels (roughly `(rg − 0.5) · MAT_SETT`
  repeats); B = random number of the stone; A = 0 in the joint, 1 on top. Filtered values are wrong across joints. **`vec2 matSettCentre(vec2 uv)`** gives the
  centre in repeats, bit for bit the same everywhere on a stone, so that a hard decision made there holds for the whole stone. Not on Low.
- `stains`: R streaks running down (v), G damp blotches, B hairline cracks, A fine noise. `noise`: large, large, medium, fine noise around 0.5.
- `covers`, `spills`: four cells of ½ × ½ (manhole, gully, chamber cover, tar on cracks; oil, tyre marks, leaves, damp), see `src/world/terrain/decals.js`.

A layer that stands in on Low has another layout than the one asked for: a shader that uses mask or slope needs its own Low branch.

## Tiers, memory, cost

| | low | medium, high, ultra |
|---|---|---|
| texels a side | 256 | 512 |
| layers | 15 | 25 |
| memory (`matlib` in `gfx.track`) | 5.0 MB | 33.3 MB |
| anisotropy | 2 | 4 (ultra 8) |

It is the same texture on medium, high and ultra, and keeps the anisotropy of the tier it was first acquired on. Drawing is two passes a layer and one mip chain at the end, one pass a slice; a scratch
target of one layer exists meanwhile. After a lost context core re-creates the systems, which acquire and draw it again.

## Adding a layer

Append to `LAYERS` (order is free, numbers are looked up by name), add a branch to `surface()` in `draw.js` that returns height (−2 … 6), lightness and
mask and repeats after 1, and a row here. A layer costs 1.4 MB. The array may hold 256 layers.
