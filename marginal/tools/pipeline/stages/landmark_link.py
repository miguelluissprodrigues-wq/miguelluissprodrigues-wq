"""Which building masses belong to a landmark: `bld_link` records. Outputs: landmark_link.md."""
import json

from common import records, table
from common.stage import check

NAME = "landmark_link"
DEPS = ["places", "buildings"]
OPTIONAL = []
OVERRIDES = ["landmarks.json"]


def run(ctx):
    f, m = table.load(ctx.dep("buildings") / "footprints.parquet"), table.load(ctx.dep("buildings") / "masses.parquet")
    mass = dict(zip(f["key"], f["mass"]))
    known = set(records.read(ctx.dep("places"), "landmarks")["id"])
    owner = {}
    for r in json.loads((ctx.overrides / "landmarks.json").read_text(encoding="utf-8"))["landmarks"]:
        for b in r.get("buildings", []):
            check(r["id"] in known, f"landmark {r['id']} is not in the records of places")
            check(f"buildings:{b}" in mass, f"landmark {r['id']}: no footprint {b}")
            k = m["key"][mass[f"buildings:{b}"]]
            check(owner.setdefault(k, r["id"]) == r["id"], f"mass {k} belongs to {owner[k]} and to {r['id']}")
            n = int(m["count"][mass[f"buildings:{b}"]])
            check(n <= 20, f"landmark {r['id']}: its mass has {n} footprints; mark the building `own` in overrides/buildings.json")
    keys = sorted(owner)
    records.write(ctx, "bld_link", {"mass": keys, "landmark": [owner[k] for k in keys]})
    ctx.log(f"{len(keys)} masses of {len(set(owner.values()))} landmarks")
