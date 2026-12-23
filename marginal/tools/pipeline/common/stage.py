"""Stage protocol: discovery, the `ctx` object, freshness stamps, locking, execution.

A stage is one file `stages/<name>.py` with NAME, DEPS, optional OPTIONAL / OVERRIDES /
ALWAYS, and `run(ctx)`. See tools/pipeline/README.md. Used by run.py; stages only see
the `Context` they are handed.
"""
import ast
import contextlib
import fcntl
import hashlib
import importlib
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time

from . import paths


class StageError(Exception):
    """A stage failed one of its own checks, or was used against the protocol."""


def check(condition, message):
    """Raise StageError(message) unless condition holds. For invariants at the end of run()."""
    if not condition:
        raise StageError(message)


# ---------------------------------------------------------------- discovery and order

class Stage:
    """One discovered stage file; the module is imported only when it is needed."""

    def __init__(self, path):
        self.name, self.path = path.stem, path
        declared = _declarations(path)
        self.deps = list(declared.get("DEPS", []))
        self.optional = list(declared.get("OPTIONAL", []))
        self.overrides = declared.get("OVERRIDES")
        self.always = bool(declared.get("ALWAYS", False))
        if declared.get("NAME") != self.name:
            raise StageError(f"{path}: NAME is {declared.get('NAME')!r}, must equal the file name")

    def run(self, ctx):
        importlib.import_module(f"stages.{self.name}").run(ctx)


def _declarations(path):
    """The literal module-level constants of a stage file, without importing it."""
    out = {}
    try:
        body = ast.parse(path.read_text(encoding="utf-8"), str(path)).body
    except SyntaxError as e:
        raise StageError(f"{path}:{e.lineno}: {e.msg}") from None
    for node in body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            key = node.targets[0].id
            if key in ("NAME", "DEPS", "OPTIONAL", "OVERRIDES", "ALWAYS"):
                try:
                    out[key] = ast.literal_eval(node.value)
                except ValueError:
                    raise StageError(f"{path}: {key} must be a literal") from None
    return out


def stage_files():
    """{name: path} of every stage file; files starting with '_' are helpers, not stages."""
    return {p.stem: p for p in sorted(paths.STAGES.glob("*.py")) if not p.stem.startswith("_")}


class Registry:
    """The stages reachable from the requested ones. Broken files elsewhere do no harm."""

    def __init__(self):
        self.files, self._stages = stage_files(), {}

    def __getitem__(self, name):
        if name not in self._stages:
            if name not in self.files:
                raise StageError(f"no stage {name!r}; known: {', '.join(self.files)}")
            self._stages[name] = Stage(self.files[name])
        return self._stages[name]

    def order(self, names, with_deps=True):
        """Names (plus DEPS, transitively) in dependency order; ties alphabetical.

        An OPTIONAL stage orders before its reader when both are in the set.
        """
        wanted, todo = set(), list(names)
        while todo:
            n = todo.pop()
            if n in wanted:
                continue
            wanted.add(n)
            self[n]
            if with_deps:
                todo += self[n].deps
        done, out = set(), []
        while len(out) < len(wanted):
            ready = [n for n in sorted(wanted - done)
                     if not ((set(self[n].deps) | set(self[n].optional)) & wanted - done - {n})]
            if not ready:
                raise StageError(f"dependency cycle among {', '.join(sorted(wanted - done))}")
            out.append(ready[0])
            done.add(ready[0])
        return out


# ---------------------------------------------------------------- context

