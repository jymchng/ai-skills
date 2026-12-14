"""Tests for the deploy-tako skill's scripts (stdlib unittest)."""

from __future__ import annotations

import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))


def load(name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)  # type: ignore[arg-type]
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    return mod


check = load("check")
scaffold = load("scaffold")
verify = load("verify")
validate_skill = load("validate_skill")


GOOD = {
    "name": "my-app",
    "container": "Dockerfile",
    "container_options": {"sdk": False, "port": 8080, "health_path": "/health"},
    "envs": {"production": {
        "route": "my-app.apps.asyncmove.com",
        "network": "0123456789abcdef0123456789abcdef",
        "servers": ["edge"],
    }},
}


class CheckTests(unittest.TestCase):
    def test_example_passes(self):
        import tomllib

        doc = tomllib.loads((ROOT / "example" / "tako.toml").read_text())
        self.assertEqual(check.validate(doc, source="example"), [])

    def test_good_passes(self):
        self.assertEqual(check.validate(GOOD, source="good"), [])

    def test_bad_name(self):
        doc = {**GOOD, "name": "Bad_Name"}
        self.assertTrue(check.validate(doc, source="x"))

    def test_alias_not_network_id(self):
        doc = {**GOOD}
        doc["envs"] = {"production": {**GOOD["envs"]["production"], "network": "production"}}
        problems = check.validate(doc, source="x")
        self.assertTrue(any("network ID" in p for p in problems))

    def test_selector_in_servers(self):
        doc = {**GOOD}
        doc["envs"] = {"production": {**GOOD["envs"]["production"], "servers": ["production/edge"]}}
        problems = check.validate(doc, source="x")
        self.assertTrue(any("selector" in p for p in problems))

    def test_route_and_routes_conflict(self):
        doc = {**GOOD}
        doc["envs"] = {"production": {**GOOD["envs"]["production"], "routes": ["aa.apps.asyncmove.com"]}}
        problems = check.validate(doc, source="x")
        self.assertTrue(any("not both" in p for p in problems))

    def test_reserved_route(self):
        doc = {**GOOD}
        doc["envs"] = {"production": {**GOOD["envs"]["production"], "route": "apps.asyncmove.com"}}
        problems = check.validate(doc, source="x")
        self.assertTrue(any("reserved" in p for p in problems))

    def test_route_outside_zone(self):
        doc = {**GOOD}
        doc["envs"] = {"production": {**GOOD["envs"]["production"], "route": "my-app.example.com"}}
        problems = check.validate(doc, source="x")
        self.assertTrue(any("served zone" in p for p in problems))

    def test_bad_port(self):
        doc = {**GOOD, "container_options": {"port": 70000, "health_path": "/health"}}
        self.assertTrue(check.validate(doc, source="x"))

    def test_health_path(self):
        doc = {**GOOD, "container_options": {"port": 8080, "health_path": "health"}}
        problems = check.validate(doc, source="x")
        self.assertTrue(any("health_path" in p for p in problems))


class ScaffoldTests(unittest.TestCase):
    def test_refuses_existing(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "tako.toml"
            out.write_text("existing")
            rc = scaffold.main(["--name", "aa", "--port", "8080", "--route",
                                "aa.apps.asyncmove.com", "--network",
                                "0123456789abcdef0123456789abcdef", "--server", "edge",
                                "--out", str(out)])
            self.assertEqual(rc, 1)
            self.assertEqual(out.read_text(), "existing")

    def test_writes_valid(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "tako.toml"
            rc = scaffold.main(["--name", "aa", "--port", "8080", "--route",
                                "aa.apps.asyncmove.com", "--network",
                                "0123456789abcdef0123456789abcdef", "--server", "edge",
                                "--out", str(out)])
            self.assertEqual(rc, 0)
            import tomllib

            self.assertEqual(check.validate(tomllib.loads(out.read_text()), source="x"), [])

    def test_rejects_bad_input(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "tako.toml"
            rc = scaffold.main(["--name", "aa", "--port", "8080", "--route",
                                "a.example.com", "--network", "production", "--server",
                                "production/edge", "--out", str(out)])
            self.assertEqual(rc, 1)
            self.assertFalse(out.exists())


class VerifyTests(unittest.TestCase):
    def test_http_status_success(self):
        # A data: URL is not http; instead spin a tiny local server.
        import http.server
        import threading

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(b"ok")

            def log_message(self, *a):
                pass

        srv = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        t = threading.Thread(target=srv.handle_request, daemon=True)
        t.start()
        port = srv.server_address[1]
        code, body = verify.http_status(f"http://127.0.0.1:{port}/", 5)
        self.assertEqual(code, 200)
        self.assertEqual(body, "ok")
        srv.server_close()

    def test_http_status_404(self):
        import http.server
        import threading

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(404)
                self.end_headers()

            def log_message(self, *a):
                pass

        srv = http.server.HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=srv.handle_request, daemon=True).start()
        port = srv.server_address[1]
        code, _ = verify.http_status(f"http://127.0.0.1:{port}/", 5)
        self.assertEqual(code, 404)
        srv.server_close()


class ValidatorTests(unittest.TestCase):
    def test_skill_validates_clean(self):
        self.assertEqual(validate_skill.validate(), [])


if __name__ == "__main__":
    unittest.main()
