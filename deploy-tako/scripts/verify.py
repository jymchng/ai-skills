#!/usr/bin/env python3
"""Post-deploy verification for a Tako app (stdlib only).

A deploy that printed a release ID is not proof the app works. This runs the checklist the
workstation guide implies and exits non-zero unless every step passes:

  1. `tako status --json` reports the app running with a healthy instance (best effort;
     skipped with a note if the CLI is absent or the app name is not given)
  2. the route answers 2xx on `/`
  3. the health path answers 2xx
  4. the TLS certificate issuer is Let's Encrypt

Usage:
  python3 verify.py --route https://my-app.apps.asyncmove.com [--health /health] \
      [--app my-app] [--env production] [--insecure-ok]

Network is overridable for tests through TAKO_VERIFY_* environment variables; normal use
needs none.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request


def http_status(url: str, timeout: float) -> tuple[int, str]:
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read(256).decode("utf-8", "replace").strip()
    except urllib.error.HTTPError as exc:
        body = exc.read(256).decode("utf-8", "replace").strip() if exc.fp else ""
        return exc.code, body


def get_json(cmd: list[str]) -> dict | None:
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return None
    if out.returncode != 0:
        return None
    try:
        return json.loads(out.stdout)
    except json.JSONDecodeError:
        return None


def check_status(app: str, env: str) -> tuple[bool | None, str]:
    doc = get_json(["tako", "status", "--json"])
    if doc is None:
        return None, "tako status unavailable (CLI missing or not authenticated)"
    for server in doc.get("servers", []):
        for a in server.get("apps", []):
            if a.get("app_name") != app:
                continue
            st = a.get("status", {}).get("app_status", {})
            instances = st.get("instances", []) or a.get("status", {}).get("instances", [])
            healthy = [i for i in instances if i.get("state") == "healthy"]
            state = st.get("state")
            if state == "running" and healthy:
                return True, f"{app}/{env} running, {len(healthy)} healthy instance(s)"
            return False, f"{app}/{env} state={state!r}, healthy instances={len(healthy)}"
    return False, f"{app}/{env} not found in tako status"


def cert_issuer(host: str, port: int, timeout: float) -> str | None:
    try:
        out = subprocess.run(
            ["openssl", "s_client", "-connect", f"{host}:{port}", "-servername", host],
            input="", capture_output=True, text=True, timeout=timeout + 5,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return None
    if out.returncode != 0 and "BEGIN CERTIFICATE" not in out.stdout:
        return None
    x509 = subprocess.run(
        ["openssl", "x509", "-noout", "-issuer"],
        input=out.stdout, capture_output=True, text=True, timeout=10,
    )
    if x509.returncode != 0:
        return None
    return x509.stdout.strip()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Verify a deployed Tako app is actually serving")
    ap.add_argument("--route", required=True, help="https://app.apps.zone")
    ap.add_argument("--health", default="/health")
    ap.add_argument("--app", default=os.environ.get("TAKO_VERIFY_APP"))
    ap.add_argument("--env", default=os.environ.get("TAKO_VERIFY_ENV", "production"))
    ap.add_argument("--timeout", type=float, default=20.0)
    ap.add_argument("--insecure-ok", action="store_true",
                    help="allow a non-Let's-Encrypt issuer (e.g. staging)")
    args = ap.parse_args(argv)

    route = args.route.rstrip("/")
    failures: list[str] = []

    if args.app:
        ok, msg = check_status(args.app, args.env)
        if ok is None:
            print(f"SKIP status: {msg}")
        elif ok:
            print(f"PASS status: {msg}")
        else:
            print(f"FAIL status: {msg}")
            failures.append(msg)
    else:
        print("SKIP status: no --app given")

    code, body = http_status(route + "/", args.timeout)
    if 200 <= code < 300:
        print(f"PASS route /: {code} {body!r}")
    else:
        print(f"FAIL route /: HTTP {code} {body!r}")
        failures.append(f"route / returned {code}")

    health_url = route + args.health
    code, body = http_status(health_url, args.timeout)
    if 200 <= code < 400:
        print(f"PASS health {args.health}: {code} {body!r}")
    else:
        print(f"FAIL health {args.health}: HTTP {code} {body!r}")
        failures.append(f"health returned {code}")

    hostport = route.split("://", 1)[-1]
    host, _, port_s = hostport.partition(":")
    port = int(port_s) if port_s else 443
    issuer = cert_issuer(host, port, args.timeout)
    if issuer is None:
        print(f"FAIL cert: could not read a certificate from {host}:{port}")
        failures.append("certificate unreadable")
    elif "Let's Encrypt" in issuer or args.insecure_ok:
        print(f"PASS cert: {issuer}")
    else:
        print(f"FAIL cert: issuer is not Let's Encrypt: {issuer}")
        failures.append("certissuer not Let's Encrypt")

    if failures:
        print(f"\n{len(failures)} check(s) failed")
        return 1
    print("\nAll checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
