#!/usr/bin/env python3
"""Scaffold a checked tako.toml (stdlib only).

Refuses to overwrite an existing file. Renders a container config and validates it with
check.py before writing, so a scaffolded file is known-good.

Usage:
  python3 scaffold.py --name my-app --port 8080 --route my-app.apps.asyncmove.com \
      --network <32-hex-id> --server edge [--health /health] [--out tako.toml] [--force]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import check


def render(args: argparse.Namespace) -> str:
    return (
        f'name = "{args.name}"\n'
        f"\n"
        f'container = "{args.container}"\n'
        f"\n"
        f"[container_options]\n"
        f"sdk = false\n"
        f"port = {args.port}\n"
        f'health_path = "{args.health}"\n'
        f"\n"
        f"[envs.production]\n"
        f'route = "{args.route}"\n'
        f'network = "{args.network}"\n'
        f"servers = [{', '.join(repr(s) for s in args.server)}]\n"
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Write a checked tako.toml")
    ap.add_argument("--name", required=True)
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--route", required=True)
    ap.add_argument("--network", required=True, help="32-char network ID (not the alias)")
    ap.add_argument("--server", action="append", required=True, help="server name, e.g. edge")
    ap.add_argument("--health", default="/health")
    ap.add_argument("--container", default="Dockerfile")
    ap.add_argument("--out", default="tako.toml")
    ap.add_argument("--force", action="store_true", help="overwrite an existing file")
    args = ap.parse_args(argv)

    out = Path(args.out)
    if out.exists() and not args.force:
        print(f"FAIL: {out} already exists (use --force to overwrite)")
        return 1

    text = render(args)
    import tomllib

    try:
        doc = tomllib.loads(text)
    except tomllib.TOMLDecodeError as exc:  # pragma: no cover - render is controlled
        print(f"FAIL: rendered config does not parse: {exc}")
        return 1

    problems = check.validate(doc, source=str(out))
    if problems:
        print("FAIL: refusing to write an invalid config:")
        for x in problems:
            print(f"  - {x}")
        return 1

    out.write_text(text)
    print(f"Wrote {out} for {args.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
