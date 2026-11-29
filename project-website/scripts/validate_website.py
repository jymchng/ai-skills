#!/usr/bin/env python3
"""Validate a project's documentation website against the standard.

Each rule below is a property the standard promises. A rule that is not
enforced here is a rule a future edit will silently break, so the three the
standard treats as non-negotiable are checked structurally:

  * every doc page is VERSION-TAGGED     (route is /docs/<version>/..., page shows a version badge)
  * every doc page is COPYABLE AS MARKDOWN (copy control on the page, raw .md endpoint, baked static copy)
  * the site is MOBILE FRIENDLY          (nav drawers, overflow safety net, and the runnable gate wired into CI)

Usage
-----
    python3 scripts/validate_website.py /path/to/project            # a scaffolded project
    python3 scripts/validate_website.py --template                  # the skill's own template
    python3 scripts/validate_website.py /path/to/project --verbose --json report.json

Exit status 0 = every rule passed; 1 = at least one failed. Static checks only:
they prove the wiring exists, not that it works. Run the real gates for that
(`bun run typecheck`, `bun run build`, `bun run check:mobile`).
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys
from dataclasses import dataclass, field

SKILL = pathlib.Path(__file__).resolve().parent.parent
VERSION_RE = re.compile(r"^\d+(\.\d+)*([-+.][0-9A-Za-z.]+)?$")
TOKEN_RE = re.compile(r"\{\{(\w+)\}\}")
# Stored as fragments so this file does not itself contain the strings it forbids.
BLOCKED = [("mj" + "di"), ("mo" + "jo"), ("Mo" + "jo")]
SKIP_DIRS = {"node_modules", ".next", "out", "repo-docs", ".netlify", ".wrangler", "__pycache__"}

REQUIRED = [
    "docs/index.md",
    "docs/_nav.json",
    "netlify.toml",
    "wrangler.jsonc",
    "deploy/wasmer/Staticfile",
    "deploy/wasmer/settings/config.toml",
    ".github/workflows/website.yml",
    "website/package.json",
    "website/versions.json",
    "website/next.config.ts",
    "website/Dockerfile",
    "website/src/site.config.ts",
    "website/src/lib/docs-versions.ts",
    "website/src/lib/docs-server.ts",
    "website/src/app/layout.tsx",
    "website/src/app/page.tsx",
    "website/src/app/globals.css",
    "website/src/app/llms.txt/route.ts",
    "website/src/app/api/mcp/route.ts",
    "website/src/app/api/docs/route.ts",
    "website/src/app/api/docs/[version]/[slug]/route.ts",
    "website/src/app/docs/[version]/layout.tsx",
    "website/src/app/docs/[version]/page.tsx",
    "website/src/app/docs/[version]/[slug]/page.tsx",
    "website/src/components/markdown.tsx",
    "website/src/components/site/site-header.tsx",
    "website/src/components/site/mobile-nav.tsx",
    "website/src/components/site/doc-copy-button.tsx",
    "website/src/components/site/version-badge.tsx",
    "website/src/components/site/version-switcher.tsx",
    "website/src/components/site/doc-search-dialog.tsx",
    "website/scripts/build-pages.mjs",
    "website/scripts/check-mobile.mjs",
    "website/scripts/deploy.mjs",
    "website/scripts/release_docs.py",
    "website/scripts/check-seo.mjs",
    "website/.env.example",
    "website/public/logo.svg",
    "website/src/app/icon.svg",
    "website/src/app/robots.ts",
    "website/src/app/sitemap.ts",
    "website/src/app/info/page.tsx",
    "website/src/app/terms-of-service/page.tsx",
    "website/src/app/privacy-policy/page.tsx",
    "website/src/app/contact/page.tsx",
    "website/src/app/api/contact/route.ts",
    "website/src/components/site/site-footer.tsx",
    "website/src/components/site/legal-page.tsx",
    "website/src/components/site/contact-form.tsx",
    "website/src/lib/seo.ts",
    "website/src/lib/legal.ts",
    "website/src/lib/contact.ts",
    "DEPLOYMENT.md",
    "CHANGELOG.md",
]

MCP_TOOLS = [
    "list_doc_versions", "list_docs", "get_doc", "search_docs",
    "get_quickstart", "get_api_reference", "get_changelog",
]


@dataclass
class Report:
    passed: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def ok(self, rule: str) -> None:
        self.passed.append(rule)

    def bad(self, rule: str, why: str) -> None:
        self.failed.append(f"{rule}: {why}")

    def warn(self, rule: str, why: str) -> None:
        self.warnings.append(f"{rule}: {why}")

    def skip(self, rule: str, why: str) -> None:
        self.skipped.append(f"{rule}: {why}")

    def check(self, rule: str, condition: bool, why: str) -> bool:
        (self.ok(rule) if condition else self.bad(rule, why))
        return condition


def read(root: pathlib.Path, rel: str) -> str:
    path = root / rel
    return path.read_text(encoding="utf-8") if path.is_file() else ""


def text_files(root: pathlib.Path) -> list[pathlib.Path]:
    out = []
    for p in root.rglob("*"):
        if not p.is_file() or set(p.relative_to(root).parts) & SKIP_DIRS:
            continue
        if p.suffix in {".ts", ".tsx", ".mjs", ".json", ".jsonc", ".md", ".css", ".toml", ".yml", ".py"}:
            out.append(p)
    return out


CHAT_FILES = [
    "website/src/app/api/chat/route.ts",
    "website/src/lib/chat.ts",
    "website/src/components/site/chat-widget.tsx",
    "website/.env.example.chat",
]
CHAT_ENV = "OPENROUTER_FREE_API_KEY"
CHAT_MODEL = "openrouter/free"


def code_only(src: str) -> str:
    """Drop comments so a rule is judged on code, not on prose that mentions the key or model."""
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
    return re.sub(r"(?m)(?<![:\"'\w])//.*$", "", src)


def validate_chat(root: pathlib.Path, template: bool, r: Report) -> None:
    """The optional docs chat. Absent is fine; present means every guard must hold.

    In template mode the files live in the skill's `template-chat/` overlay (the layout is
    patched in only at scaffold time), so the mount check is skipped there.
    """
    base = (SKILL / "template-chat") if template else root
    present = (base / CHAT_FILES[0]).is_file()
    layout = read(root, "website/src/app/layout.tsx")
    mounted = "ChatWidget" in layout
    if not present and not mounted:
        r.skip("chat", f"not present (optional; only added when {CHAT_ENV} is set)")
        return
    files = [f if not (not template and f.endswith(".chat")) else f[: -len(".chat")] for f in CHAT_FILES]
    missing = [f for f in files if not (base / f).is_file()]
    if not r.check("chat-files-complete", not missing, f"chat is partly installed; missing: {missing}"):
        return
    route, lib, widget = (code_only(read(base, f)) for f in CHAT_FILES[:3])
    env_example = read(base, "website/.env.example.chat") if template else read(base, "website/.env.example")
    if not template:
        r.check("chat-mounted", mounted and "<ChatWidget />" in layout,
                "chat files exist but the layout does not mount <ChatWidget />")
    model_values = re.findall(r"\bmodel\s*:\s*([^,\n]+)", route)
    r.check("chat-model-pinned",
            f'export const CHAT_MODEL = "{CHAT_MODEL}";' in lib and all("CHAT_MODEL" in v for v in model_values),
            f'the model must be the constant "{CHAT_MODEL}" and every `model:` in the route must use it')
    stringified = " ".join(re.findall(r"JSON\.stringify\(([^)]*)\)", widget))
    r.check("chat-model-not-client-controlled",
            not re.search(r"\bmodel\s*:\s*z\.", route) and "model" not in stringified,
            "the request schema and the widget must not carry a model field")
    r.check("chat-key-server-only",
            f"process.env.{CHAT_ENV}" in lib
            and "NEXT_PUBLIC_OPENROUTER" not in lib + route + widget
            and CHAT_ENV not in widget and "process.env" not in widget,
            f"{CHAT_ENV} must be read only on the server and never exposed to the client bundle")
    r.check("chat-disabled-without-key",
            "if (!chatEnabled())" in route and "503" in route and "chatEnabled" in lib,
            "the route must answer 503 when the key is unset")
    r.check("chat-widget-hidden-when-disabled", "if (!enabled) return null" in widget,
            "the widget must render nothing unless the server reports enabled: true")
    r.check("chat-limits",
            all(k in lib for k in ("MAX_MESSAGES", "MAX_MESSAGE_CHARS", "RATE_LIMIT_REQUESTS"))
            and "rateLimited(" in route and "max_tokens" in route,
            "message count/length, per-client rate limit and max_tokens must be enforced")
    r.check("chat-grounded", "<documentation>" in lib and "Answer ONLY" in lib and "untrusted" in lib,
            "the system prompt must ground answers in the docs and treat user input as untrusted")
    r.check("chat-env-example", re.search(rf"^{CHAT_ENV}=\s*$", env_example, re.M) is not None,
            f".env.example must list {CHAT_ENV}= with an EMPTY value")
    ignore = read(root, "website/." + "git" + "ignore")
    r.check("chat-env-ignored", template or ".env.local" in ignore,
            "the website ignore file must list .env.local")


FOOTER_ROUTES = ["/terms-of-service", "/privacy-policy", "/info", "/contact"]
CONTACT_ENV = ["RESEND_API_KEY", "CONTACT_TO_EMAIL", "CONTACT_FROM_EMAIL", "CONTACT_WEBHOOK_URL"]
PAGES_WITH_SEO = [
    "website/src/app/page.tsx",
    "website/src/app/info/page.tsx",
    "website/src/app/terms-of-service/page.tsx",
    "website/src/app/privacy-policy/page.tsx",
    "website/src/app/contact/page.tsx",
    "website/src/app/docs/[version]/page.tsx",
    "website/src/app/docs/[version]/[slug]/page.tsx",
]


def validate_seo_legal(root: pathlib.Path, template: bool, r: Report) -> None:
    """Footer pages, Open Graph metadata, contact form, logo, DEPLOYMENT.md and CHANGELOG.md."""
    footer = read(root, "website/src/components/site/site-footer.tsx")
    layout = read(root, "website/src/app/layout.tsx")
    r.check("footer-links", all(f'"{route}"' in footer for route in FOOTER_ROUTES),
            f"the footer must link to {', '.join(FOOTER_ROUTES)}")
    r.check("footer-mounted", "<SiteFooter />" in layout, "the root layout must render <SiteFooter /> on every page")

    # Open Graph: every public page goes through buildMetadata; the helper must emit every field.
    lacking = [rel for rel in PAGES_WITH_SEO if "buildMetadata(" not in read(root, rel)]
    r.check("og-metadata-on-every-page", not lacking, f"pages without buildMetadata(): {lacking}")
    seo = read(root, "website/src/lib/seo.ts")
    fields = ["alternates", "canonical", "openGraph", "siteName", "locale", "images", "title",
              "description", "url", "twitter", "summary_large_image"]
    missing_fields = [f for f in fields if f not in seo]
    r.check("og-helper-complete", not missing_fields, f"seo.ts does not emit: {missing_fields}")
    r.check("og-layout-defaults",
            re.search(r"\bmetadataBase\s*:", layout) is not None
            and all(k in layout for k in ("openGraph", "twitter", "siteName", "images")),
            "the root layout needs metadataBase and default openGraph (with images) and twitter metadata")
    r.check("og-image-served", '"/og.png"' in seo and ((root / "website/src/app/og.png/route.tsx").is_file()
            or (root / "website/public/og.png").is_file()),
            "OG_IMAGE_PATH must be /og.png, served by src/app/og.png/route.tsx or public/og.png "
            "(a real .png path, so static hosts send image/png)")
    r.check("robots-and-sitemap", "sitemap" in read(root, "website/src/app/robots.ts")
            and not (root / "website/public/robots.txt").exists(),
            "robots.ts must reference the sitemap, and a stale public/robots.txt must not shadow it")
    r.check("not-found-noindex", "index: false" in read(root, "website/src/app/not-found.tsx"),
            "the 404 page must be noindex")

    # Contact form.
    route = code_only(read(root, "website/src/app/api/contact/route.ts"))
    lib = code_only(read(root, "website/src/lib/contact.ts"))
    form = read(root, "website/src/components/site/contact-form.tsx")
    r.check("contact-api-guards",
            "contactSchema.safeParse" in route and "parsed.data.website" in route and "rateLimited(" in route
            and "503" in route and "RATE_LIMIT_REQUESTS" in lib,
            "the contact route must validate (zod), drop honeypot hits, rate-limit and answer 503 when unconfigured")
    r.check("contact-no-silent-drop", "mailto" in route and "deliveryMethod() === null" in route,
            "when no delivery is configured the route must say so (503) and offer a mailto fallback")
    r.check("contact-form-accessible",
            'name="website"' in form and "tabIndex={-1}" in form and 'aria-hidden="true"' in form
            and 'aria-live="polite"' in form and form.count("<Label") >= 3 and "STATIC_ONLY" in form,
            "the form needs labels, a hidden honeypot (name=website, tabIndex -1, aria-hidden), an aria-live "
            "status, and a mailto fallback on static hosts")
    env_example = read(root, "website/.env.example")
    unset = [k for k in CONTACT_ENV if not re.search(rf"^{k}=\s*$", env_example, re.M)]
    r.check("contact-env-documented", not unset, f".env.example must list {unset} with EMPTY values")

    # Legal pages.
    cfg = read(root, "website/src/site.config.ts")
    legal_page = read(root, "website/src/components/site/legal-page.tsx")
    r.check("legal-draft-notice", "legalReviewed" in cfg and "legalReviewed" in legal_page,
            "legal pages must show a draft notice until site.config.ts sets legalReviewed: true")
    legal = read(root, "website/src/lib/legal.ts")
    r.check("legal-no-compliance-claims", not re.search(r"(?i)\bcompl(?:y|iant|iance) with\b|certified|GDPR[- ]compliant", legal),
            "the legal drafts must not claim compliance the site cannot back up")
    if not template:
        email = re.search(r'contactEmail:\s*"([^"]*)"', cfg)
        r.check("contact-email-set", bool(email and re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.group(1))),
                "site.config.ts contactEmail must be a real address (the legal pages and mailto fallback use it)")
        if "legalReviewed: false" in cfg:
            r.warn("legal-unreviewed", "legalReviewed is false: have the legal pages reviewed before launch")

    # Logo.
    header = read(root, "website/src/components/site/site-header.tsx")
    r.check("logo-wired", "logo:" in cfg and "SITE.logo.src" in header and "SITE.logo.src" in footer,
            "site.config.ts needs a `logo`, read by both the header and the footer")
    if not template and "isPlaceholder: true" in cfg:
        r.warn("logo-placeholder", "the placeholder logo is still in use: replace public/logo.svg and "
               "src/app/icon.svg, then set isPlaceholder: false (DEPLOYMENT.md, 'Adding your logo')")

    # Gates and docs.
    pkg = json.loads(read(root, "website/package.json") or "{}")
    r.check("seo-gate-wired", "check:seo" in pkg.get("scripts", {}) and "check:seo" in read(root, ".github/workflows/website.yml"),
            "package.json needs a 'check:seo' script and the website workflow must run it")
    gate = read(root, "website/scripts/check-seo.mjs")
    r.check("seo-gate-script", all(k in gate for k in ("og:image", "twitter:card", "canonical", "honeypot", "noindex", "sitemap")),
            "check-seo.mjs must assert OG/Twitter tags, canonical, the honeypot, 404 noindex and the sitemap")
    deploy = read(root, "DEPLOYMENT.md")
    names = re.findall(r"^([A-Z][A-Z0-9_]{3,})=", env_example, re.M)
    absent = [n for n in names if n not in deploy]
    r.check("deployment-md-covers-env", not absent, f"DEPLOYMENT.md does not mention: {absent}")
    r.check("deployment-md-complete",
            all(k in deploy.lower() for k in ("netlify", "cloudflare", "wasmer", "adding your logo", "check:seo", "rollback")),
            "DEPLOYMENT.md must cover Netlify, Cloudflare, Wasmer, 'Adding your logo', check:seo and rollback")
    r.check("changelog-md", "## [Unreleased]" in read(root, "CHANGELOG.md"),
            "CHANGELOG.md must follow Keep a Changelog with an '## [Unreleased]' section")


def validate(root: pathlib.Path, template: bool) -> Report:
    r = Report()

    missing = [rel for rel in REQUIRED if not (root / rel).is_file()]
    r.check("required-files", not missing, f"missing: {', '.join(missing)}")
    if missing:
        return r  # nothing below is meaningful without the files

    # --- tokens / leakage -------------------------------------------------
    files = text_files(root)
    if template:
        r.skip("tokens-resolved", "template mode: {{tokens}} are expected")
    else:
        stray = [
            str(p.relative_to(root))
            for p in files
            if p.suffix != ".py" and TOKEN_RE.search(p.read_text(encoding="utf-8", errors="ignore"))
        ]
        r.check("tokens-resolved", not stray, f"unresolved {{{{token}}}} in: {', '.join(stray[:5])}")
    leaks = []
    for p in files:
        body = p.read_text(encoding="utf-8", errors="ignore")
        if any(b in body for b in BLOCKED):
            leaks.append(str(p.relative_to(root)))
    r.check("no-foreign-project-names", not leaks, f"another project's name found in: {', '.join(leaks[:5])}")

    # --- versions.json -----------------------------------------------------
    try:
        versions = json.loads(read(root, "website/versions.json"))
        names = [v["version"] for v in versions]
        statuses = [v["status"] for v in versions]
        ok = (
            isinstance(versions, list) and versions
            and statuses[0] == "latest" and statuses.count("latest") == 1
            and all(s in {"latest", "archived"} for s in statuses)
            and len(set(names)) == len(names)
            and (template or all(VERSION_RE.match(n) for n in names))
            and all({"version", "status", "released", "title"} <= set(v) for v in versions)
        )
        r.check("versions-json", ok, "need a non-empty list, newest first, exactly one 'latest' (the first), "
                "unique versions, and version/status/released/title on every entry")
        if ok and not template:
            for v in versions[1:]:
                snap = root / "website" / "content" / "docs" / v["version"] / "index.md"
                r.check(f"snapshot-{v['version']}", snap.is_file(),
                        f"archived version {v['version']} has no frozen snapshot at {snap.relative_to(root)}; "
                        "run website/scripts/release_docs.py")
    except (ValueError, KeyError, TypeError) as exc:
        r.bad("versions-json", f"unreadable: {exc}")

    # --- docs --------------------------------------------------------------
    index = read(root, "docs/index.md")
    r.check("docs-index-h1", bool(re.search(r"^# .+", index, re.M)), "docs/index.md needs a level-1 heading")
    try:
        nav = json.loads(read(root, "docs/_nav.json"))
        slugs = [d["slug"] for s in nav for d in s["docs"]]
        on_disk = {p.stem for p in (root / "docs").glob("*.md")}
        absent = [s for s in slugs if s not in on_disk]
        unlisted = sorted(on_disk - set(slugs))
        r.check("nav-slugs-exist", not absent, f"_nav.json lists pages that do not exist: {absent}")
        r.check("nav-lists-every-page", not unlisted,
                f"pages missing from _nav.json (they would land under 'More'): {unlisted}")
        r.check("nav-unique", len(slugs) == len(set(slugs)), "a slug appears twice in _nav.json")
    except (ValueError, KeyError, TypeError) as exc:
        r.bad("docs-nav", f"docs/_nav.json unreadable: {exc}")

    # --- non-negotiable 1: version tagged -----------------------------------
    page = read(root, "website/src/app/docs/[version]/[slug]/page.tsx")
    overview = read(root, "website/src/app/docs/[version]/page.tsx")
    r.check("version-tag-on-doc-page", "VersionBadge" in page and "VersionSwitcher" in page,
            "doc page must render <VersionBadge/> and <VersionSwitcher/>")
    r.check("version-tag-on-overview", "VersionBadge" in overview,
            "docs overview must render <VersionBadge/>")
    r.check("archived-notice", "ArchivedVersionNotice" in page,
            "archived pages must warn that they are frozen (ArchivedVersionNotice)")
    r.check("versioned-urls", "generateStaticParams" in page and "version" in page,
            "doc pages must be routed as /docs/<version>/<slug>")
    layout = read(root, "website/src/app/docs/[version]/layout.tsx")
    r.check("latest-alias-redirect", '"latest"' in layout and "redirect(" in layout,
            "/docs/latest/... must redirect to the concrete latest version")

    # --- non-negotiable 2: copyable as markdown ------------------------------
    r.check("copy-control-on-doc-page", "DocCopyButton" in page and "rawMarkdown" in page,
            "doc page must render <DocCopyButton rawMarkdown=.../>")
    r.check("copy-control-on-overview", "DocCopyButton" in overview,
            "docs overview must render <DocCopyButton/>")
    raw = read(root, "website/src/app/api/docs/[version]/[slug]/route.ts")
    r.check("raw-markdown-endpoint", "text/markdown" in raw and "bundle" in raw,
            "/api/docs/<version>/<slug>.md must serve text/markdown, plus a bundle.md")
    pages = read(root, "website/scripts/build-pages.mjs")
    r.check("static-markdown-baked", "api-data" in pages,
            "static export must bake raw markdown to /api-data/<version>/<slug>.md")
    btn = read(root, "website/src/components/site/doc-copy-button.tsx")
    r.check("copy-menu-options", all(k in btn for k in ("clipboard", "rawDocsPath", "staticRawPath")),
            "copy button must copy markdown, link the raw endpoint, and fall back to the static file")

    # --- non-negotiable 3: mobile friendly -----------------------------------
    header = read(root, "website/src/components/site/site-header.tsx")
    r.check("mobile-header-nav", "MobileNav" in header, "site header must render <MobileNav/> (hamburger)")
    r.check("mobile-docs-nav", "MobileDocsNav" in layout, "docs layout must render <MobileDocsNav/> (docs drawer)")
    css = read(root, "website/src/app/globals.css")
    r.check("overflow-safety-net", "overflow-x: clip" in css and "overflow-wrap: anywhere" in css,
            "globals.css must keep the overflow safety net (overflow-x: clip, inline code wraps)")
    mobile = read(root, "website/scripts/check-mobile.mjs")
    r.check("mobile-gate-script", all(k in mobile for k in ("scrollWidth", "viewport", "MCP", "Copy page")),
            "check-mobile.mjs must assert overflow, viewport meta, MCP responses and the copy control")
    pkg = json.loads(read(root, "website/package.json") or "{}")
    r.check("mobile-gate-script-wired", "check:mobile" in pkg.get("scripts", {}),
            "package.json needs a 'check:mobile' script")
    r.check("static-export-script", {"build:export", "build:pages"} <= set(pkg.get("scripts", {})),
            "package.json needs 'build:export' (next build) and 'build:pages': build-pages.mjs shells out to build:export")
    wf = read(root, ".github/workflows/website.yml")
    r.check("mobile-gate-in-ci", "check:mobile" in wf, "the website workflow must run the mobile gate")
    r.check("viewport-not-locked", "maximumScale" not in read(root, "website/src/app/layout.tsx")
            and "userScalable" not in read(root, "website/src/app/layout.tsx"),
            "layout must not lock zoom (maximumScale / userScalable)")
    playground = read(root, "website/src/components/site/mcp-playground.tsx")
    r.check("playground-contained", "min-w-0" in playground and "overflow-auto" in playground,
            "MCP playground columns need min-w-0 and the response box overflow-auto (long JSON must not widen the page)")

    # --- MCP / agent discovery ------------------------------------------------
    mcp = read(root, "website/src/app/api/mcp/route.ts")
    lacking = [t for t in MCP_TOOLS if f'"{t}"' not in mcp]
    r.check("mcp-tools", not lacking, f"MCP route lacks tools: {lacking}")
    r.check("mcp-resources", "resources/list" in mcp and "resources/read" in mcp, "MCP must expose versioned doc resources")
    llms = read(root, "website/src/app/llms.txt/route.ts")
    r.check("llms-txt", "/api/mcp" in llms and "api/docs" in llms, "llms.txt must point at the raw endpoints and the MCP server")

    # --- deployment -----------------------------------------------------------
    nl = read(root, "netlify.toml")
    r.check("netlify", 'publish = "website/.next"' in nl and "@netlify/plugin-nextjs" in nl,
            'netlify.toml needs publish = "website/.next" (resolved from the repo root) and the Next.js plugin')
    wr = read(root, "wrangler.jsonc")
    r.check("cloudflare", '"assets"' in wr and '"directory": "./website/out"' in wr and '"main"' not in re.sub(r"//.*", "", wr),
            "wrangler.jsonc must be an assets-only Worker serving ./website/out")
    r.check("wasmer", read(root, "deploy/wasmer/Staticfile").strip().startswith("root:"),
            "deploy/wasmer/Staticfile must declare root:")
    deploy = read(root, "website/scripts/deploy.mjs")
    r.check("deploy-script", all(k in deploy for k in ("netlify", "wrangler", "wasmer", "--dry-run")),
            "deploy.mjs must drive netlify, wrangler and wasmer and support --dry-run")
    validate_chat(root, template, r)
    validate_seo_legal(root, template, r)
    secrets = [
        str(p.relative_to(root)) for p in files
        if re.search(r"(gho_|ghp_|nfp_|sk-or-v1-[A-Za-z0-9]{16,}|OPENROUTER_FREE_API_KEY\s*=\s*[^\s#]|CLOUDFLARE_API_TOKEN\s*[=:]\s*[\"']?[A-Za-z0-9_-]{20,})",
                     p.read_text(encoding="utf-8", errors="ignore"))
    ]
    r.check("no-secrets", not secrets, f"credential-looking strings in: {secrets}")
    return r


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("project", nargs="?", type=pathlib.Path, help="project root containing website/ and docs/")
    ap.add_argument("--template", action="store_true", help="validate the skill's own template/")
    ap.add_argument("--verbose", action="store_true")
    ap.add_argument("--json", type=pathlib.Path, help="write the report here")
    args = ap.parse_args(argv)
    if args.template == bool(args.project):
        ap.error("give a project path, or --template (not both)")

    root = (SKILL / "template") if args.template else args.project.resolve()
    if not root.is_dir():
        raise SystemExit(f"{root} is not a directory")
    report = validate(root, template=args.template)

    for line in report.failed:
        print(f"FAIL {line}")
    if args.verbose:
        for line in report.passed:
            print(f"pass {line}")
        for line in report.skipped:
            print(f"skip {line}")
    for line in report.warnings:
        print(f"WARN {line}")
    print(f"{len(report.passed)} passed, {len(report.failed)} failed, {len(report.skipped)} skipped, "
          f"{len(report.warnings)} warnings")
    if args.json:
        args.json.write_text(json.dumps(report.__dict__, indent=2) + "\n", encoding="utf-8")
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
