/**
 * Single place that describes the project this website documents.
 *
 * `scripts/scaffold_website.py` resolves the `{{...}}` tokens once; after that
 * this file is edited by hand. Everything user-visible that names the project
 * (header, footer, metadata, MCP server info, llms.txt) reads from here, so
 * re-branding the site never means grepping the components.
 *
 * Client-safe: no node imports.
 */
export const SITE = {
  /** Project name as users know it (package / crate / module / binary name). */
  name: "{{project_name}}",
  /** One line under the hero heading and in <title>. */
  tagline: "{{tagline}}",
  /** Longer description for metadata and llms.txt. */
  description: "{{description}}",
  /** GitHub repository URL, no trailing slash. */
  repoUrl: "{{repo_url}}",
  /** Who operates the site; named in the terms and privacy policy. */
  operator: "{{operator}}",
  /** Where people reach a human. Shown on /contact and in the legal pages; the form's mailto fallback. */
  contactEmail: "{{contact_email}}",
  /** Date the legal pages took effect (YYYY-MM-DD). Update it when their text changes. */
  effectiveDate: "{{effective_date}}",
  /**
   * Flip to true only after a qualified person has reviewed the legal pages against what the
   * site really does. While false, the legal pages show a "draft" notice.
   */
  legalReviewed: false,
  /**
   * Logo shown in the header and footer. The scaffolder ships a PLACEHOLDER monogram; replace
   * `public/logo.svg` (and `src/app/icon.svg`, the favicon) with the real one and set
   * `isPlaceholder` to false. See DEPLOYMENT.md, "Adding your logo".
   */
  logo: { src: "/logo.svg", alt: "{{project_name}} logo", isPlaceholder: true },
  /** Canonical site URL, no trailing slash (used for llms.txt links). */
  siteUrl: "{{site_url}}",
  /** The one command a first-time visitor types to get the project. */
  installCommand: "{{install_command}}",
  /** Fence language for the install command and code samples (sh, python, rust, go, ...). */
  language: "{{language}}",
  /** Where the markdown lives in the repository (shown as the page source). */
  docsDir: "docs",
  /** MCP server name; resource URIs are `<name>://docs/<version>/<slug>`. */
  mcpName: "{{mcp_name}}",
  /** Runtime / toolchain support shown as a badge, e.g. "Python >=3.11" or "Rust 1.80+". Empty hides it. */
  runtimeSupport: "{{runtime_support}}",
  /** Slugs used by the dedicated MCP tools; each falls back gracefully if absent. */
  slugs: {
    gettingStarted: "getting-started",
    apiReference: "api-reference",
    changelog: "changelog",
  },
  /** Home page feature cards. Replace with the project's real selling points. */
  features: [
    {
      title: "Typed and tested",
      body: "Static checks, tests and a locked toolchain are enforced in CI.",
    },
    {
      title: "Versioned documentation",
      body: "Every release has its own frozen docs at /docs/<version>/, so a link never lies.",
    },
    {
      title: "Agent-readable",
      body: "Every page is raw markdown over HTTP, and an MCP endpoint serves the same set to coding agents.",
    },
  ],
} as const;

/**
 * Markdown shown in the home page's quickstart panel. Replace the second block
 * with the project's real smallest working example; keep it to one screen.
 */
export const QUICKSTART_MD = `
\`\`\`sh
${SITE.installCommand}
\`\`\`

Then follow [Getting started](/docs/latest/${SITE.slugs.gettingStarted}).
`;
