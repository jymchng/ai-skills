#!/usr/bin/env python3
"""Validate a tako.toml (stdlib only).

Checks the facts that actually break a deploy:
  - TOML parses
  - name is a lowercase DNS label
  - container or compose is set (this release has no production compose)
  - container_options.port is a valid port, health_path starts with '/'
  - each env block has a 32-hex `network` ID (not an alias), at least one `server`,
    and route XOR routes, all routes not the reserved catch-alls

Usage: python3 check.py [path/to/tako.toml]   (default: ./tako.toml)
Exit 0 when clean, 1 (with reasons) otherwise.
"""

from __future__ import annotations

import argparse
import re
import sys
import tomllib
from pathlib import Path

NAME_RE = re.compile(r"^[a-z][a-z0-9-]*[a-z0-9]$")
NETWORK_ID_RE = re.compile(r"^[0-9a-f]{32}$")
RESERVED_ROUTES = {"apps.asyncmove.com", "apps.uvwx.ai"}
SERVED_SUFFIXES = (".apps.asyncmove.com", ".apps.uvwx.ai")


def validate(doc: dict, *, source: str) -> list[str]:
    p: list[str] = []

    name = doc.get("name")
    if not isinstance(name, str) or not name:
        p.append("name is required (a string)")
    elif len(name) > 63 or not NAME_RE.match(name):
        p.append(f"name {name!r} is not a lowercase DNS label [a-z][a-z0-9-]*[a-z0-9], <=63")

    has_container = bool(doc.get("container"))
    has_compose = "compose" in doc
    if not has_container and not has_compose:
        p.append("set `container = \"Dockerfile\"` (or a `compose` block for local dev only)")
    if has_compose and has_container:
        p.append("set only one of `container` / `compose`")

    if has_container:
        opts = doc.get("container_options") or {}
        if not isinstance(opts, dict):
            p.append("container_options must be a table")
        else:
            port = opts.get("port")
            if not isinstance(port, int) or not (1 <= port <= 65535):
                p.append("container_options.port must be an integer 1..65535")
            hp = opts.get("health_path", "/")
            if not isinstance(hp, str) or not hp.startswith("/"):
                p.append("container_options.health_path must start with '/'")
            if "sdk" in opts and not isinstance(opts["sdk"], bool):
                p.append("container_options.sdk must be true/false")

    envs = doc.get("envs")
    if not isinstance(envs, dict) or not envs:
        p.append("at least one [envs.<name>] block is required")
        return p

    for env_name, env in envs.items():
        where = f"envs.{env_name}"
        if not isinstance(env, dict):
            p.append(f"{where} must be a table")
            continue

        net = env.get("network")
        if not isinstance(net, str):
            p.append(f"{where}.network is required")
        elif not NETWORK_ID_RE.match(net):
            p.append(
                f"{where}.network {net!r} is not a 32-char hex network ID "
                "(the alias like 'production' is local-only)"
            )

        servers = env.get("servers")
        if not isinstance(servers, list) or not servers:
            p.append(f"{where}.servers must list at least one server name")
        else:
            for s in servers:
                if not isinstance(s, str) or not s.strip():
                    p.append(f"{where}.servers has an empty entry")
                elif "/" in s:
                    p.append(
                        f"{where}.servers entry {s!r} looks like a selector; use the name "
                        "(e.g. 'edge', not 'production/edge')"
                    )

        route = env.get("route")
        routes = env.get("routes")
        if route and routes:
            p.append(f"{where}: set either `route` or `routes`, not both")
        chosen: list[str] = []
        if isinstance(route, str):
            chosen = [route]
        elif isinstance(routes, list) and routes:
            if not all(isinstance(r, str) for r in routes):
                p.append(f"{where}.routes must be a list of strings")
            chosen = [r for r in routes if isinstance(r, str)]
        elif not route and not routes:
            p.append(f"{where}: one of `route` or `routes` is required")

        for r in chosen:
            host = r.split("://", 1)[-1].split("/", 1)[0]
            if host in RESERVED_ROUTES:
                p.append(f"{where}: {r!r} is reserved for the Tako catch-all")
            elif not host.endswith(SERVED_SUFFIXES):
                p.append(
                    f"{where}: {r!r} is outside a served zone "
                    f"({', '.join('*' + s for s in SERVED_SUFFIXES)})"
                )

    return p


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Validate a tako.toml")
    ap.add_argument("path", nargs="?", default="tako.toml")
    args = ap.parse_args(argv)

    path = Path(args.path)
    if not path.is_file():
        print(f"FAIL: {path} does not exist")
        return 1
    try:
        doc = tomllib.loads(path.read_text())
    except tomllib.TOMLDecodeError as exc:
        print(f"FAIL: {path}: TOML does not parse: {exc}")
        return 1

    problems = validate(doc, source=str(path))
    if problems:
        print(f"FAIL: {path}")
        for x in problems:
            print(f"  - {x}")
        return 1
    print(f"OK: {path} ({doc.get('name')})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
