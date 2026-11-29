#!/usr/bin/env python3
"""Copy the website template into a project and resolve its tokens.

The template is a working Next.js documentation site (versioned docs, copy as
markdown, MCP endpoint, mobile gate, three deploy targets). Hand-copying it is
how a site ends up still saying another project's name, so this script renders
every file from one source in one pass.

Usage
-----
    python3 scripts/scaffold_website.py ../my-project --project-name my-project \\
        --description "Typed helpers for X" \\
        --repo-url https://github.com/me/my-project \\
        --site-url https://my-project.example.com \\
        --install-command "uv add my-project" --language python \\
        --runtime-support "Python 3.11+" --version 1.0.0

    python3 scripts/scaffold_website.py ../my-project --project-name my-project --dry-run

Safety rules (each one has bitten somebody):
  * ``website/`` must not exist in the target: this never merges into an existing site.
  * Existing files elsewhere (for example your own ``docs/``, ``netlify.toml``) are
    NEVER overwritten; they are reported as skipped so you can merge by hand.
  * Writing into the skill directory itself is refused.
  * After rendering, no ``{{token}}`` may remain, or the run fails.

The script does not install dependencies or deploy. Next: ``cd website && bun install``.
"""

from __future__ import annotations

import argparse
import datetime as dt
import os
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
SKILL = HERE.parent
TEMPLATE = SKILL / "template"
CHAT_OVERLAY = SKILL / "template-chat"
CHAT_ENV = "OPENROUTER_FREE_API_KEY"
LAYOUT = pathlib.PurePosixPath("website/src/app/layout.tsx")

TOKEN_RE = re.compile(r"\{\{(\w+)\}\}")
TEXT_SUFFIXES = {
    ".ts", ".tsx", ".js", ".mjs", ".json", ".jsonc", ".md", ".css", ".toml", ".yml",
    ".yaml", ".txt", ".py", ".html", ".svg",
}
TEXT_NAMES = {"Dockerfile", "Caddyfile", "Staticfile", ".gitignore", ".dockerignore",
              ".prettierrc", ".prettierignore", ".env.example", ".env.example.chat"}
SKIP_PARTS = {"node_modules", ".next", "out", "__pycache__", ".netlify", "repo-docs"}


def is_text(path: pathlib.Path) -> bool:
    return path.suffix in TEXT_SUFFIXES or path.name in TEXT_NAMES


def render(text: str, values: dict[str, str]) -> str:
    """Resolve every ``{{token}}``; an unknown token is a template bug, not a blank."""

    def sub(match: re.Match[str]) -> str:
        key = match.group(1)
        if key not in values:
            raise KeyError(key)
        return values[key]

    return TOKEN_RE.sub(sub, text)


def template_files(root: pathlib.Path = TEMPLATE) -> list[pathlib.Path]:
    return sorted(
        p
        for p in root.rglob("*")
        if p.is_file() and not (set(p.relative_to(root).parts) & SKIP_PARTS)
    )


def chat_wanted(mode: str) -> bool:
    """`yes`/`no` are explicit; `auto` enables the chat only if the key is in the environment."""
    if mode == "auto":
        return bool(os.environ.get(CHAT_ENV, "").strip())
    return mode == "yes"


def mount_chat(layout: str) -> str:
    """Insert the chat widget into the root layout (import + element), exactly once."""
    anchor_import = 'import { SiteHeader } from "@/components/site/site-header";'
    if anchor_import not in layout or "</Providers>" not in layout:
        raise SystemExit("template bug: layout.tsx lost the anchors the chat overlay patches")
    layout = layout.replace(
        anchor_import,
        anchor_import + '\nimport { ChatWidget } from "@/components/site/chat-widget";',
        1,
    )
    return layout.replace("</Providers>", "  <ChatWidget />\n        </Providers>", 1)


