"""Checks of the skill's structure, and of its scripts on real repositories."""
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NAMES = ("REQUIREMENTS.md", "PROGRESS.md", "ANSWERS.md")
ENV = dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1",
           GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.invalid",
           GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.invalid")


def files():
    return [p for p in ROOT.rglob("*") if p.is_file() and "__pycache__" not in p.parts]


class Structure(unittest.TestCase):
    def test_frontmatter(self):
        text = (ROOT / "SKILL.md").read_text(encoding="utf-8")
        meta = re.match(r"---\n(.*?)\n---\n", text, re.S).group(1)
        self.assertEqual(re.search(r"^name: (.+)$", meta, re.M).group(1), ROOT.name)
        desc = re.search(r'^description: "(.+)"$', meta, re.M).group(1)
        self.assertIn("Use when", desc)
        self.assertLessEqual(len(desc), 1024)

    def test_no_file_is_empty_and_links_work(self):
        for p in files():
            self.assertGreater(p.stat().st_size, 0, p)
            if p.suffix == ".md":
                for target in re.findall(r"\]\(([^)#]+)[^)]*\)", p.read_text(encoding="utf-8")):
                    if not re.match(r"[a-z]+:", target):
                        self.assertTrue((p.parent / target).exists(), "%s: %s" % (p, target))

    def test_every_reference_and_script_is_named(self):
        text = (ROOT / "SKILL.md").read_text(encoding="utf-8")
        docs = text + "".join(p.read_text(encoding="utf-8") for p in (ROOT / "references").glob("*.md"))
        for p in (ROOT / "references").glob("*.md"):
            self.assertIn("references/" + p.name, text)
        for p in (ROOT / "scripts").glob("*.py"):
            self.assertIn("scripts/" + p.name, docs)

    def test_nothing_of_the_author_leaks(self):
        bad = re.compile(r"/(?:home|root|Users)/\w|sk-[\w-]{16}|gh[pousr]_\w{20}|AKIA[0-9A-Z]{16}|"
                         r"PRIVATE KEY-----|[\w.]+@(?!example\.)[\w-]+\.(?:com|org|net|io)")
        for p in files():
            if p != Path(__file__).resolve():
                self.assertIsNone(bad.search(p.read_text(encoding="utf-8")), p)


