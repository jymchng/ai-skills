# Deployment

How to take this application from a clean checkout to a running production site. It is
written for a person or for another agent: every command below exists in `package.json`
or in a checked-in file, and anything that could not be verified is marked
**(unverified)**.

## 1. Prerequisites

- Node.js `>=22.12.0` and pnpm `>=11.0.0` (`packageManager: pnpm@11.15.0`). Use pnpm only.
- A PostgreSQL 15+ database reachable from the host, with a connection string.
- A host. The repository ships a GitHub Actions workflow for Vercel
  (`.github/workflows/deploy.yml`). `next.config.ts` sets `output: "standalone"`, so a
  Node server or container also works.
- A domain name whose DNS you control, and HTTPS (Vercel provides it automatically; on
  your own host terminate TLS at a reverse proxy such as Caddy or nginx).
- Optional: a Stripe account (billing), OAuth app credentials (social sign-in), a Sentry
  project (errors), an incoming-webhook URL (contact form delivery).

## 2. Environment variables

Source of truth: `.env.example`, validated by `src/lib/env.ts` at boot. A missing required
value stops the app on start. Never put a secret in a `NEXT_PUBLIC_` variable: those are
compiled into the browser bundle.

Where to set them: Vercel, Project Settings, Environment Variables. Docker/VPS: the
container or systemd environment, or an env file that is not committed. GitHub Actions
secrets (`DATABASE_URL`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`) and the
variable `NEXT_PUBLIC_APP_URL` are what `deploy.yml` reads.

| Variable                                                                                       | Required    | Secret                 | Purpose                                                                                           |
| ---------------------------------------------------------------------------------------------- | ----------- | ---------------------- | ------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                                                     | yes         | no                     | `production` in production (hosts usually set it).                                                |
| `NEXT_PUBLIC_APP_URL`                                                                          | yes         | no                     | Public origin with `https://`, no trailing slash. Used for canonical URLs, sitemap, Open Graph.   |
| `DATABASE_URL`                                                                                 | yes         | yes                    | PostgreSQL connection string (add `?sslmode=require` for managed databases).                      |
| `TEST_DATABASE_URL`                                                                            | no          | yes                    | Test suite database only. Never set in production.                                                |
| `BETTER_AUTH_SECRET`                                                                           | yes         | yes                    | 32+ random characters: `openssl rand -base64 32`. Rotating it signs everyone out.                 |
| `BETTER_AUTH_URL`                                                                              | yes         | no                     | Must equal the public origin, same as `NEXT_PUBLIC_APP_URL`.                                      |
| `STRIPE_SECRET_KEY`                                                                            | for billing | yes                    | Stripe API key. Blank disables billing.                                                           |
| `STRIPE_WEBHOOK_SECRET`                                                                        | for billing | yes                    | Signing secret of the webhook endpoint (section 6).                                               |
| `STRIPE_PRICE_PRO`                                                                             | for billing | no                     | Stripe price id of the Pro plan.                                                                  |
| `STRIPE_PRICE_ENTERPRISE`                                                                      | for billing | no                     | Stripe price id of the Enterprise plan.                                                           |
| `CONTACT_WEBHOOK_URL`                                                                          | recommended | yes                    | Contact-form messages are POSTed here as JSON. Blank means the form only offers a `mailto:` link. |
| `SENTRY_DSN`                                                                                   | no          | yes                    | Server error reporting. Blank disables it.                                                        |
| `SENTRY_AUTH_TOKEN`                                                                            | no          | yes                    | Source-map upload at build time.                                                                  |
| `SENTRY_ORG`                                                                                   | no          | no                     | Sentry organisation slug.                                                                         |
| `SENTRY_PROJECT`                                                                               | no          | no                     | Sentry project slug.                                                                              |
| `SENTRY_RELEASE`                                                                               | no          | no                     | Release label attached to reports.                                                                |
| `SENTRY_TRACES_SAMPLE_RATE`                                                                    | no          | no                     | Server trace sampling, 0 to 1 (default 0.1).                                                      |
| `NEXT_PUBLIC_SENTRY_DSN`                                                                       | no          | no                     | Browser error reporting (a DSN is not secret).                                                    |
| `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`                                                        | no          | no                     | Browser trace sampling.                                                                           |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                                     | optional    | secret is yes          | Enables Google sign-in when both are set.                                                         |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`                                                     | optional    | secret is yes          | GitHub sign-in.                                                                                   |
| `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET`                                                     | optional    | secret is yes          | GitLab sign-in.                                                                                   |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`                        | optional    | secret is yes          | Microsoft / Entra ID (tenant defaults to `common`).                                               |
| `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | optional    | secret and key are yes | Sign in with Apple.                                                                               |
| `FACEBOOK_CLIENT_ID`, `FACEBOOK_CLIENT_SECRET`                                                 | optional    | secret is yes          | Facebook sign-in.                                                                                 |
| `TWITTER_CLIENT_ID`, `TWITTER_CLIENT_SECRET`                                                   | optional    | secret is yes          | Twitter/X sign-in.                                                                                |
| `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`                                                 | optional    | secret is yes          | LinkedIn sign-in.                                                                                 |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`                                                   | optional    | secret is yes          | Discord sign-in.                                                                                  |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`                                                       | optional    | secret is yes          | Slack sign-in.                                                                                    |
| `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`                                                     | optional    | secret is yes          | Twitch sign-in.                                                                                   |
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`                                                     | optional    | secret is yes          | Reddit sign-in.                                                                                   |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`                                                   | optional    | secret is yes          | Spotify sign-in.                                                                                  |
| `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`                                                     | optional    | secret is yes          | Notion sign-in.                                                                                   |
| `DROPBOX_CLIENT_ID`, `DROPBOX_CLIENT_SECRET`                                                   | optional    | secret is yes          | Dropbox sign-in.                                                                                  |
| `ATLASSIAN_CLIENT_ID`, `ATLASSIAN_CLIENT_SECRET`                                               | optional    | secret is yes          | Atlassian sign-in.                                                                                |
| `SKIP_ENV_VALIDATION`                                                                          | no          | no                     | Test/CI escape hatch. Never set in production.                                                    |

Set every variable on the host **before** deploying code that reads it.

## 3. Database

1. Provision PostgreSQL 15+ (managed service, or `docker compose up -d db` for local use
   only: `docker-compose.yml` runs a development database, not production).
2. Put its URL in `DATABASE_URL`.
3. Apply migrations as a release step, before the new code receives traffic:

   ```bash
   pnpm install --frozen-lockfile
   DATABASE_URL="postgresql://..." pnpm db:migrate
   ```

   `deploy.yml` does this in its `migrate` job (guarded by a concurrency lock).

4. Do not run `pnpm db:seed` or `pnpm db:push` against production.

## 4. Build and start

```bash
pnpm install --frozen-lockfile
pnpm build        # next build (standalone output)
pnpm start        # next start, listens on PORT (default 3000)
```

For a standalone Node deployment, `pnpm build` also emits `.next/standalone`. Copy
`.next/standalone`, `.next/static` and `public/` together; omitting `.next/static` gives
pages with no CSS or JavaScript. Run `node server.js` from the standalone directory.
**(unverified: no Dockerfile or standalone run script is checked in; it was not run.)**

## 5. Deploy routes

### GitHub Actions to Vercel (checked in)

`.github/workflows/deploy.yml` runs on a `v*.*.*` tag, or by hand from the Actions tab
with the input `deploy`. Jobs: `preflight` (typecheck and tests against a Postgres
service), `migrate` (`pnpm db:migrate`), then deploy and smoke test. Configure the
`production` GitHub environment with required reviewers, then add:

- secrets: `DATABASE_URL`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`
- variable: `NEXT_PUBLIC_APP_URL`

Runtime variables from section 2 live in the Vercel project, not in the workflow.

```bash
git tag v0.1.0 && git push origin v0.1.0
```

### Docker or VPS

The repository ships `docker-compose.yml` for the local database only. There is **no
application Dockerfile**; if you need one, build from the standalone output described in
section 4 and pass the section 2 variables at runtime. **(unverified)** Run
`pnpm db:migrate` as a one-off step before starting the new container.

## 6. External callbacks

- **OAuth redirect URI** for each enabled provider:
  `${BETTER_AUTH_URL}/api/auth/callback/<provider>` (for example
  `https://example.com/api/auth/callback/github`). Register the production URL in each
  provider's console.
- **Stripe webhook**: in the Stripe dashboard add the endpoint
  `https://<your-domain>/api/stripe/webhook`, select the subscription and checkout events
  the handler in `src/server/billing/webhook.ts` processes, and copy its signing secret
  into `STRIPE_WEBHOOK_SECRET`. Create the products and put their price ids in
  `STRIPE_PRICE_PRO` and `STRIPE_PRICE_ENTERPRISE`.
- **Contact form**: create an incoming webhook (Slack, Discord, Zapier, your own endpoint)
  and set `CONTACT_WEBHOOK_URL`. The form POSTs JSON `{ name, email, message, receivedAt }`.

## 7. Domain and TLS

Point DNS at the host (Vercel: add the domain in Project Settings and follow the DNS
records it shows). Set `NEXT_PUBLIC_APP_URL` and `BETTER_AUTH_URL` to the final
`https://` origin, redeploy, then confirm the certificate is valid. On your own host,
terminate TLS at the reverse proxy and forward `X-Forwarded-For` (the contact rate
limiter keys on it).

## 8. Replace the placeholder logo

The template ships a monogram placeholder. Before launch:

1. Replace `public/logo.svg` with your logo (SVG preferred; or a PNG of at least 512x512,
   then change the extension in step 3). Keep it roughly square; it renders at 32px in the
   header and 20px in the footer.
2. Replace `src/app/icon.svg` (the favicon). Next also accepts `src/app/favicon.ico` or
   `src/app/icon.png` (at least 32x32; 512x512 recommended).
3. In `src/lib/site-config.ts` set `logo.src`, update `logo.alt`, and flip
   `logo.isPlaceholder` to `false`.
4. Update the tile in `src/lib/og-image.tsx` (it draws the monogram for
   `src/app/opengraph-image.tsx`). Alternatively, replace `opengraph-image.tsx` with a
   static `opengraph-image.png` of 1200x630.
5. Also edit `appName`, `operatorName`, `contactEmail`, `effectiveDate` and, after counsel
   has reviewed the terms and privacy policy, set `legalReviewed` to `true`.
6. Run `pnpm test` and `pnpm build`, then check section 9.

## 9. First-deploy verification

Replace `$URL` with your origin.

```bash
curl -fsS $URL/api/health                       # {"status":"ok"}
for p in / /terms-of-service /privacy-policy /info /contact; do
  curl -fsS -o /dev/null -w "%{http_code} $p\n" $URL$p
done                                             # all 200
curl -fsS $URL/contact | grep -o '<meta property="og:[a-z:]*"' | sort -u
                                                 # og:title, og:description, og:url, og:image, ...
curl -fsS $URL/contact | grep -o '<meta name="twitter:card"[^>]*>'
curl -fsS -o /dev/null -w "%{http_code} %{content_type}\n" $URL/opengraph-image
                                                 # 200 image/png
curl -fsS $URL/robots.txt; curl -fsS $URL/sitemap.xml
curl -fsS -o /dev/null -w "%{http_code}\n" $URL/logo.svg
```

Then by hand: sign up and sign in; open the dashboard; submit the contact form (a
message arrives at the webhook); complete a Stripe test checkout and confirm the
webhook returns 2xx in the Stripe dashboard.

## 10. Rollback

- **Code**: Vercel, promote the previous deployment (Deployments, Promote to Production),
  or redeploy the previous tag. Self-hosted: restart the previous build or image.
- **Database**: migrations are forward-only (`src/db/migrations/`). Write migrations that
  stay compatible with the previous release so a code rollback does not need a schema
  rollback; for a destructive mistake restore from a database backup.
- Record the rollback in `CHANGELOG.md`.

## 11. Troubleshooting

| Symptom                                                | Likely cause                                                            | Fix                                                                                |
| ------------------------------------------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| App exits at boot with "Invalid environment variables" | Missing or malformed variable                                           | Compare host settings with `.env.example`; the log names the field.                |
| Pages have no CSS or JS (standalone)                   | `.next/static` or `public/` not copied                                  | Copy both next to `server.js`.                                                     |
| Sign-in loops or "invalid origin"                      | `BETTER_AUTH_URL` or `NEXT_PUBLIC_APP_URL` differs from the real origin | Set both to the exact `https://` origin and redeploy.                              |
| OAuth `redirect_uri_mismatch`                          | Callback URL not registered                                             | Register `${BETTER_AUTH_URL}/api/auth/callback/<provider>`.                        |
| Stripe webhook returns 400/503                         | Wrong `STRIPE_WEBHOOK_SECRET` or billing not configured                 | Copy the secret of this endpoint; set `STRIPE_SECRET_KEY`.                         |
| Contact form only shows an email link                  | `CONTACT_WEBHOOK_URL` unset                                             | Set it and redeploy.                                                               |
| Contact form says too many messages                    | In-memory limiter (5 per 10 minutes per IP)                             | Wait, or move to the shared limiter in `references/rate-limiting.md` of the skill. |
| Link previews show no image                            | `NEXT_PUBLIC_APP_URL` wrong or `/opengraph-image` not 200               | Fix the URL; re-scrape in the platform's debugger (caches are sticky).             |
| Placeholder logo still shows                           | Steps in section 8 not completed                                        | Replace files and flip `isPlaceholder`.                                            |
| `pnpm db:migrate` cannot connect                       | Firewall or SSL                                                         | Allow the runner's IP; add `?sslmode=require`.                                     |
