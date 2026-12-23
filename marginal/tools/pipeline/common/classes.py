"""Class table access: names <-> ids of every enumeration of `overrides/classes.json`.

    from common import classes
    classes.id("surface", "asphalt")          -> 10
    classes.name("surface", 10)               -> "asphalt"
    classes.entry("roadClass", "primary")     -> {"id": 2, "name": "primary", "width": 7, ...}
    classes.mask("edgeFlag", "bridge", "link")-> 5      (flag enumerations: ids are bit indices)
    classes.flags("edgeFlag", 5)              -> ["bridge", "link"]
"""
import functools
import json

from . import paths


@functools.lru_cache(maxsize=1)
def table():
    """The whole table {enum: [entry, ...]}; checked: id == index, names unique."""
    data = json.loads((paths.OVERRIDES / "classes.json").read_text(encoding="utf-8"))
    for enum, entries in data.items():
        for i, e in enumerate(entries):
            if e["id"] != i:
                raise ValueError(f"classes.json: {enum}[{i}] has id {e['id']}")
        if len({e["name"] for e in entries}) != len(entries):
            raise ValueError(f"classes.json: duplicate name in {enum}")
    return data


@functools.lru_cache(maxsize=None)
def ids(enum):
    """{name: id} of one enumeration."""
    return {e["name"]: e["id"] for e in table()[enum]}


def id(enum, name):
    """Id of a class name; raises KeyError naming both when it does not exist."""
    try:
        return ids(enum)[name]
    except KeyError:
        raise KeyError(f"no {enum} named {name!r}") from None


def name(enum, cid):
    """Name of a class id."""
    return table()[enum][int(cid)]["name"]


def names(enum):
    """All names, in id order."""
    return [e["name"] for e in table()[enum]]


def entry(enum, key):
    """The table row of a class given by name or id."""
    return table()[enum][id(enum, key) if isinstance(key, str) else int(key)]


def mask(enum, *flag_names):
    """Bit mask of the named flags of a flag enumeration."""
    m = 0
    for n in flag_names:
        m |= 1 << id(enum, n)
    return m


def flags(enum, value):
    """Names of the flags set in `value`, in bit order."""
    return [e["name"] for e in table()[enum] if int(value) >> e["id"] & 1]