class Context:
    """What a stage sees. Attributes: out, overrides, data_out, dem; methods below."""

    def __init__(self, stage, stage_root, data_out, present, overrides, verbose=True):
        self._stage, self._root, self._data_out = stage, stage_root, data_out
        self._present, self._verbose = present, verbose
        self.name = stage.name
        self.out = stage_root / stage.name
        self.overrides = overrides
        self.dem = paths.DEM
        self.raw_used, self.data_used, self.timings = set(), False, {}

    def dep(self, name):
        """Output directory of a stage listed in DEPS or OPTIONAL."""
        if name not in self._stage.deps and name not in self._stage.optional:
            raise StageError(f"{self.name} reads {name!r} without listing it in DEPS or OPTIONAL")
        if not self.has(name):
            raise StageError(f"{self.name}: stage {name!r} has no output; run it first")
        return self._root / name

    def has(self, name):
        """Whether a listed stage has (complete) output."""
        if name not in self._stage.deps and name not in self._stage.optional:
            raise StageError(f"{self.name} asks for {name!r} without listing it in DEPS or OPTIONAL")
        return name in self._present

    def raw(self, key):
        """Path of `.cache/raw/raw_<key>.parquet`, e.g. raw("transportation_segment")."""
        p = paths.RAW / f"raw_{key}.parquet"
        if not p.exists():
            raise StageError(f"missing raw input {p}; run the fetch stage")
        self.raw_used.add(key)
        return p

    @property
    def data_out(self):
        """The data root of this run; only the `assemble` stage may touch it."""
        if self.name != "assemble":
            raise StageError(f"{self.name} may not write the data root; only assemble does")
        self.data_used = True
        return self._data_out

    def log(self, msg):
        """Print one line prefixed with the stage name."""
        if self._verbose:
            print(f"[{self.name}] {msg}", flush=True)

    @contextlib.contextmanager
    def timer(self, label):
        """Log how long the enclosed block took."""
        t = time.perf_counter()
        yield
        self.timings[label] = time.perf_counter() - t
        self.log(f"{label}: {self.timings[label]:.2f} s")


# ---------------------------------------------------------------- fingerprints

def sha_file(path, _memo={}):
    """SHA-256 of a file; remembered per process by path, size and mtime."""
    st = path.stat()
    key = (str(path), st.st_size, st.st_mtime_ns)
    if key not in _memo:
        h = hashlib.sha256()
        with open(path, "rb") as f:
            while block := f.read(1 << 20):
                h.update(block)
        _memo[key] = h.hexdigest()
    return _memo[key]


def _module_files(module, root):
    """Files of the dotted module `module` under tools/pipeline (packages included)."""
    parts = module.split(".")
    if parts[:2] == ["tools", "pipeline"]:
        parts = parts[2:]
    out, p = [], root
    for i, part in enumerate(parts):
        p = p / part
        if (p / "__init__.py").exists():
            out.append(p / "__init__.py")
        elif i == len(parts) - 1 and p.with_suffix(".py").exists():
            out.append(p.with_suffix(".py"))
        elif not p.is_dir():
            break
    return out


def code_files(path):
    """The stage file and every pipeline module it imports, directly or not."""
    seen, todo = set(), [path]
    while todo:
        f = todo.pop()
        if f in seen:
            continue
        seen.add(f)
        package = list(f.parent.relative_to(paths.PIPELINE).parts)
        for node in ast.walk(ast.parse(f.read_text(encoding="utf-8"), str(f))):
            mods = []
            if isinstance(node, ast.Import):
                mods = [a.name for a in node.names]
            elif isinstance(node, ast.ImportFrom):
                base = package[:len(package) - node.level + 1] if node.level else []
                base = ".".join(base + ([node.module] if node.module else []))
                mods = [base] + [f"{base}.{a.name}".lstrip(".") for a in node.names]
            for m in filter(None, mods):
                todo += _module_files(m, paths.PIPELINE)
    return sorted(seen)


def output_files(directory):
    return sorted(p for p in directory.rglob("*") if p.is_file())


def output_hash(directory):
    """One hash over names and contents of all files of a stage's output."""
    h = hashlib.sha256()
    for p in output_files(directory):
        h.update(f"{p.relative_to(directory).as_posix()}\n{sha_file(p)}\n".encode())
    return h.hexdigest()


def _listing(directory):
    """Size and mtime of every output file: notices any later edit without hashing."""
    return {p.relative_to(directory).as_posix(): [p.stat().st_size, p.stat().st_mtime_ns]
            for p in output_files(directory)}


def _versions():
    import numpy
    import pyarrow
    import scipy
    import shapely
    return [sys.version.split()[0], numpy.__version__, scipy.__version__, shapely.__version__,
            shapely.geos_version_string, pyarrow.__version__]


# ---------------------------------------------------------------- execution

