#!/usr/bin/env python
"""Render previews of pipeline outputs.

  .venv/bin/python tools/preview/render.py --layers terrain,roads --world --out DIR
  .venv/bin/python tools/preview/render.py --layers terrain,roads --place cascais_bay autodromo --out DIR
  .venv/bin/python tools/preview/render.py --layers roads --at -120,340 --mpp 0.1 --out x.png

  --layers A,B      layer names, drawn in the layers' own ORDER (--list-layers shows them)
  --world           the whole rectangle (default 5 m per pixel)
  --place NAME...   named windows of gazetteer.json (--list-places; `all` = every one)
  --at X,Z          a window centred on world metres
  --geo LAT,LON     the same, in degrees
  --mpp M           metres per pixel (default 0.25 for windows, 5 for the world)
  --size WxH        pixels (default 1400x1000)
  --out PATH        a directory (files are named <prefix><place>.png) or one .png file
  --prefix P        file name prefix; default: the layer names joined by '+'
  --stage-dir DIR   read stage outputs from here instead of .cache/stage
  --data DIR        an assembled data root, for layers that read one
  --opt WORD...     words handed to the layers as src.options
"""
import argparse
import importlib
import json
import pathlib
import sys
import time

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from canvas import Canvas  # noqa: E402
from source import Source  # noqa: E402

from common import world  # noqa: E402  (source.py put tools/pipeline on the path)


def layer_files():
    return {p.stem: p for p in sorted((HERE / "layers").glob("*.py")) if not p.stem.startswith("_")}


def load_layers(names):
    """Import layer modules and sort them by ORDER, then name."""
    known, out = layer_files(), []
    for n in names:
        if n not in known:
            sys.exit(f"no layer {n!r}; known: {', '.join(known)}")
        out.append((n, importlib.import_module(f"layers.{n}")))
    return sorted(out, key=lambda x: (getattr(x[1], "ORDER", 50), x[0]))


def gazetteer():
    return json.loads((HERE / "gazetteer.json").read_text(encoding="utf-8"))


def render(layers, src, x, z, mpp, w, h, title, path):
    """Draw the layers over one window and save it."""
    t = time.perf_counter()
    cv = Canvas(x, z, mpp, w, h)
    for _, module in layers:
        module.draw(cv, src)
    cv.frame(title)
    path.parent.mkdir(parents=True, exist_ok=True)
    cv.save(path)
    print(f"{path}  {w}x{h} at {mpp} m/px, {time.perf_counter() - t:.1f} s", flush=True)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--layers", default="terrain,roads")
    p.add_argument("--world", action="store_true")
    p.add_argument("--place", nargs="+", default=[])
    p.add_argument("--at")
    p.add_argument("--geo")
    p.add_argument("--mpp", type=float)
    p.add_argument("--size")
    p.add_argument("--out", default="tests/out/pipeline/preview")
    p.add_argument("--prefix")
    p.add_argument("--stage-dir")
    p.add_argument("--data")
    p.add_argument("--opt", nargs="+", default=[])
    p.add_argument("--list-layers", action="store_true")
    p.add_argument("--list-places", action="store_true")
    # values such as "-120,340" start with a minus sign: join them to their option
    argv = list(sys.argv[1:] if argv is None else argv)
    for i in range(len(argv) - 1):
        if argv[i] in ("--at", "--geo"):
            argv[i:i + 2] = [f"{argv[i]}={argv[i + 1]}", ""]
    a = p.parse_args([s for s in argv if s])
    if a.list_layers:
        for n, m in load_layers(layer_files()):
            print(f"{n:16} order {getattr(m, 'ORDER', 50):3}  {(m.__doc__ or '').strip().splitlines()[0]}")
        return
    places = gazetteer()
    if a.list_places:
        for n, g in places.items():
            print(f"{n:22} {g['x']:7} {g['z']:7}  {g['what']}")
        return
    w, h = (int(v) for v in (a.size or "1400x1000").split("x"))
    views = []
    if a.world:
        mpp = a.mpp or 5.0
        views.append(("world", (world.X_MIN + world.X_MAX) / 2, (world.Z_MIN + world.Z_MAX) / 2, mpp,
                      round((world.X_MAX - world.X_MIN) / mpp), round((world.Z_MAX - world.Z_MIN) / mpp)))
    for n in (list(places) if a.place == ["all"] else a.place):
        if n not in places:
            sys.exit(f"no place {n!r}; known: {', '.join(places)}")
        views.append((n, places[n]["x"], places[n]["z"], a.mpp or 0.25, w, h))
    if a.at or a.geo:
        c = [float(v) for v in (a.at or a.geo).split(",")]
        x, z = c if a.at else map(float, world.to_local(c[1], c[0]))
        views.append((f"at_{x:.0f}_{z:.0f}", x, z, a.mpp or 0.25, w, h))
    if not views:
        p.error("give --world, --place, --at or --geo")
    out = pathlib.Path(a.out)
    single = out.suffix == ".png"
    if single and len(views) > 1:
        p.error("--out names one file but several views were asked for")
    layers = load_layers([n for n in a.layers.split(",") if n])
    src = Source(a.stage_dir, a.data, a.opt)
    prefix = a.prefix if a.prefix is not None else "+".join(n for n, _ in layers) + "_"
    for name, x, z, mpp, vw, vh in views:
        render(layers, src, x, z, mpp, vw, vh, f"{name}   x {x:.0f}  z {z:.0f}", out if single else out / f"{prefix}{name}.png")


if __name__ == "__main__":
    main()
