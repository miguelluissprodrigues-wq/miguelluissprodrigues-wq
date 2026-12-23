"""Every distinct string that ships in a data root, with where it stands and how often it is used.

    .venv/bin/python tools/pipeline/list_names.py [data root] [output file]

Default: `data/` → `.cache/review/names.txt`. Columns, tab separated: source, count, string. For
names the count is the number of records that show it. Read before publishing: only street, zone,
station and landmark names of the map may ship, never a business, a brand or a private person.
"""
import collections
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import paths  # noqa: E402


def collect(root):
    out = collections.Counter()
    load = lambda n: json.loads((root / n).read_text(encoding="utf-8"))
    roads, places = load("roads.json"), load("places.json")
    names = roads["names"]
    for i in roads["edges"]["name"]:
        out["roads.json street name (edges)", names[i]] += 1
    for i in roads["rail"]["stations"]["name"]:
        out["roads.json station name (stations)", names[i]] += 1
    used = {n for _, n in out}
    for n in names:
        if n not in used:
            out["roads.json name without a user", n] += 0
    for s, col in (("zones", "name"), ("landmarks", "id"), ("landmarks", "name"), ("anchors", "id")):
        for v in places[s][col]:
            out[f"places.json {s}.{col}", v] += 1

    def walk(o, where):
        if isinstance(o, str):
            out[where, o] += 1
        elif isinstance(o, dict):
            for k, v in o.items():
                out[f"{where.split(' ')[0]} (key)", k] += 1
                walk(v, where)
        elif isinstance(o, list) and o and not isinstance(o[0], (int, float)):
            for v in o:
                walk(v, where)
    walk({k: v for k, v in roads.items() if k != "names"}, "roads.json other")
    walk({k: ({c: x for c, x in v.items() if (k, c) not in {("zones", "name"), ("landmarks", "id"), ("landmarks", "name"), ("anchors", "id")}}
              if isinstance(v, dict) else v) for k, v in places.items()}, "places.json other")
    for f in sorted(root.rglob("*.json")):
        rel = f.relative_to(root).as_posix()
        if rel not in ("roads.json", "places.json"):
            walk(json.loads(f.read_text(encoding="utf-8")), f"{rel.split('/')[0] + '/*' if '/' in rel else rel} value")
    return out


def main():
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else paths.DATA
    to = Path(sys.argv[2]) if len(sys.argv) > 2 else paths.CACHE / "review" / "names.txt"
    got = collect(root)
    rows = sorted(got.items(), key=lambda r: (r[0][0], r[0][1]))
    to.parent.mkdir(parents=True, exist_ok=True)
    to.write_text("".join(f"{src}\t{n}\t{text or '(empty)'}\n" for (src, text), n in rows), encoding="utf-8")
    per = collections.Counter(src for src, _ in got)
    print("\n".join(f"{n:6} {src}" for src, n in sorted(per.items())))
    print(f"{len(rows)} lines → {to}")


if __name__ == "__main__":
    main()