class Runner:
    """Runs stages against one stage directory, with stamps and inter-process locks."""

    def __init__(self, stage_root=None, data_out=None, verbose=True, overrides=None):
        self.root = pathlib.Path(stage_root or paths.STAGE_OUT).resolve()
        self.data_out = pathlib.Path(data_out or paths.DATA).resolve()
        self.overrides = pathlib.Path(overrides or paths.OVERRIDES).resolve()
        self.stamps, self.locks = self.root / ".stamps", self.root / ".locks"
        self.verbose = verbose
        self.registry = Registry()
        self.results = []                       # (name, "ran" | "current", seconds, output hash)

    def stamp(self, name):
        """The stamp of a stage whose output is complete and unmodified, else None."""
        try:
            s = json.loads((self.stamps / f"{name}.json").read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return None
        return s if (self.root / name).is_dir() and s["files"] == _listing(self.root / name) else None

    def input_stamp(self, name):
        """The stamp of an input stage; None as well when its file is gone, so that the
        leftovers of a renamed or deleted stage are never read."""
        return self.stamp(name) if name in self.registry.files else None

    def warn_stale_optional(self, name, skip):
        """Say which OPTIONAL inputs are used although out of date; they never run by themselves."""
        for d in self.registry[name].optional:
            if d in skip or not self.input_stamp(d):
                continue
            skip.add(d)
            try:
                why = self.why_stale(d)
            except (StageError, SyntaxError) as e:      # somebody is editing that stage
                why = f"cannot read its code: {e}"
            if why and why != "always runs":
                print(f"[{name}] WARNING: optional input {d!r} used although stale ({why})", flush=True)

    def fingerprint(self, stage, raw_used):
        """Everything the output depends on, as a JSON-able dict."""
        names = stage.overrides if stage.overrides is not None else \
            [p.relative_to(self.overrides).as_posix() for p in output_files(self.overrides) if p.suffix == ".json"]
        inputs = {}
        for d in [*stage.deps, *stage.optional]:
            s = self.input_stamp(d)
            inputs[d] = s["output"] if s else None
        return {
            "code": {f.relative_to(paths.PIPELINE).as_posix(): sha_file(f) for f in code_files(stage.path)},
            "overrides": {n: sha_file(self.overrides / n) if (self.overrides / n).exists() else None
                          for n in sorted({"classes.json", *names})},
            "raw": {k: sha_file(paths.RAW / f"raw_{k}.parquet") if (paths.RAW / f"raw_{k}.parquet").exists() else None
                    for k in sorted(raw_used)},
            "inputs": inputs,
            "versions": _versions(),
        }

    def why_stale(self, name):
        """None when the stage's output is current, else a short reason."""
        stage, s = self.registry[name], self.stamp(name)
        if stage.always:
            return "always runs"
        if not s:
            return "no complete output"
        if s.get("data_used"):
            return "writes the data root"
        now = self.fingerprint(stage, s["raw_used"])
        changed = [f"{part}: {k}" for part in ("code", "overrides", "raw", "inputs")
                   for k in sorted({*now[part], *s["fingerprint"][part]})
                   if now[part].get(k) != s["fingerprint"][part].get(k)]
        if now["versions"] != s["fingerprint"]["versions"]:
            changed.append("library versions")
        return ", ".join(changed[:4]) + (" …" if len(changed) > 4 else "") if changed else None

    @contextlib.contextmanager
    def _locked(self, stage):
        """Exclusive lock on the stage, shared locks on what it reads, in one global order."""
        self.locks.mkdir(parents=True, exist_ok=True)
        names = sorted({stage.name, *stage.deps, *stage.optional})
        handles = []
        try:
            for n in names:
                f = open(self.locks / n, "a")
                handles.append(f)
                kind = fcntl.LOCK_EX if n == stage.name else fcntl.LOCK_SH
                try:
                    fcntl.flock(f, kind | fcntl.LOCK_NB)
                except BlockingIOError:
                    print(f"[{stage.name}] waiting for another run that uses {n!r}", flush=True)
                    fcntl.flock(f, kind)
            yield
        finally:
            for f in handles:
                f.close()

    def run_one(self, name, force=False):
        """Run one stage unless current. Returns True when it ran."""
        stage = self.registry[name]
        with self._locked(stage):
            t0 = time.perf_counter()
            reason = "forced" if force else self.why_stale(name)
            if reason is None:
                s = self.stamp(name)
                print(f"[{name}] current ({s['output'][:12]})", flush=True)
                self.results.append((name, "current", 0.0, s["output"]))
                return False
            print(f"[{name}] running ({reason})", flush=True)
            out = self.root / name
            self.stamps.mkdir(parents=True, exist_ok=True)
            (self.stamps / f"{name}.json").unlink(missing_ok=True)
            shutil.rmtree(out, ignore_errors=True)
            out.mkdir(parents=True)
            present = {d for d in [*stage.deps, *stage.optional] if self.input_stamp(d)}
            ctx = Context(stage, self.root, self.data_out, present, self.overrides, self.verbose)
            before = self.fingerprint(stage, [])
            stage.run(ctx)
            after = self.fingerprint(stage, ctx.raw_used)
            if any(before[k] != after[k] for k in ("code", "overrides")):
                # edited while running: the output may mix both versions, so leave no stamp
                print(f"[{name}] code or overrides changed during the run; the next run repeats it", flush=True)
                after["code"] = {}
            seconds = time.perf_counter() - t0
            digest = output_hash(out)
            stamp = {"output": digest, "files": _listing(out), "raw_used": sorted(ctx.raw_used),
                     "data_used": ctx.data_used, "seconds": round(seconds, 2),
                     "fingerprint": after}
            tmp = self.stamps / f"{name}.{os.getpid()}.tmp"
            tmp.write_text(json.dumps(stamp, indent=1))
            os.replace(tmp, self.stamps / f"{name}.json")
            print(f"[{name}] done in {seconds:.1f} s ({digest[:12]})", flush=True)
            self.results.append((name, "ran", seconds, digest))
            return True

    def run_all(self, force=False, jobs=2):
        """Every stage, up to `jobs` at a time, each in a process of its own. A stage starts when the
        stages it reads have finished; the one with the most work behind it goes first."""
        names = self.registry.order(self.registry.files)
        reads = {n: {*self.registry[n].deps, *self.registry[n].optional} & set(names) for n in names}
        old, behind = {}, {}
        for n in names:
            try:
                old[n] = json.loads((self.stamps / f"{n}.json").read_text())["seconds"]
            except (FileNotFoundError, json.JSONDecodeError, KeyError):
                old[n] = 10.0
        for n in reversed(names):
            behind[n] = old[n] + max((behind[m] for m in names if n in reads[m]), default=0.0)
        run = [sys.executable, str(paths.PIPELINE / "run.py")]
        options = ["--stage-dir", str(self.root), "--out", str(self.data_out), "--overrides", str(self.overrides), *(["--force"] if force else [])]
        done, busy, failed = set(), {}, []
        while len(done) < len(names) and (busy or not failed):
            ready = [n for n in names if n not in done and n not in busy and reads[n] <= done]
            for n in sorted(ready, key=lambda n: (-behind[n], n))[:0 if failed else jobs - len(busy)]:
                began = time.time()
                busy[n] = (subprocess.Popen([*run, n, *options]), began)
            if not busy:
                break
            os.waitid(os.P_ALL, 0, os.WEXITED | os.WNOWAIT)  # until one of them ends; poll() then says which one
            for n, (p, began) in sorted(busy.items()):
                if p.poll() is None:
                    continue
                del busy[n]
                s = self.stamp(n)
                if p.returncode or not s:
                    failed.append(n)
                    continue
                done.add(n)
                ran = (self.stamps / f"{n}.json").stat().st_mtime >= began - 1
                self.results.append((n, "ran" if ran else "current", s["seconds"] if ran else 0.0, s["output"]))
        self.results.sort(key=lambda r: names.index(r[0]))
        if failed:
            raise StageError(f"failed: {', '.join(failed)}")

    def run(self, names, force=False, refresh_deps=False):
        """Run the named stages in dependency order.

        Dependencies that were not named run when they have no complete output; stale
        ones are used as they are, with a warning, unless refresh_deps is set.
        """
        named = set(self.registry.files) if "all" in names else set(names)
        seen = set(named)
        for n in self.registry.order(named):
            if n in named:
                self.warn_stale_optional(n, seen)
                self.run_one(n, force)
            elif refresh_deps or not self.stamp(n):
                self.run_one(n)
            elif (why := self.why_stale(n)) and why != "always runs":
                seen.add(n)
                print(f"[{n}] WARNING: used although stale ({why}); add --deps to refresh", flush=True)
