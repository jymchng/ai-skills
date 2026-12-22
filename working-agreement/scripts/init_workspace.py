#!/usr/bin/env python3
"""Create the private workspace files of a repository and keep them out of git.

The names are ignored first, and the files are created only once git really
ignores them. Existing files are never changed. Standard library only.

Exit status: 0 all good, 1 something is wrong or missing, 2 wrong usage.
"""
import argparse
import subprocess
import sys
from pathlib import Path

NAMES = ("REQUIREMENTS.md", "PROGRESS.md", "ANSWERS.md")
TEMPLATES = Path(__file__).resolve().parent.parent / "templates"
COMMENT = "# Private workspace files, never committed"


class Problem(Exception):
    pass


def git(repo, *args, ok=(0,)):
    p = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    if p.returncode not in ok:
        raise Problem("git %s: %s" % (args[0], p.stderr.strip() or "failed"))
    return p


def main_checkout(repo):
    """The main checkout, also when repo is one of its worktrees."""
    out = git(repo, "worktree", "list", "--porcelain").stdout.split("\n\n")[0].splitlines()
    if "bare" in out:
        raise Problem("the main checkout is a bare repository: there is no place for the files")
    return Path(out[0][len("worktree "):])


def tracked(root):
    return [n for n in NAMES if git(root, "ls-files", "--", ":(top,icase)" + n).stdout.strip()]


def ignored(root, name):
    return git(root, "check-ignore", "-q", "--no-index", "--", name, ok=(0, 1)).returncode == 0


def ignore(root, names, local):
    if local:
        path = Path(git(root, "rev-parse", "--git-path", "info/exclude").stdout.strip())
        path = path if path.is_absolute() else root / path
        path.parent.mkdir(parents=True, exist_ok=True)
    else:
        path = root / ".gitignore"
    old = path.read_text(encoding="utf-8") if path.exists() else ""
    if old and not old.endswith("\n"):
        old += "\n"
    lines = [] if COMMENT in old.splitlines() else ([""] if old else []) + [COMMENT]
    path.write_text(old + "\n".join(lines + ["/" + n for n in names]) + "\n", encoding="utf-8")
    return path


def run(repo, check=False, local=False, say=print):
    root = main_checkout(repo)
    bad = tracked(root)
    if bad:
        raise Problem("already tracked by git: %s. Ask the owner. `git rm --cached` stops tracking "
                      "a file, but its history stays." % ", ".join(bad))
    missing = [n for n in NAMES if not ignored(root, n)]
    if check:
        wrong = ["%s is not ignored by git" % n for n in missing]
        wrong += ["%s does not exist" % n for n in NAMES if not (root / n).is_file()]
        if wrong:
            raise Problem("; ".join(wrong))
        say("ok: %s are in %s and ignored by git" % (", ".join(NAMES), root))
        return
    if missing:
        say("ignored in %s: %s" % (ignore(root, missing, local), ", ".join(missing)))
        still = [n for n in missing if not ignored(root, n)]
        if still:
            raise Problem("git still does not ignore %s (a later `!` rule?). No file was created."
                          % ", ".join(still))
    for n in NAMES:
        path = root / n
        try:
            with open(path, "x", encoding="utf-8") as f:
                f.write((TEMPLATES / n).read_text(encoding="utf-8"))
            say("created %s" % path)
        except FileExistsError:
            say("kept %s" % path)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--repo", default=".", help="the repository, or one of its worktrees")
    ap.add_argument("--check", action="store_true", help="change nothing, only check")
    ap.add_argument("--local-exclude", action="store_true",
                    help="use .git/info/exclude, which is never committed, instead of .gitignore")
    a = ap.parse_args(argv)
    try:
        run(a.repo, a.check, a.local_exclude)
    except (Problem, OSError) as e:
        print("error: %s" % e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