class Repo(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name).resolve()
        self.repo = self.tmp / "repo"
        self.git(self.tmp, "init", "-q", "--bare", "-b", "main", "remote.git")
        self.git(self.tmp, "init", "-q", "-b", "main", "repo")
        (self.repo / "a.txt").write_text("a\n")
        self.commit(self.repo, "first")
        self.git(self.repo, "remote", "add", "origin", str(self.tmp / "remote.git"))
        self.git(self.repo, "push", "-q", "-u", "origin", "main")

    def git(self, where, *args):
        p = subprocess.run(["git", "-C", str(where), *args], env=ENV, capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        return p.stdout

    def commit(self, where, message):
        self.git(where, "add", "-A")
        self.git(where, "commit", "-q", "-m", message)

    def script(self, name, *args):
        p = subprocess.run([sys.executable, str(ROOT / "scripts" / name), *map(str, args)],
                           env=ENV, capture_output=True, text=True, cwd=str(self.tmp))
        return p.returncode, p.stdout + p.stderr


class InitWorkspace(Repo):
    def init(self, *args, repo=None):
        return self.script("init_workspace.py", "--repo", repo or self.repo, *args)

    def test_creates_ignored_files_once(self):
        (self.repo / ".gitignore").write_text("*.log")  # no newline at the end
        self.assertEqual(self.init("--check")[0], 1)
        self.assertEqual(self.init()[0], 0)
        self.assertEqual(self.init("--check")[0], 0)
        self.git(self.repo, "add", "-A")
        self.assertEqual(self.git(self.repo, "diff", "--cached", "--name-only").split(), [".gitignore"])
        ignore = (self.repo / ".gitignore").read_text()
        self.assertTrue(ignore.startswith("*.log\n"))
        (self.repo / "ANSWERS.md").write_text("mine\n")
        self.assertEqual(self.init()[0], 0)
        self.assertEqual((self.repo / "ANSWERS.md").read_text(), "mine\n")
        self.assertEqual((self.repo / ".gitignore").read_text(), ignore)

    def test_check_changes_nothing(self):
        self.init("--check")
        self.assertEqual(self.git(self.repo, "status", "--porcelain", "--ignored"), "")

    def test_local_exclude_leaves_no_trace(self):
        self.assertEqual(self.init("--local-exclude")[0], 0)
        self.assertEqual(self.git(self.repo, "status", "--porcelain"), "")
        self.assertTrue((self.repo / "PROGRESS.md").exists())

    def test_from_a_worktree_the_files_go_to_the_main_checkout(self):
        self.git(self.repo, "worktree", "add", "-q", "-b", "w", str(self.tmp / "w"))
        self.assertEqual(self.init("--local-exclude", repo=self.tmp / "w")[0], 0)
        self.assertTrue((self.repo / "ANSWERS.md").exists())
        self.assertFalse((self.tmp / "w" / "ANSWERS.md").exists())

    def test_a_tracked_file_stops_it(self):
        (self.repo / "Answers.md").write_text("public\n")
        self.commit(self.repo, "tracked")
        code, out = self.init()
        self.assertEqual(code, 1)
        self.assertIn("already tracked", out)
        self.assertFalse((self.repo / "PROGRESS.md").exists())

    def test_no_file_when_git_would_not_ignore_it(self):
        self.git(self.repo, "config", "core.excludesFile", os.devnull)
        (self.repo / ".gitignore").write_text("!/ANSWERS.md\n")
        # .gitignore wins over info/exclude, so the name stays visible.
        code, out = self.init("--local-exclude")
        self.assertEqual(code, 1, out)
        self.assertFalse(any((self.repo / n).exists() for n in NAMES))


class CheckWorktree(Repo):
    def setUp(self):
        super().setUp()
        self.w = self.tmp / "w"
        self.git(self.repo, "worktree", "add", "-q", "-b", "topic", str(self.w))
        (self.w / "b.txt").write_text("b\n")
        self.commit(self.w, "work")

    def check(self, *args, path=None):
        return self.script("check_worktree.py", path or self.w, "--into", "origin/main", *args)

    def merge(self):
        self.git(self.w, "push", "-q", "-u", "origin", "topic")
        self.git(self.repo, "merge", "-q", "--no-ff", "-m", "merge", "topic")

    def test_each_reason_to_keep_it(self):
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn("never pushed", out)
        self.assertIn("1 commit(s) are not in origin/main", out)
        self.merge()  # merged here, but not in the remote branch
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn("not in origin/main", out)
        self.git(self.repo, "push", "-q", "origin", "main")
        self.assertEqual(self.check()[0], 0)
        (self.w / "new.txt").write_text("x\n")
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn("1 uncommitted", out)

    def test_unpushed_commit_and_ignored_files(self):
        self.merge()
        self.git(self.repo, "push", "-q", "origin", "main")
        (self.repo / ".git" / "info" / "exclude").write_text(".env\n")
        (self.w / ".env").write_text("x\n")
        code, out = self.check()
        self.assertEqual(code, 0, out)
        self.assertIn(".env", out)
        (self.w / "c.txt").write_text("c\n")
        self.commit(self.w, "more")
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn("1 commit(s) of topic are not in origin/topic", out)

    def test_main_checkout_and_failed_fetch(self):
        self.assertIn("main checkout", self.check(path=self.repo)[1])
        self.merge()
        self.git(self.repo, "push", "-q", "origin", "main")
        self.git(self.repo, "remote", "set-url", "origin", str(self.tmp / "gone.git"))
        code, out = self.check()
        self.assertEqual(code, 1)
        self.assertIn("cannot fetch", out)
        self.assertEqual(self.check("--no-fetch")[0], 0)

    @unittest.skipUnless(Path("/proc/self/cwd").exists(), "needs /proc")
    def test_in_use(self):
        self.merge()
        self.git(self.repo, "push", "-q", "origin", "main")
        p = subprocess.Popen([sys.executable, "-c", "input()"], cwd=str(self.w), stdin=subprocess.PIPE)
        try:
            code, out = self.check()
        finally:
            p.communicate(b"\n")
        self.assertEqual(code, 1)
        self.assertIn("in use by process(es) %d" % p.pid, out)


if __name__ == "__main__":
    unittest.main()
