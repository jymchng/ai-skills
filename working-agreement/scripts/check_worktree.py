#!/usr/bin/env python3
"""Say whether a git worktree can be deleted without losing work.

Deletes nothing. It fetches first, so that "merged" means merged into the
remote branch as it is now. Standard library only.

Exit status: 0 nothing found against it, 1 keep it, 2 wrong usage.
"""
import argparse
import os
import subprocess
import sys
from pathlib import Path


def git(path, *args):
    p = subprocess.run(["git", "-C", str(path), *args], capture_output=True, text=True)
    return p.returncode, p.stdout.strip(), p.stderr.strip()


def users(path):
    """Processes whose working directory is in path (Linux), else None."""
    proc = Path("/proc")
    if not (proc / "self" / "cwd").exists():
        return None
    found = []
    for d in proc.iterdir():
        if not d.name.isdigit() or int(d.name) == os.getpid():
            continue
        try:
            cwd = Path(os.readlink(d / "cwd"))
        except OSError:
            continue
        if cwd == path or path in cwd.parents:
            found.append(int(d.name))
    return sorted(found)


def inspect(path, into, fetch=True):
    """(reasons to keep it, notes)"""
    code, top, err = git(path, "rev-parse", "--show-toplevel")
    if code:
        return ["not a git worktree: " + err], []
    top = Path(top).resolve()
    keep, notes = [], []
    _, first, _ = git(top, "worktree", "list", "--porcelain")
    if Path(first.splitlines()[0][len("worktree "):]).resolve() == top:
        return ["this is the main checkout, not a linked worktree"], []

    if fetch:
        remote = into.split("/", 1)[0]
        code, _, err = git(top, "fetch", "--quiet", remote)
        if code:
            keep.append("cannot fetch %s, so what is merged is not known: %s" % (remote, err))
    code, status, err = git(top, "status", "--porcelain", "--untracked-files=all")
    if code:
        keep.append("cannot read its status: " + err)
    elif status:
        keep.append("%d uncommitted or untracked file(s)" % len(status.splitlines()))
    _, ign, _ = git(top, "status", "--porcelain", "--ignored")
    ign = [l[3:] for l in ign.splitlines() if l.startswith("!! ")]
    if ign:
        notes.append("ignored files would go too: " + ", ".join(ign[:8]) + (" …" if len(ign) > 8 else ""))

    code, branch, _ = git(top, "symbolic-ref", "--short", "-q", "HEAD")
    if code:
        notes.append("no branch is checked out (detached HEAD)")
    else:
        code, up, _ = git(top, "rev-parse", "--abbrev-ref", "@{upstream}")
        if code:
            keep.append("branch %s was never pushed (no upstream)" % branch)
        else:
            code, n, err = git(top, "rev-list", "--count", "@{upstream}..HEAD")
            if code or n != "0":
                keep.append("%s commit(s) of %s are not in %s" % (n or "unknown", branch, up))
    code, _, err = git(top, "rev-parse", "--verify", "--quiet", into + "^{commit}")
    if code:
        keep.append("there is no %s" % into)
    elif git(top, "merge-base", "--is-ancestor", "HEAD", into)[0]:
        _, n, _ = git(top, "rev-list", "--count", into + "..HEAD")
        keep.append("%s commit(s) are not in %s (a squash merge looks like this too)" % (n, into))

    pids = users(top)
    if pids is None:
        notes.append("processes that use it cannot be seen on this system")
    elif pids:
        keep.append("in use by process(es) " + ", ".join(map(str, pids)))
    return keep, notes


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("worktree")
    ap.add_argument("--into", required=True, help="the remote branch it must be merged into, such as origin/main")
    ap.add_argument("--no-fetch", action="store_true", help="trust the remote branches as last fetched")
    a = ap.parse_args(argv)
    if "/" not in a.into:
        ap.error("--into needs a remote branch, such as origin/%s" % a.into)
    keep, notes = inspect(a.worktree, a.into, not a.no_fetch)
    for r in keep:
        print("KEEP: " + r)
    for n in notes:
        print("note: " + n)
    if not keep:
        print("ok: clean, pushed and merged into %s. Check yourself that no agent works in it and that "
              "its findings are recorded." % a.into)
    return 1 if keep else 0


if __name__ == "__main__":
    sys.exit(main())
