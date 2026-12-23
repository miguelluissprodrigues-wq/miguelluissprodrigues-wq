"""Collects the record tables of all stages, and the reference bookkeeping."""
import numpy as np

from common import classes, records


class AssembleError(Exception):
    """The input records cannot be assembled; the message names section and record."""


def first(items, n=6):
    items = [str(i) for i in items]
    return ", ".join(items[:n]) + (f", … ({len(items)} in all)" if len(items) > n else "")


class Inputs:
    """t[section]: concatenated table, every schema column present. present: sections some
    stage wrote. origin[section]: stage name per record."""

    def __init__(self, stage_dirs, log):
        self.log, self.t, self.origin, self.present = log, {}, {}, set()
        for sec in records.SECTIONS:
            tabs, org = [], []
            for name in sorted(stage_dirs):
                if records.has(stage_dirs[name], sec):
                    tab = records.read(stage_dirs[name], sec)
                    tabs.append(tab)
                    org += [name] * records.count(tab)
                    self.present.add(sec)
            self.t[sec] = records.concat(sec, tabs)
            self.origin[sec] = org
            key = records.SECTIONS[sec].key
            if key:
                seen = {}
                for k, o in zip(self.t[sec][key], org):
                    if k in seen:
                        raise AssembleError(f"section {sec}: {key} {k!r} comes from {seen[k]} and {o}; "
                                            "keys are unique over all stages")
                    seen[k] = o
        owner = {}
        for m, o in zip(self.t["bld"]["mass"], self.origin["bld"]):
            if owner.setdefault(m, o) != o:
                raise AssembleError(f"section bld: mass {m!r} is used by stages {owner[m]} and {o}")

    def __getitem__(self, sec):
        return self.t[sec]

    def count(self, sec):
        return records.count(self.t[sec])

    def rows(self, sec):
        """Iterate a table as dicts."""
        t = self.t[sec]
        names = list(t)
        for vals in zip(*(t[n] for n in names)):
            yield dict(zip(names, vals))

    def ids(self, sec, col, enum):
        """Class ids of an enum column."""
        table = classes.ids(enum)
        return np.array([table[v] for v in self.t[sec][col]], dtype=np.int64)

    def masks(self, sec, col, enum):
        ids = classes.ids(enum)
        return np.array([sum(1 << ids[f] for f in v.split()) for v in self.t[sec][col]], dtype=np.int64)

    def resolve(self, sec, col, target, index):
        """Indices of a reference column (−1 = none given).

        A key that `target` does not hold is an error. When NO stage has written `target`
        at all (a partial run), every reference to it is dropped and that is logged."""
        out, bad = [], []
        for k in self.t[sec][col]:
            i = -1 if k is None else index.get(k, -2)
            if i == -2:
                bad.append(k)
            out.append(i)
        if bad and target not in self.present:
            self.log(f"PARTIAL RUN: no stage wrote {target}; {len(bad)} references {sec}.{col} dropped")
            out = [-1 if i == -2 else i for i in out]
        elif bad:
            raise AssembleError(f"section {sec}: {col} names records that {target} does not have: {first(bad)}")
        return np.array(out, dtype=np.int64)
