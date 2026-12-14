#!/usr/bin/env python3
"""Walk the workstation-provisioning steps (stdlib only).

This is a guided, side-effect-light wrapper around the documented order: install CLI -> join
network -> verify. It refuses to run the join step on a machine that already has a membership,
never logs an invitation, and runs only the read-only verifications itself.

It does NOT download or execute the installer for you — that step prints the exact commands
because the installer must be read in full before running (see the workstation reference).

Usage:
  python3 provision.py --check                       # verify an already-provisioned machine
  python3 provision.py --print-install               # print the install commands
  python3 provision.py --print-join --alias prod     # print the safe join invocation

Exit 0 when the requested step is satisfiable / the machine verifies clean.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys


def tako_json(*args: str) -> dict | None:
    try:
        out = subprocess.run(["tako", *args, "--json"], capture_output=True, text=True, timeout=120)
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return None
    if out.returncode != 0:
        return None
    try:
        return json.loads(out.stdout)
    except json.JSONDecodeError:
        return None


def has_membership() -> bool:
    doc = tako_json("network", "list")
    return bool(doc and doc.get("networks"))


def check() -> int:
    problems: list[str] = []

    ver = subprocess.run(["tako", "--version"], capture_output=True, text=True)
    if ver.returncode != 0:
        problems.append("tako CLI not found on PATH (~/.local/bin)")
    else:
        print(f"PASS cli: {ver.stdout.strip()}")

    nets = tako_json("network", "list")
    if not nets or not nets.get("networks"):
        problems.append("no network membership; run `tako network join` with an invitation")
    else:
        for n in nets["networks"]:
            print(f"PASS network: {n.get('alias')} id={n.get('id')}")

    servers = tako_json("network", "server", "list")
    if not servers or not servers.get("servers"):
        problems.append("no servers visible; membership may be incomplete")
    else:
        for s in servers["servers"]:
            print(f"PASS server: {s.get('name')} {s.get('host')}:{s.get('https_port')}")

    status = tako_json("status")
    if status is None:
        problems.append("tako status failed (not authenticated?)")
    else:
        print("PASS status: authenticated")

    if problems:
        print("\nProvisioning incomplete:")
        for p in problems:
            print(f"  - {p}")
        return 1
    print("\nWorkstation verified")
    return 0


def print_install() -> int:
    print("# Read the installer in full before running it:")
    print("curl -fsSL https://tako.sh/install.sh -o /tmp/tako-install.sh")
    print("less /tmp/tako-install.sh   # it verifies an RSA + ML-DSA-65 signed checksum manifest")
    print("sh /tmp/tako-install.sh")
    print('export PATH="$HOME/.local/bin:$PATH"')
    print("tako --version")
    return 0


def print_join(alias: str) -> int:
    if has_membership():
        print("This machine already has a network membership; nothing to print.")
        return 0
    print("# Keep the invitation out of shell history and shred it afterwards:")
    print("umask 077")
    print(f"tako network join --invitation-stdin --alias {alias} < ./invitation")
    print("shred -u ./invitation")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Provision / verify a Tako workstation")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--print-install", action="store_true")
    ap.add_argument("--print-join", action="store_true")
    ap.add_argument("--alias", default="production")
    args = ap.parse_args(argv)

    if args.print_install:
        return print_install()
    if args.print_join:
        return print_join(args.alias)
    return check()


if __name__ == "__main__":
    sys.exit(main())