def build_values(args: argparse.Namespace) -> dict[str, str]:
    name = args.project_name.strip()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", name):
        raise SystemExit(f"invalid --project-name {name!r}: use letters, digits, '.', '_' or '-'")
    mcp = re.sub(r"[^a-z0-9-]+", "-", name.lower()).strip("-")
    return {
        "project_name": name,
        "mcp_name": mcp,
        "package_name": re.sub(r"[-.]+", "_", name).lower(),
        "description": args.description or f"Documentation for {name}.",
        "tagline": args.tagline or args.description or f"Documentation for {name}",
        "repo_url": args.repo_url.rstrip("/"),
        "site_url": args.site_url.rstrip("/"),
        "version": args.version,
        "release_date": args.release_date,
        "install_command": args.install_command or f"# install {name}",
        "initial": name[0].upper(),
        "operator": args.operator or f"the {name} maintainers",
        "contact_email": args.contact_email.strip(),
        "effective_date": args.effective_date or args.release_date,
        "chat_privacy": "",
        "chat_env_row": "",
        "chat_target_row": "",
        "chat_legal_note": "",
        "site_url_display": args.site_url.rstrip("/") or "(not set yet: set it before launch)",
        "changelog_links": (
            f"[Unreleased]: {args.repo_url.rstrip('/')}/compare/v{args.version}...HEAD\n"
            f"[{args.version}]: {args.repo_url.rstrip('/')}/releases/tag/v{args.version}"
            if args.repo_url
            else ""
        ),
        "language": args.language,
        "runtime_support": args.runtime_support,
    }


CODE_SUFFIXES = {".ts", ".tsx", ".js", ".mjs", ".json", ".jsonc"}

CHAT_PRIVACY = (
    "- **Docs chat.** If you use the \"Ask the docs\" assistant, your question and the documentation "
    "passages relevant to it are sent to OpenRouter, a third-party model provider, to generate an answer. "
    "Please do not enter personal data. The Site does not store conversations."
)


def js_escape(values: dict[str, str]) -> dict[str, str]:
    """Tokens in code land inside quoted TS/JSON strings; neutralise quotes and backslashes."""
    return {k: v.replace("\\", "\\\\").replace('"', '\\"') for k, v in values.items()}


