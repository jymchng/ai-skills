#!/usr/bin/env node
/**
 * Mobile-friendliness gate. Fails (exit 1) when any page overflows a phone
 * viewport, when navigation is unreachable on a phone, or when an MCP
 * playground response widens the page. Run against a running site:
 *
 *   node scripts/check-mobile.mjs [base-url]      (default http://localhost:3000)
 *
 * One-time browser install: `npx playwright install chromium`.
 *
 * What it asserts, at 320, 375 and 414 px wide:
 *   1. <meta name="viewport"> is present.
 *   2. No page has horizontal overflow (documentElement.scrollWidth <= width),
 *      and no element pokes past the right edge outside a scroll container.
 *      Pages: home, docs overview, and every doc page of the latest version.
 *   3. The header hamburger is visible and opens a navigation drawer; on a
 *      docs page the "Browse documentation" drawer opens and lists pages.
 *   4. On the home page, sending every MCP playground preset keeps the page
 *      inside the viewport (a long JSON response must scroll inside its box,
 *      not widen the layout).
 *   5. Every doc page shows its version tag and a "Copy page" control.
 */
import { chromium } from "playwright";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const WIDTHS = [320, 375, 414];
const failures = [];
const fail = (msg) => {
  failures.push(msg);
  console.error(`FAIL ${msg}`);
};

const overflow = () => {
  const w = document.documentElement.clientWidth;
  const bad = [];
  document.querySelectorAll("body *").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.right <= w + 1) return;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const o = getComputedStyle(a).overflowX;
      if (o !== "visible") return; // contained by a scroll/clip box
    }
    bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(r.right)}`);
  });
  return { sw: document.documentElement.scrollWidth, w, bad: bad.slice(0, 4) };
};

async function docPaths() {
  const meta = await (await fetch(`${base}/api/docs`)).json();
  const version = meta.latest;
  const slugs = meta.sections.flatMap((s) => s.docs.map((d) => d.slug));
  return slugs.map((s) => (s === "index" ? `/docs/${version}` : `/docs/${version}/${s}`));
}

const browser = await chromium.launch();
try {
  const docs = await docPaths();
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({
      viewport: { width, height: 800 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    const tag = `@${width}px`;

    for (const path of ["/", ...docs]) {
      await page.goto(base + path, { waitUntil: "networkidle" });
      if ((await page.locator('meta[name="viewport"]').count()) === 0) {
        fail(`${path} ${tag}: no <meta name="viewport">`);
      }
      const o = await page.evaluate(overflow);
      if (o.sw > o.w || o.bad.length) {
        fail(`${path} ${tag}: overflow scrollWidth=${o.sw} > ${o.w} ${o.bad.join("; ")}`);
      }
      if (path.startsWith("/docs/")) {
        if ((await page.getByText(/Copy page/i).count()) === 0) {
          fail(`${path} ${tag}: no "Copy page" control`);
        }
        if ((await page.getByText(/^v\d/).count()) === 0) {
          fail(`${path} ${tag}: no version tag on the page`);
        }
      }
    }

    // Navigation reachable on a phone.
    await page.goto(base + (docs[1] ?? docs[0]), { waitUntil: "networkidle" });
    const burger = page.getByRole("button", { name: /open navigation menu/i });
    if (!(await burger.isVisible())) fail(`header hamburger not visible ${tag}`);
    else {
      await burger.click();
      if (!(await page.getByRole("navigation", { name: /mobile main/i }).isVisible())) {
        fail(`hamburger did not open the nav drawer ${tag}`);
      }
      await page.keyboard.press("Escape");
    }
    const browse = page.getByText("Browse documentation");
    if (!(await browse.isVisible())) fail(`"Browse documentation" not visible ${tag}`);
    else {
      await browse.click();
      if ((await page.getByRole("navigation", { name: /^documentation$/i }).count()) === 0) {
        fail(`docs drawer did not open ${tag}`);
      }
    }

    // MCP playground responses must not widen the page.
    await page.goto(base + "/", { waitUntil: "networkidle" });
    const presets = page.locator("#mcp button.font-mono");
    const n = await presets.count();
    for (let i = 0; i < n; i++) {
      await presets.nth(i).click();
      await page.getByText("Send request").click();
      await page.waitForTimeout(700);
      const o = await page.evaluate(overflow);
      if (o.sw > o.w) {
        fail(`MCP preset #${i} ${tag}: page widened to ${o.sw}px (> ${o.w})`);
      }
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(`\nmobile gate: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log("mobile gate: OK (no overflow, nav reachable, version tag + copy control on every doc page)");
