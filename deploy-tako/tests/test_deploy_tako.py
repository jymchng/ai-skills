"""Tests for the deploy-tako skill's scripts (stdlib unittest)."""

from __future__ import annotations

import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "tests"))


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
        "route": "my-app.example.com",
        "network": "0123456789abcdef0123456789abcdef",
        "servers": ["edge"],
    }},
}


class CheckAcceptTests(unittest.TestCase):
    def test_example_passes(self):
        import tomllib

        doc = tomllib.loads((ROOT / "example" / "tako.toml").read_text())
        self.assertEqual(check.validate(doc), [])

    def test_good_passes(self):
        self.assertEqual(check.validate(GOOD), [])

    def test_single_char_name_is_valid(self):
        doc = {**GOOD, "name": "x"}
        self.assertEqual(check.validate(doc), [])

    def test_name_optional(self):
        doc = {k: v for k, v in GOOD.items() if k != "name"}
        self.assertEqual(check.validate(doc), [])

    def test_network_servers_optional(self):
        doc = {**GOOD, "envs": {"production": {"route": "my-app.example.com"}}}
        self.assertEqual(check.validate(doc), [])

    def test_port_and_health_optional_when_plain(self):
        doc = {**GOOD, "container_options": {"sdk": False}}
        self.assertEqual(check.validate(doc), [])

    def test_image_entrypoint(self):
        doc = {k: v for k, v in GOOD.items() if k != "container"}
        doc["image"] = "registry/name:tag"
        self.assertEqual(check.validate(doc), [])

    def test_compose_entrypoint(self):
        doc = {
            "name": "comp",
            "compose": {"file": "compose.yaml"},
            "envs": {"production": {"servers": ["edge"]}},
        }
        self.assertEqual(check.validate(doc), [])

    def test_runtime_entrypoint(self):
        doc = {
            "name": "rt",
            "runtime": "bun",
            "envs": {"production": {"route": "rt.example.com"}},
        }
        self.assertEqual(check.validate(doc), [])

    def test_wildcard_and_host_path_routes(self):
        for route in ("*.example.com", "example.com/api/*", "app.example.com"):
            doc = {**GOOD, "envs": {"production": {"route": route}}}
            self.assertEqual(check.validate(doc), [], route)

    def test_sdk_default_status_health(self):
        doc = {**GOOD, "container_options": {"port": 3000}}
        self.assertEqual(check.validate(doc), [])


class CheckRejectTests(unittest.TestCase):
    def test_bad_name(self):
        self.assertTrue(check.validate({**GOOD, "name": "Bad_Name"}))

    def test_name_trailing_newline(self):
        self.assertTrue(check.validate({**GOOD, "name": "gap\n"}))

    def test_name_all_hyphen(self):
        self.assertTrue(check.validate({**GOOD, "name": "-ab"}))

    def test_alias_not_network_id(self):
        doc = {**GOOD, "envs": {"production": {**GOOD["envs"]["production"], "network": "production"}}}
        problems = check.validate(doc)
        self.assertTrue(any("network ID" in p for p in problems))

    def test_network_trailing_newline(self):
        net = "0123456789abcdef0123456789abcdef\n"
        doc = {**GOOD, "envs": {"production": {**GOOD["envs"]["production"], "network": net}}}
        self.assertTrue(check.validate(doc))

    def test_selector_in_servers(self):
        doc = {**GOOD, "envs": {"production": {**GOOD["envs"]["production"], "servers": ["production/edge"]}}}
        problems = check.validate(doc)
        self.assertTrue(any("selector" in p for p in problems))

    def test_empty_servers(self):
        doc = {**GOOD, "envs": {"production": {**GOOD["envs"]["production"], "servers": []}}}
        self.assertTrue(check.validate(doc))

    def test_route_and_routes_conflict(self):
        doc = {**GOOD, "envs": {"production": {**GOOD["envs"]["production"], "routes": ["a.example.com"]}}}
        problems = check.validate(doc)
        self.assertTrue(any("not both" in p for p in problems))

    def test_route_wrong_type(self):
        doc = {**GOOD, "envs": {"production": {"route": 123}}}
        self.assertTrue(check.validate(doc))

    def test_route_list_in_route(self):
        doc = {**GOOD, "envs": {"production": {"route": ["a.example.com"]}}}
        self.assertTrue(check.validate(doc))

    def test_routes_not_a_list(self):
        doc = {**GOOD, "envs": {"production": {"routes": "a.example.com"}}}
        self.assertTrue(check.validate(doc))

    def test_routes_empty(self):
        doc = {**GOOD, "envs": {"production": {"routes": []}}}
        self.assertTrue(check.validate(doc))

    def test_route_with_scheme(self):
        doc = {**GOOD, "envs": {"production": {"route": "https://ok.example.com"}}}
        problems = check.validate(doc)
        self.assertTrue(any(":" in p for p in problems))

    def test_route_with_port(self):
        doc = {**GOOD, "envs": {"production": {"route": "ok.example.com:8443"}}}
        self.assertTrue(check.validate(doc))

    def test_route_with_space(self):
        doc = {**GOOD, "envs": {"production": {"route": "ok example.com"}}}
        self.assertTrue(check.validate(doc))

    def test_route_newline(self):
        doc = {**GOOD, "envs": {"production": {"route": "ok.example.com\n"}}}
        self.assertTrue(check.validate(doc))

    def test_missing_route(self):
        doc = {**GOOD, "envs": {"production": {"servers": ["edge"]}}}
        problems = check.validate(doc)
        self.assertTrue(any("required" in p for p in problems))

    def test_bad_port(self):
        doc = {**GOOD, "container_options": {"sdk": False, "port": 70000, "health_path": "/health"}}
        self.assertTrue(check.validate(doc))

    def test_bool_port(self):
        doc = {**GOOD, "container_options": {"sdk": False, "port": True, "health_path": "/health"}}
        self.assertTrue(check.validate(doc))

    def test_health_path_no_slash(self):
        doc = {**GOOD, "container_options": {"sdk": False, "port": 8080, "health_path": "health"}}
        problems = check.validate(doc)
        self.assertTrue(any("health_path" in p for p in problems))

    def test_sdk_default_with_non_status_health(self):
        doc = {**GOOD, "container_options": {"port": 8080, "health_path": "/health"}}
        problems = check.validate(doc)
        self.assertTrue(any("/status" in p for p in problems))

    def test_unknown_top_level_key(self):
        doc = {**GOOD, "bogus_key": 123}
        problems = check.validate(doc)
        self.assertTrue(any("unknown top-level" in p for p in problems))

    def test_unknown_env_key(self):
        doc = {**GOOD, "envs": {"production": {**GOOD["envs"]["production"], "nope": 1}}}
        self.assertTrue(check.validate(doc))

    def test_mutually_exclusive_entrypoints(self):
        doc = {**GOOD, "image": "registry/name:tag"}
        problems = check.validate(doc)
        self.assertTrue(any("mutually exclusive" in p for p in problems))

    def test_blank_container(self):
        doc = {**GOOD, "container": "   "}
        self.assertTrue(check.validate(doc))

    def test_compose_requires_file(self):
        doc = {"name": "c", "compose": {}, "envs": {"production": {"route": "c.example.com"}}}
        self.assertTrue(check.validate(doc))

    def test_compose_unknown_key(self):
        doc = {"name": "c", "compose": {"file": "c.yaml", "x": 1},
               "envs": {"production": {"route": "c.example.com"}}}
        self.assertTrue(check.validate(doc))

    def test_development_only_rejected(self):
        doc = {**GOOD, "envs": {"development": {"route": "my-app.test"}}}
        problems = check.validate(doc)
        self.assertTrue(any("deploy environment" in p for p in problems))


