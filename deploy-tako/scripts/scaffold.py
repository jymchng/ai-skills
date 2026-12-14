#!/usr/bin/env python3
"""Scaffold a checked tako.toml (stdlib only).

Refuses to overwrite an existing file unless --force. Renders a plain-container config
(sdk = false) and validates it with check.py before writing, so a scaffolded file is
known-good.

Usage:
  python3 scaffold.py --name my-app --port 8080 --route my-app.apps.example.com \
      --network <32-hex-id> --server edge [--health /health] [--env production] \
      [--secret-env NAME ...] [--out tako.toml] [--force]

--network and --server are optional (the CLI defaults them), but passing them makes the
deploy explicit.
"""

from __future__ import annotations

import argparse
import json
import sys
import tomllib
from pathlib import Path

import check


def toml_str(value: str) -> str:
    """A TOML basic string; JSON string escaping is a subset of TOML basic strings."""
    return json.dumps(value)


def render(args: argparse.Namespace) -> str:
    lines = [
        f"name = {toml_str(args.name)}",
        "",
        f"container = {toml_str(args.container)}",
        "",
        "[container_options]",
        "sdk = false",
        f"port = {args.port}",
        f"health_path = {toml_str(args.health)}",
    ]
    if args.secret_env:
        items = ", ".join(toml_str(s) for s in args.secret_env)
        lines.append(f"secret_env = [{items}]")
    lines += [
        "",
        f"[envs.{args.env}]",
        f"route = {toml_str(args.route)}",
    ]
    if args.network:
        lines.append(f"network = {toml_str(args.network)}")
    if args.server:
        lines.append(f"servers = [{', '.join(toml_str(s) for s in args.server)}]")
    lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Write a checked tako.toml")
    ap.add_argument("--name", required=True)
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--route", required=True)
    ap.add_argument("--network", help="32-char network ID (not the alias)")
    ap.add_argument("--server", action="append", help="server name, e.g. edge")
    ap.add_argument("--health", default="/health")
    ap.add_argument("--container", default="Dockerfile")
    ap.add_argument("--env", default="production")
    ap.add_argument("--secret-env", action="append", default=[],
                    help="secret name to deliver as an env var (repeatable)")
    ap.add_argument("--out", default="tako.toml")
    ap.add_argument("--force", action="store_true", help="overwrite an existing file")
    args = ap.parse_args(argv)

    out = Path(args.out)
    if out.exists() and not args.force:
        print(f"FAIL: {out} already exists (use --force to overwrite)")
        return 1

    text = render(args)
    try:
        doc = tomllib.loads(text)
    except tomllib.TOMLDecodeError as exc:  # pragma: no cover - render is controlled
        print(f"FAIL: rendered config does not parse: {exc}")
        return 1

    problems = check.validate(doc)
    if problems:
        print("FAIL: refusing to write an invalid config:")
        for x in problems:
            print(f"  - {x}")
        return 1

    try:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(text, encoding="utf-8")
    except OSError as exc:
        print(f"FAIL: cannot write {out}: {exc}")
        return 1
    print(f"Wrote {out} for {args.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