def values_for(rel: pathlib.Path, raw: dict[str, str], escaped: dict[str, str]) -> dict[str, str]:
    """Code files get string-escaped values; markdown, SVG, YAML and TOML get the raw text."""
    return escaped if rel.suffix in CODE_SUFFIXES else raw


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("target", type=pathlib.Path, help="project root to add website/ and docs/ to")
    parser.add_argument("--project-name", required=True)
    parser.add_argument("--description", default="")
    parser.add_argument("--tagline", default="")
    parser.add_argument("--repo-url", default="", help="https://github.com/<owner>/<repo>")
    parser.add_argument("--site-url", default="", help="canonical URL, e.g. https://docs.example.com")
    parser.add_argument("--version", default="0.1.0", help="the project's current version")
    parser.add_argument("--release-date", default=dt.date.today().isoformat())
    parser.add_argument("--contact-email", required=True,
                        help="where people reach a human; shown on /contact and in the legal pages")
    parser.add_argument("--operator", default="", help='legal entity or team named in the terms, default "the <name> maintainers"')
    parser.add_argument("--effective-date", default="", help="date the legal pages take effect (default: release date)")
    parser.add_argument("--install-command", default="")
    parser.add_argument("--language", default="sh", help="code-fence language for samples")
    parser.add_argument("--runtime-support", default="", help='badge text, e.g. "Python 3.11+"')
    parser.add_argument(
        "--with-chat", choices=["auto", "yes", "no"], default="auto",
        help=f"add the AI docs chat. auto (default): only if {CHAT_ENV} is set in the environment",
    )
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    target = args.target.resolve()
    if target == SKILL or SKILL in target.parents:
        raise SystemExit("refusing to scaffold into the skill directory itself")
    if (target / "website").exists():
        raise SystemExit(f"{target / 'website'} already exists; this script never merges into a site")
    if not TEMPLATE.is_dir():
        raise SystemExit(f"template missing at {TEMPLATE}")
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", args.contact_email.strip()):
        raise SystemExit(f"--contact-email {args.contact_email!r} is not an email address")
    if args.effective_date and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.effective_date):
        raise SystemExit("--effective-date must be YYYY-MM-DD")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.release_date):
        raise SystemExit("--release-date must be YYYY-MM-DD")

    with_chat = chat_wanted(args.with_chat)
    raw_values = build_values(args)
    if with_chat:
        raw_values["chat_privacy"] = CHAT_PRIVACY + "\n"
        raw_values["chat_env_row"] = (
            "| `OPENROUTER_FREE_API_KEY` | yes | Enables the \"Ask the docs\" chat (always the `openrouter/free` model). "
            "Unset = the chat is hidden. Full-server targets only. |\n"
        )
        raw_values["chat_target_row"] = "| Docs chat | works if the key is set | hidden | hidden | works if the key is set |\n"
        raw_values["chat_legal_note"] = ", the docs chat"
    escaped_values = js_escape(raw_values)
    chat_env = ""
    src_of: dict[pathlib.Path, pathlib.Path] = {}
    plan: list[tuple[pathlib.Path, pathlib.Path, str | None]] = []  # (rel, dest, rendered text)
    skipped: list[str] = []
    sources = [(src, src.relative_to(TEMPLATE)) for src in template_files()]
    if with_chat:
        sources += [(src, src.relative_to(CHAT_OVERLAY)) for src in template_files(CHAT_OVERLAY)]
    for src, rel in sources:
        dest = target / rel
        if dest.exists():
            skipped.append(str(rel))
            continue
        body: str | None = None
        if is_text(src):
            try:
                body = render(src.read_text(encoding="utf-8"), values_for(rel, raw_values, escaped_values))
            except KeyError as exc:
                raise SystemExit(f"template bug: unknown token {{{{{exc.args[0]}}}}} in {rel}")
            if with_chat and pathlib.PurePosixPath(*rel.parts) == LAYOUT:
                body = mount_chat(body)
            leftover = TOKEN_RE.search(body)
            if leftover:
                raise SystemExit(f"unresolved token {leftover.group(0)} in {rel}")
        if rel.name == ".env.example.chat":
            chat_env = body or ""
            continue
        src_of[rel] = src
        plan.append((rel, dest, body))

    if chat_env:
        plan = [
            (rel, dest, (body or "").rstrip("\n") + "\n\n" + chat_env if rel.as_posix() == "website/.env.example" else body)
            for rel, dest, body in plan
        ]

    # Everything rendered cleanly in memory; only now touch the disk.
    if not args.dry_run:
        for rel, dest, body in plan:
            dest.parent.mkdir(parents=True, exist_ok=True)
            if body is None:
                dest.write_bytes(src_of[rel].read_bytes())
            else:
                dest.write_text(body, encoding="utf-8")
    written = [str(rel) for rel, _, _ in plan]
    chat_note = (
        "docs chat: INCLUDED (disabled at runtime until " + CHAT_ENV + " is set on the server)"
        if with_chat and not os.environ.get(CHAT_ENV, "").strip()
        else "docs chat: INCLUDED"
        if with_chat
        else f"docs chat: not included ({CHAT_ENV} is not set; re-run with --with-chat yes to add it)"
        if args.with_chat == "auto"
        else "docs chat: not included"
    )

    verb = "would write" if args.dry_run else "wrote"
    print(f"{verb} {len(written)} files into {target}")
    print(chat_note)
    for rel in skipped:
        print(f"skipped (already exists, merge by hand): {rel}")
    if not args.dry_run:
        print("\nnext:\n  cd website && bun install\n  bun run dev      # http://localhost:3000"
              "\n  python3 <skill>/scripts/validate_website.py .. --verbose")
    return 0


if __name__ == "__main__":
    sys.exit(main())
