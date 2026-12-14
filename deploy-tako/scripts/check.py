#!/usr/bin/env python3
"""Validate a tako.toml against the documented schema (stdlib only).

Schema source: https://tako.sh/schemas/tako-toml.json (generated from the Tako CLI's
tako.toml parser). This checker mirrors the rules a deploy actually relies on:

  - TOML parses; unknown top-level / env / container_options keys are rejected
  - `name` (optional; derived from the config directory when omitted) is a valid label
  - entrypoint: one of container / image / [compose] / runtime, never two of the
    mutually exclusive trio (container, image, compose)
  - container_options types and defaults: sdk defaults true, port 3000, health /status;
    SDK containers use the /status endpoint (sdk omitted/true + another health_path fails)
  - each deploy environment ([envs.<name>], `development` excepted) defines `route` XOR
    `routes`, with strict types and route syntax (no scheme, no port)
  - `network`, if present, is the 32-char hex ID (an alias is rejected)
  - `servers`, if present, lists server names, not selectors

Usage: python3 check.py [path/to/tako.toml]   (default: ./tako.toml)
Exit 0 when clean, 1 (with reasons) otherwise.
"""

from __future__ import annotations

import argparse
import re
import sys
import tomllib
from pathlib import Path

NAME_RE = re.compile(r"^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?\Z")
NETWORK_ID_RE = re.compile(r"^[0-9a-f]{32}\Z")
HOST_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\Z")
SSL_PROVIDERS = {"letsencrypt", "cloudflare"}

TOP_KEYS = {
    "app_root", "assets", "build", "build_stages", "compose", "container",
    "container_options", "db", "dev", "envs", "image", "images", "kv", "main",
    "name", "preset", "release", "runtime", "schemas", "servers", "start",
    "storages", "vars", "workflows",
}
CONTAINER_OPTION_KEYS = {
    "command", "data_dir", "entrypoint", "health_host", "health_path", "port",
    "sdk", "secret_env", "user",
}
ENV_KEYS = {
    "backup", "channels", "db", "idle_timeout", "kv", "network", "release",
    "route", "routes", "servers", "source_ip", "ssl", "storages", "workflows",
}
COMPOSE_KEYS = {"file"}


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _route_problem(route: object) -> str | None:
    if not isinstance(route, str):
        return "must be a string"
    if not route or route != route.strip():
        return "must be non-empty with no surrounding whitespace"
    if any(ch.isspace() for ch in route):
        return "must not contain whitespace or newlines"
    if ":" in route:
        return "must not contain ':' (no scheme and no port)"
    host, sep, path = route.partition("/")
    if not host:
        return "must have a host"
    core = host[2:] if host.startswith("*.") else host
    if "*" in core or not core or not HOST_RE.match(core):
        return f"host {host!r} is not a valid host or wildcard host (*.example.com)"
    if sep and not path:
        return "a trailing '/' must be followed by a path"
    return None


def _check_container_options(opts: object, problems: list[str]) -> None:
    if not isinstance(opts, dict):
        problems.append("container_options must be a table")
        return
    for key in sorted(set(opts) - CONTAINER_OPTION_KEYS):
        problems.append(f"container_options: unknown key {key!r}")

    port = opts.get("port")
    if port is not None and (not _is_int(port) or not (1 <= port <= 65535)):
        problems.append("container_options.port must be an integer 1..65535")

    sdk = opts.get("sdk", True)
    if not isinstance(sdk, bool):
        problems.append("container_options.sdk must be true/false")

    health = opts.get("health_path")
    if health is not None:
        if not isinstance(health, str) or not health.startswith("/"):
            problems.append("container_options.health_path must be a string starting with '/'")
        elif sdk is True and health != "/status":
            problems.append(
                "SDK containers (sdk omitted or true) use the /status health endpoint; "
                "set sdk = false to use a different health_path"
            )

    secret_env = opts.get("secret_env")
    if secret_env is not None and (
        not isinstance(secret_env, list) or not all(isinstance(x, str) for x in secret_env)
    ):
        problems.append("container_options.secret_env must be a list of strings")

    command = opts.get("command")
    if command is not None and (
        not isinstance(command, list) or not all(isinstance(x, str) for x in command)
    ):
        problems.append("container_options.command must be a list of strings")

    for key in ("entrypoint", "health_host", "data_dir"):
        if key in opts and not isinstance(opts[key], str):
            problems.append(f"container_options.{key} must be a string")


