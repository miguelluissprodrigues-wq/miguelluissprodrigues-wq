#!/usr/bin/env python
"""Run pipeline stages:  .venv/bin/python tools/pipeline/run.py <stage...|all> [options]

  --out DIR         data root the assemble stage writes (default data/)
  --force           run the named stages even when their output is current
  --jobs N          with 'all': stages at the same time (default 2; 1 = one after the other)
  --deps            also refresh stale dependencies (missing ones always run)
  --stage-dir DIR   stage outputs elsewhere than .cache/stage (tests, clean runs)
  --overrides DIR   authored inputs from elsewhere than tools/pipeline/overrides
  --list            print stages, dependencies and state, run nothing
  --hashes          print the output hash of the named stages, run nothing
"""
import argparse
import pathlib
import sys
import traceback

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from common import stage as stage_mod  # noqa: E402


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("stages", nargs="*", metavar="stage")
    p.add_argument("--out")
    p.add_argument("--force", action="store_true")
    p.add_argument("--jobs", type=int, default=2)
    p.add_argument("--deps", action="store_true")
    p.add_argument("--stage-dir")
    p.add_argument("--overrides")
    p.add_argument("--list", action="store_true")
    p.add_argument("--hashes", action="store_true")
    a = p.parse_args(argv)
    try:
        runner = stage_mod.Runner(a.stage_dir, a.out, overrides=a.overrides)
        reg = runner.registry
        names = a.stages or (["all"] if a.list or a.hashes else [])
        if not names:
            p.error("name at least one stage, or 'all'")
        if a.list or a.hashes:
            for n in reg.order(reg.files if "all" in names else names, with_deps=False):
                s = runner.stamp(n)
                if a.hashes:
                    print(s["output"] if s else "-" * 64, n)
                else:
                    state = "no output" if not s else f"{s['seconds']:7.1f} s  " + (
                        "current" if not (w := runner.why_stale(n)) else w if reg[n].always else f"stale: {w}")
                    print(f"{n:20} deps [{', '.join(reg[n].deps)}] optional [{', '.join(reg[n].optional)}]  {state}")
            return 0
        if names == ["all"] and a.jobs > 1:
            runner.run_all(force=a.force, jobs=a.jobs)
        else:
            runner.run(names, force=a.force, refresh_deps=a.deps)
    except stage_mod.StageError as e:
        print(f"PIPELINE ERROR: {e}", file=sys.stderr)
        return 1
    except Exception:
        traceback.print_exc()
        return 1
    if len(runner.results) > 1:
        print("\n".join(f"{n:20} {what:8} {s:7.1f} s  {h[:16]}" for n, what, s, h in runner.results))
    return 0


if __name__ == "__main__":
    sys.exit(main())