class CheckMainTests(unittest.TestCase):
    def test_non_utf8_file_fails_cleanly(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "tako.toml"
            p.write_bytes(b"\xff\xfe\x00bad")
            self.assertEqual(check.main([str(p)]), 1)

    def test_missing_file(self):
        self.assertEqual(check.main(["/nonexistent/tako.toml"]), 1)


class ScaffoldTests(unittest.TestCase):
    def test_refuses_existing(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "tako.toml"
            out.write_text("existing")
            rc = scaffold.main(["--name", "aa", "--port", "8080", "--route",
                                "aa.example.com", "--network",
                                "0123456789abcdef0123456789abcdef", "--server", "edge",
                                "--out", str(out)])
            self.assertEqual(rc, 1)
            self.assertEqual(out.read_text(), "existing")

    def test_writes_valid(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "nested" / "tako.toml"
            rc = scaffold.main(["--name", "aa", "--port", "8080", "--route",
                                "aa.example.com", "--network",
                                "0123456789abcdef0123456789abcdef", "--server", "edge",
                                "--secret-env", "DATABASE_URL",
                                "--out", str(out)])
            self.assertEqual(rc, 0)
            import tomllib

            doc = tomllib.loads(out.read_text())
            self.assertEqual(check.validate(doc), [])
            self.assertEqual(doc["container_options"]["secret_env"], ["DATABASE_URL"])

    def test_rejects_bad_input(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "tako.toml"
            rc = scaffold.main(["--name", "aa", "--port", "8080", "--route",
                                "https://aa.example.com", "--network", "production",
                                "--server", "production/edge", "--out", str(out)])
            self.assertEqual(rc, 1)
            self.assertFalse(out.exists())

    def test_single_char_name(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "tako.toml"
            rc = scaffold.main(["--name", "x", "--port", "8080", "--route",
                                "x.example.com", "--out", str(out)])
            self.assertEqual(rc, 0)


class VerifyTests(unittest.TestCase):
    def test_http_status_success(self):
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
        threading.Thread(target=srv.handle_request, daemon=True).start()
        code, body = verify.http_status(f"http://127.0.0.1:{srv.server_address[1]}/", 5)
        self.assertEqual((code, body), (200, "ok"))
        srv.server_close()

    def test_http_status_connection_refused_returns_zero(self):
        code, body = verify.http_status("http://127.0.0.1:1/", 2)
        self.assertEqual(code, 0)
        self.assertIn("failed", body)

    def test_http_status_bad_url_returns_zero(self):
        code, _ = verify.http_status("not-a-url", 2)
        self.assertEqual(code, 0)

    def test_status_checks_env_name(self):
        real_get = verify.get_json
        try:
            verify.get_json = lambda cmd: {"servers": [{"apps": [{
                "app_name": "demo", "env_name": "production",
                "status": {"app_status": {"state": "running",
                                          "instances": [{"state": "healthy"}]}},
            }]}]}
            self.assertEqual(verify.check_status("demo", "production")[0], True)
            ok, msg = verify.check_status("demo", "staging")
            self.assertEqual(ok, False)
            self.assertIn("not found", msg)
        finally:
            verify.get_json = real_get

    def test_route_rejects_non_https(self):
        self.assertEqual(verify.main(["--route", "http://x.example.com"]), 1)


class ValidatorTests(unittest.TestCase):
    def test_skill_validates_clean(self):
        self.assertEqual(validate_skill.validate(), [])


if __name__ == "__main__":
    unittest.main()