def _check_envs(envs: object, problems: list[str], compose: bool = False) -> None:
    if not isinstance(envs, dict) or not envs:
        problems.append("at least one [envs.<name>] block is required")
        return

    deploy_envs = [k for k in envs if k != "development"]
    if not deploy_envs:
        problems.append("at least one deploy environment is required (not just `development`)")

    for env_name, env in envs.items():
        where = f"envs.{env_name}"
        if not isinstance(env, dict):
            problems.append(f"{where} must be a table")
            continue
        for key in sorted(set(env) - ENV_KEYS):
            problems.append(f"{where}: unknown key {key!r}")

        has_route_key = "route" in env
        has_routes_key = "routes" in env
        if has_route_key and has_routes_key:
            problems.append(f"{where}: set either `route` or `routes`, not both")
        chosen: list[object] = []
        if has_route_key:
            chosen = [env["route"]]
        elif has_routes_key:
            routes = env["routes"]
            if not isinstance(routes, list) or not routes:
                problems.append(f"{where}.routes must be a non-empty list of strings")
            else:
                chosen = routes
        elif env_name != "development" and not compose:
            problems.append(f"{where}: one of `route` or `routes` is required")

        for r in chosen:
            prob = _route_problem(r)
            if prob:
                problems.append(f"{where}: route {r!r} {prob}")

        if "network" in env:
            net = env["network"]
            if not isinstance(net, str):
                problems.append(f"{where}.network must be a string")
            elif not NETWORK_ID_RE.match(net):
                problems.append(
                    f"{where}.network {net!r} is not a 32-char lowercase hex network ID "
                    "(the local alias like 'production' is never stored in the project config)"
                )

        if "servers" in env:
            servers = env["servers"]
            if not isinstance(servers, list) or not servers:
                problems.append(f"{where}.servers must be a non-empty list of server names")
            else:
                for s in servers:
                    if not isinstance(s, str) or not s.strip():
                        problems.append(f"{where}.servers has an empty or non-string entry")
                    elif "/" in s:
                        problems.append(
                            f"{where}.servers entry {s!r} looks like a selector; use the "
                            "enrolled server name (e.g. 'edge', not 'production/edge')"
                        )

        if "idle_timeout" in env:
            it = env["idle_timeout"]
            if not _is_int(it) or it < 0:
                problems.append(f"{where}.idle_timeout must be a non-negative integer")

        if "ssl" in env:
            if env["ssl"] not in SSL_PROVIDERS:
                problems.append(
                    f"{where}.ssl must be one of {', '.join(sorted(SSL_PROVIDERS))}"
                )


def validate(doc: dict) -> list[str]:
    problems: list[str] = []

    if not isinstance(doc, dict):
        return ["tako.toml must be a table"]

    for key in sorted(set(doc) - TOP_KEYS):
        problems.append(f"unknown top-level key {key!r}")

    if "name" in doc:
        name = doc["name"]
        if not isinstance(name, str) or not NAME_RE.match(name):
            problems.append(
                f"name {name!r} is not a valid app name "
                "(lowercase letters, numbers, hyphens; starts with a letter; <=63)"
            )

    entry = [k for k in ("container", "image", "compose") if k in doc]
    if len(entry) > 1:
        problems.append(
            "`container`, `image` and `[compose]` are mutually exclusive; set one of "
            + ", ".join(entry)
        )
    if not entry and "runtime" not in doc:
        problems.append(
            "set an entrypoint: `container = \"Dockerfile\"`, `image = \"…\"`, "
            "`[compose]`, or `runtime = \"bun|go|rust\"`"
        )

    if "container" in doc:
        c = doc["container"]
        if not isinstance(c, str) or not c.strip() or c != c.strip():
            problems.append("container must be a non-empty file path string")
    if "image" in doc:
        i = doc["image"]
        if not isinstance(i, str) or not i.strip() or i != i.strip():
            problems.append("image must be a non-empty image reference string")
    if "compose" in doc:
        comp = doc["compose"]
        if not isinstance(comp, dict):
            problems.append("[compose] must be a table with `file = \"...\"`")
        else:
            for key in sorted(set(comp) - COMPOSE_KEYS):
                problems.append(f"compose: unknown key {key!r}")
            f = comp.get("file")
            if not isinstance(f, str) or not f.strip():
                problems.append("[compose].file is required and must be a non-empty string")

    if "container_options" in doc:
        _check_container_options(doc["container_options"], problems)

    _check_envs(doc.get("envs"), problems, compose="compose" in doc)
    return problems


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Validate a tako.toml")
    ap.add_argument("path", nargs="?", default="tako.toml")
    args = ap.parse_args(argv)

    path = Path(args.path)
    if not path.is_file():
        print(f"FAIL: {path} does not exist")
        return 1
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        print(f"FAIL: {path}: cannot read as UTF-8 text: {exc}")
        return 1
    try:
        doc = tomllib.loads(text)
    except tomllib.TOMLDecodeError as exc:
        print(f"FAIL: {path}: TOML does not parse: {exc}")
        return 1

    problems = validate(doc)
    if problems:
        print(f"FAIL: {path}")
        for x in problems:
            print(f"  - {x}")
        return 1
    print(f"OK: {path} ({doc.get('name', '<derived from directory>')})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
