#!/usr/bin/env python3
"""Post-deploy verification for a Tako app (stdlib only).

A deploy that printed a release ID is not proof the app works. This runs the checklist and
exits non-zero unless every check passes:

  1. `tako status --json` reports the app running in the named environment with a healthy
     instance (skipped with a note only when --app is not given)
  2. the route answers 2xx on `/`
  3. the health path answers 2xx/3xx
  4. the TLS certificate verifies against the system trust store, matches the hostname,
     and is issued by Let's Encrypt

Usage:
  python3 verify.py --route https://my-app.apps.example.com --app my-app \
      [--health /health] [--env production] [--timeout 20] [--allow-other-ca]
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request


def http_status(url: str, timeout: float) -> tuple[int, str]:
    """Return (status, short body). Status 0 means the request could not be completed."""
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read(256).decode("utf-8", "replace").strip()
    except urllib.error.HTTPError as exc:
        try:
            body = exc.read(256).decode("utf-8", "replace").strip() if exc.fp else ""
        except Exception:
            body = ""
        return exc.code, body
    except (urllib.error.URLError, OSError, ValueError) as exc:
        return 0, f"request failed: {exc}"


def get_json(cmd: list[str]) -> dict | None:
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError):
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
            if a.get("app_name") != app or a.get("env_name") != env:
                continue
            status = a.get("status") or {}
            app_status = status.get("app_status") or {}
            instances = app_status.get("instances") or status.get("instances") or []
            healthy = [i for i in instances if i.get("state") == "healthy"]
            state = app_status.get("state")
            if state == "running" and healthy:
                return True, f"{app}/{env} running, {len(healthy)} healthy instance(s)"
            return False, f"{app}/{env} state={state!r}, healthy instances={len(healthy)}"
    return False, f"{app}/{env} not found in tako status"


def verify_certificate(host: str, port: int, timeout: float) -> tuple[bool, str]:
    """Verify the served certificate chain + hostname and return (ok, message)."""
    try:
        out = subprocess.run(
            [
                "openssl", "s_client",
                "-connect", f"{host}:{port}",
                "-servername", host,
                "-verify_return_error",
                "-verify_hostname", host,
            ],
            input="", capture_output=True, text=True, timeout=timeout + 5,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError) as exc:
        return False, f"could not run openssl: {exc}"

    combined = out.stdout + "\n" + out.stderr
    verify_ok = "Verify return code: 0 (ok)" in combined and out.returncode == 0
    if "BEGIN CERTIFICATE" not in out.stdout:
        return False, "no certificate presented"
    if not verify_ok:
        line = next(
            (l.strip() for l in combined.splitlines() if "Verify return code" in l),
            "verification failed",
        )
        return False, f"certificate does not verify for {host}: {line}"

    x509 = subprocess.run(
        ["openssl", "x509", "-noout", "-issuer"],
        input=out.stdout, capture_output=True, text=True, timeout=10,
    )
    if x509.returncode != 0:
        return False, "could not read certificate issuer"
    issuer = x509.stdout.strip()
    return True, issuer


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Verify a deployed Tako app is actually serving")
    ap.add_argument("--route", required=True, help="https://app.apps.zone")
    ap.add_argument("--health", default="/health")
    ap.add_argument("--app", help="app name to check in tako status")
    ap.add_argument("--env", default="production")
    ap.add_argument("--timeout", type=float, default=20.0)
    ap.add_argument("--allow-other-ca", action="store_true",
                    help="allow a verified cert from a CA other than Let's Encrypt")
    args = ap.parse_args(argv)

    parsed = urllib.parse.urlsplit(args.route)
    if parsed.scheme != "https" or not parsed.hostname:
        print(f"FAIL: --route must be an https URL with a host: {args.route!r}")
        return 1
    base = f"https://{parsed.netloc}"
    host = parsed.hostname
    port = parsed.port or 443

    failures: list[str] = []

    if args.app:
        ok, msg = check_status(args.app, args.env)
        if ok is True:
            print(f"PASS status: {msg}")
        elif ok is False:
            print(f"FAIL status: {msg}")
            failures.append(msg)
        else:
            print(f"FAIL status: {msg}")
            failures.append(msg)
    else:
        print("SKIP status: no --app given")

    code, body = http_status(base + "/", args.timeout)
    if 200 <= code < 300:
        print(f"PASS route /: {code} {body!r}")
    else:
        print(f"FAIL route /: HTTP {code} {body!r}")
        failures.append(f"route / returned {code}")

    health_path = "/" + args.health.lstrip("/")
    code, body = http_status(base + health_path, args.timeout)
    if 200 <= code < 400:
        print(f"PASS health {health_path}: {code} {body!r}")
    else:
        print(f"FAIL health {health_path}: HTTP {code} {body!r}")
        failures.append(f"health returned {code}")

    ok, issuer = verify_certificate(host, port, args.timeout)
    if not ok:
        print(f"FAIL cert: {issuer}")
        failures.append(issuer)
    elif "Let's Encrypt" in issuer or args.allow_other_ca:
        print(f"PASS cert: {issuer}")
    else:
        print(f"FAIL cert: verified, but issuer is not Let's Encrypt: {issuer}")
        failures.append("cert issuer not Let's Encrypt")

    if failures:
        print(f"\n{len(failures)} check(s) failed")
        return 1
    print("\nAll checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
