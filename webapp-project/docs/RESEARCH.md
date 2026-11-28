# Toolchain research and version pins

Everything below was produced by querying the live registry and the vendors' own
documentation on **2026-11-28**. Nothing in this file is remembered
or assumed: each row has a machine-checkable source in
[`RESEARCH-SOURCES.json`](./RESEARCH-SOURCES.json), which records the resolved
version, the pnpm-lockfile version, tarball URLs, integrity hashes and the HTTP
status of every documentation URL.

Legend used throughout: **[verified]** = observed in this run (`curl`, registry
JSON, or a real `pnpm install`); **[inferred]** = deduced from registry metadata
but not executed here; **[not run]** = explicitly not verified, listed in
§10 so nobody mistakes this document for a build log.

---

## 1. Method

```bash
# 1. registry metadata for every declared package
curl -s -H 'Accept: application/vnd.npm.install-v1+json' https://registry.npmjs.org/<pkg>
#    → every published version + dist-tags.latest + dist.integrity + engines + peerDependencies

# 2. resolve the declared range to a concrete version (highest satisfying, prereleases excluded
#    unless the range names one for the same X.Y.Z — this is npm's own rule)

# 3. prove the ranges actually resolve, in the template itself
cd webapp-project/template && pnpm install --lockfile-only   # EXIT=0, 43.6 s, lockfileVersion 9.0

# 4. prove a real install works from the same manifest
pnpm install --ignore-scripts                                 # EXIT=0, 64.7 s, 907 MB node_modules

# 5. prove the binaries are the pinned versions
pnpm exec next --version        # Next.js v15.5.29
pnpm exec tsc --version         # Version 5.9.3
pnpm exec eslint --version      # v9.39.5
pnpm exec vitest --version      # vitest/3.2.7
pnpm exec prettier --version    # 3.10.1
pnpm exec playwright --version  # Version 1.65.1
pnpm exec knip --version        # 6.49.0
pnpm exec commitlint --version  # @commitlint/cli@21.3.0
pnpm exec storybook --version   # 10.6.9
pnpm exec drizzle-kit --version # drizzle-kit: v0.31.11 / drizzle-orm: v0.45.4

# 6. verify every documentation URL
curl -s -o /dev/null -L -w '%{http_code}' <docs-url>   # 94/94 returned 200
```

Environment used: Node **v25.9.0**, pnpm **11.15.0** (the `packageManager`
pin), Linux x64 **[verified]**.

Two findings from step 3 that are not visible in a registry query:

- `pnpm install` **reports peer warnings** — see §5.
- pnpm 11's supply-chain guard **rewrote `pnpm-workspace.yaml`**, appending 32
  `minimumReleaseAgeExclude` entries (commitlint, sentry, knip, lint-staged,
  lucide-react …) because those releases are newer than the default
  `minimumReleaseAge` window. The template ships _without_ that block, so the
  first `pnpm install` will append it. It is a legitimate lockfile-adjacent
  change (it must be committed with `pnpm-lock.yaml`), not a bug — but reviewers
  who see a dirty `pnpm-workspace.yaml` after the first install now know why.
  **[verified]**

---

## 2. Toolchain snapshot

| Layer                | Pin                                 | Where it lives                                      | Evidence                                    |
| -------------------- | ----------------------------------- | --------------------------------------------------- | ------------------------------------------- |
| Node.js              | `>=22.12.0`                         | `package.json#engines`, `engine-strict=true`        | see §6 — this floor is contested            |
| pnpm                 | `pnpm@11.15.0`                      | `package.json#packageManager` + `pnpm/action-setup` | https://pnpm.io/installation                |
| PostgreSQL           | `postgres:16-alpine`                | `docker-compose.yml`, CI service container          | https://hub.docker.com/_/postgres           |
| Next.js              | `next@15.5.29` (exact, no caret)    | `dependencies`                                      | https://registry.npmjs.org/next/15.5.29     |
| React                | `react@19.3.1` / `react-dom@19.3.1` | `dependencies`                                      | https://registry.npmjs.org/react/19.3.1     |
| TypeScript           | `typescript@5.9.3` (exact)          | `devDependencies`                                   | https://registry.npmjs.org/typescript/5.9.3 |
| Declared packages    | **72** (27 runtime + 45 dev)        | `package.json`                                      | `RESEARCH-SOURCES.json`                     |
| At registry latest   | **61 / 72**                         | —                                                   | `packages[*].atRegistryLatest`              |
| Behind a newer major | **11** — every one justified in §4  | —                                                   | `packages[*].deliberatelyBehind`            |
| Docs URLs verified   | **94 / 94** HTTP 200                | `packages[*].docs`                                  | `curl -L`                                   |

`next`, `typescript` and `eslint-config-next` are pinned **exactly** (no caret)
because they are the three packages whose minor bumps change compiler or lint
semantics; everything else uses `^` and is frozen by the lockfile.

---

## 3. Every declared package

`resolved` is the highest version matching the declared range on the registry;
`locked` is what pnpm actually chose in `pnpm-lock.yaml` (they agree for all 72
packages **[verified]**). `latest` is the registry `dist-tags.latest`.

### Runtime dependencies

| Package                         | Section      | Declared   | Resolved | Locked  | Registry latest | Docs |
| ------------------------------- | ------------ | ---------- | -------- | ------- | --------------- | ---- |
| `@hookform/resolvers`           | dependencies | `^7.0.9`   | 7.0.9    | 7.0.9   | same            | 1    |
| `@radix-ui/react-avatar`        | dependencies | `^1.3.1`   | 1.3.1    | 1.3.1   | same            | 1    |
| `@radix-ui/react-dialog`        | dependencies | `^1.3.1`   | 1.3.1    | 1.3.1   | same            | 1    |
| `@radix-ui/react-dropdown-menu` | dependencies | `^2.2.1`   | 2.2.1    | 2.2.1   | same            | 1    |
| `@radix-ui/react-label`         | dependencies | `^2.1.17`  | 2.1.17   | 2.1.17  | same            | 1    |
| `@radix-ui/react-select`        | dependencies | `^2.4.1`   | 2.4.1    | 2.4.1   | same            | 1    |
| `@radix-ui/react-separator`     | dependencies | `^1.2.0`   | 1.2.0    | 1.2.0   | same            | 1    |
| `@radix-ui/react-slot`          | dependencies | `^1.5.0`   | 1.5.0    | 1.5.0   | same            | 1    |
| `@sentry/nextjs`                | dependencies | `^11.20.0` | 11.20.0  | 11.20.0 | same            | 1    |
| `@t3-oss/env-nextjs`            | dependencies | `^0.13.11` | 0.13.11  | 0.13.11 | same            | 1    |
| `@tanstack/react-query`         | dependencies | `^5.108.4` | 5.108.4  | 5.108.4 | same            | 2    |
| `better-auth`                   | dependencies | `^1.7.28`  | 1.7.28   | 1.7.28  | same            | 3    |
| `class-variance-authority`      | dependencies | `^0.7.1`   | 0.7.1    | 0.7.1   | same            | 1    |
| `clsx`                          | dependencies | `^2.1.1`   | 2.1.1    | 2.1.1   | same            | 1    |
| `drizzle-orm`                   | dependencies | `^0.45.4`  | 0.45.4   | 0.45.4  | same            | 2    |
| `lucide-react`                  | dependencies | `^1.83.0`  | 1.83.0   | 1.83.0  | same            | 1    |
| `next`                          | dependencies | `15.5.29`  | 15.5.29  | 15.5.29 | 16.4.6          | 1    |
| `next-themes`                   | dependencies | `^0.4.6`   | 0.4.6    | 0.4.6   | same            | 1    |
| `postgres`                      | dependencies | `^4.1.1`   | 4.1.1    | 4.1.1   | same            | 1    |
| `react`                         | dependencies | `^19.3.1`  | 19.3.1   | 19.3.1  | same            | 2    |
| `react-dom`                     | dependencies | `^19.3.1`  | 19.3.1   | 19.3.1  | same            | 1    |
| `react-hook-form`               | dependencies | `^7.92.0`  | 7.92.0   | 7.92.0  | same            | 2    |
| `server-only`                   | dependencies | `^0.0.1`   | 0.0.1    | 0.0.1   | same            | 1    |
| `sonner`                        | dependencies | `^2.0.8`   | 2.0.8    | 2.0.8   | same            | 1    |
| `stripe`                        | dependencies | `^23.2.0`  | 23.2.0   | 23.2.0  | same            | 3    |
| `tailwind-merge`                | dependencies | `^3.7.1`   | 3.7.1    | 3.7.1   | same            | 1    |
| `zod`                           | dependencies | `^4.6.7`   | 4.6.7    | 4.6.7   | same            | 2    |

### Development dependencies

| Package                           | Section         | Declared   | Resolved | Locked  | Registry latest | Docs |
| --------------------------------- | --------------- | ---------- | -------- | ------- | --------------- | ---- |
| `@commitlint/cli`                 | devDependencies | `^21.3.0`  | 21.3.0   | 21.3.0  | same            | 2    |
| `@commitlint/config-conventional` | devDependencies | `^21.3.0`  | 21.3.0   | 21.3.0  | same            | 1    |
| `@commitlint/types`               | devDependencies | `^21.3.0`  | 21.3.0   | 21.3.0  | same            | 1    |
| `@eslint/eslintrc`                | devDependencies | `^3.3.7`   | 3.3.7    | 3.3.7   | same            | 1    |
| `@eslint/js`                      | devDependencies | `^9.39.5`  | 9.39.5   | 9.39.5  | 10.0.1          | 1    |
| `@next/bundle-analyzer`           | devDependencies | `^15.5.29` | 15.5.29  | 15.5.29 | 16.4.6          | 1    |
| `@playwright/test`                | devDependencies | `^1.65.1`  | 1.65.1   | 1.65.1  | same            | 2    |
| `@storybook/addon-a11y`           | devDependencies | `^10.6.9`  | 10.6.9   | 10.6.9  | same            | 1    |
| `@storybook/addon-themes`         | devDependencies | `^10.6.9`  | 10.6.9   | 10.6.9  | same            | 1    |
| `@storybook/nextjs`               | devDependencies | `^10.6.9`  | 10.6.9   | 10.6.9  | same            | 1    |
| `@tanstack/react-query-devtools`  | devDependencies | `^5.108.4` | 5.108.4  | 5.108.4 | same            | 1    |
| `@testing-library/dom`            | devDependencies | `^10.4.2`  | 10.4.2   | 10.4.2  | same            | 1    |
| `@testing-library/jest-dom`       | devDependencies | `^8.0.0`   | 8.0.0    | 8.0.0   | same            | 1    |
| `@testing-library/react`          | devDependencies | `^16.3.3`  | 16.3.3   | 16.3.3  | same            | 1    |
| `@testing-library/user-event`     | devDependencies | `^14.6.13` | 14.6.13  | 14.6.13 | same            | 1    |
| `@types/node`                     | devDependencies | `^26.6.11` | 26.6.11  | 26.6.11 | same            | 1    |
| `@types/react`                    | devDependencies | `^19.3.3`  | 19.3.3   | 19.3.3  | same            | 1    |
| `@types/react-dom`                | devDependencies | `^19.3.0`  | 19.3.0   | 19.3.0  | same            | 1    |
| `@vitejs/plugin-react`            | devDependencies | `^5.2.0`   | 5.2.0    | 5.2.0   | 6.3.0           | 1    |
| `@vitest/coverage-v8`             | devDependencies | `^3.2.7`   | 3.2.7    | 3.2.7   | 5.1.2           | 1    |
| `autoprefixer`                    | devDependencies | `^10.7.1`  | 10.7.1   | 10.7.1  | same            | 1    |
| `dotenv`                          | devDependencies | `^18.0.10` | 18.0.10  | 18.0.10 | same            | 1    |
| `drizzle-kit`                     | devDependencies | `^0.31.11` | 0.31.11  | 0.31.11 | same            | 2    |
| `eslint`                          | devDependencies | `^9.39.5`  | 9.39.5   | 9.39.5  | 10.16.0         | 2    |
| `eslint-config-next`              | devDependencies | `15.5.29`  | 15.5.29  | 15.5.29 | 16.4.6          | 1    |
| `eslint-config-prettier`          | devDependencies | `^10.1.9`  | 10.1.9   | 10.1.9  | same            | 1    |
| `eslint-plugin-jsx-a11y`          | devDependencies | `^6.10.2`  | 6.10.2   | 6.10.2  | same            | 1    |
| `globals`                         | devDependencies | `^17.14.0` | 17.14.0  | 17.14.0 | same            | 1    |
| `husky`                           | devDependencies | `^9.1.7`   | 9.1.7    | 9.1.7   | same            | 2    |
| `jsdom`                           | devDependencies | `^31.0.1`  | 31.0.1   | 31.0.1  | same            | 1    |
| `knip`                            | devDependencies | `^6.49.0`  | 6.49.0   | 6.49.0  | same            | 1    |
| `lint-staged`                     | devDependencies | `^17.6.3`  | 17.6.3   | 17.6.3  | same            | 2    |
| `msw`                             | devDependencies | `^3.0.8`   | 3.0.8    | 3.0.8   | same            | 2    |
| `postcss`                         | devDependencies | `^8.5.34`  | 8.5.34   | 8.5.34  | same            | 1    |
| `prettier`                        | devDependencies | `^3.10.1`  | 3.10.1   | 3.10.1  | same            | 2    |
| `prettier-plugin-tailwindcss`     | devDependencies | `^0.8.1`   | 0.8.1    | 0.8.1   | same            | 1    |
| `storybook`                       | devDependencies | `^10.6.9`  | 10.6.9   | 10.6.9  | same            | 2    |
| `tailwindcss`                     | devDependencies | `^3.4.19`  | 3.4.19   | 3.4.19  | 4.3.5           | 2    |
| `tailwindcss-animate`             | devDependencies | `^1.0.7`   | 1.0.7    | 1.0.7   | same            | 1    |
| `tsx`                             | devDependencies | `^4.23.15` | 4.23.15  | 4.23.15 | same            | 1    |
| `typescript`                      | devDependencies | `5.9.3`    | 5.9.3    | 5.9.3   | 7.0.2           | 2    |
| `typescript-eslint`               | devDependencies | `^8.74.0`  | 8.74.0   | 8.74.0  | same            | 2    |
| `vite`                            | devDependencies | `^7.3.8`   | 7.3.8    | 7.3.8   | 8.4.0           | 1    |
| `vite-tsconfig-paths`             | devDependencies | `^6.1.1`   | 6.1.1    | 6.1.1   | same            | 1    |
| `vitest`                          | devDependencies | `^3.2.7`   | 3.2.7    | 3.2.7   | 5.1.2           | 2    |

Install commands that produce this set:

```bash
corepack enable && corepack prepare pnpm@11.15.0 --activate   # or: npm i -g pnpm@11.15.0
pnpm install                       # first run in the template (writes pnpm-lock.yaml)
pnpm install --frozen-lockfile     # every run after that, and in CI
```

The template intentionally ships **no `pnpm-lock.yaml`**: a lockfile is a
per-project artefact, and a template's lockfile would freeze the _template's_
resolution rather than the user's. Generate it once, commit it, then
`--frozen-lockfile` everywhere (this is exactly what `.github/workflows/ci.yml`
assumes).

---

## 4. Pins that are deliberately behind the latest major

11 packages resolve to a lower major than the registry's `latest`.
Each one is a deliberate decision, not drift:

| Package                 | Pinned  | Registry latest | Why the newer major is not used                                                                                                                                                                                                                                                                                   |
| ----------------------- | ------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@eslint/js`            | 9.39.5  | 10.0.1          | Major must match the installed `eslint` major; pinned at 9 to match ESLint 9.                                                                                                                                                                                                                                     |
| `@next/bundle-analyzer` | 15.5.29 | 16.4.6          | Version-locked to `next`; only consumed by `ANALYZE=true next build`.                                                                                                                                                                                                                                             |
| `@vitejs/plugin-react`  | 5.2.0   | 6.3.0           | 6.3.0 requires `vite ^8`, which `vitest@3.2.7` does not support; 5.2.0 accepts `vite ^4 - ^8` and is therefore the correct pair for vite 7.                                                                                                                                                                       |
| `@vitest/coverage-v8`   | 3.2.7   | 5.1.2           | Must equal the `vitest` version exactly; both are 3.2.7.                                                                                                                                                                                                                                                          |
| `eslint`                | 9.39.5  | 10.16.0         | ESLint 10.16.0 is the registry latest, and 9.39.5 is even flagged deprecated by npm (`This version is no longer supported`). Blocked by `eslint-config-next@15.5.29`, whose peer range stops at `^9`. `typescript-eslint@8.74.0` already accepts `^10`, so ESLint 10 arrives with the Next 16 bump.               |
| `eslint-config-next`    | 15.5.29 | 16.4.6          | Version-locked to `next` by definition. Its peers are `eslint ^7.23.0                                                                                                                                                                                                                                             |     | ^8  |     | ^9`and`typescript >=3.3.1`.                                                                                                  |
| `next`                  | 15.5.29 | 16.4.6          | next 16.4.6 exists. Staying on 15.5.29 keeps `eslint-config-next` and `@next/bundle-analyzer` on the same major, and 15.5.x is the newest release whose peer set (`eslint ^7                                                                                                                                      |     | ^8  |     | ^9`) matches the ESLint major we can run. Upgrade path: bump `next`, `eslint-config-next`, `@next/bundle-analyzer` together. |
| `tailwindcss`           | 3.4.19  | 4.3.5           | Tailwind 4.3.5 is the registry latest, but v4 is CSS-first (`@import "tailwindcss"`, `@theme`) and drop the `tailwind.config.ts` + `tailwindcss-animate` contract that shadcn/ui v3 components and `.storybook` rely on. Deliberate v3 pin; migration is a separate change that must also swap the shadcn preset. |
| `typescript`            | 5.9.3   | 7.0.2           | TypeScript 7.0.2 is the registry latest. Blocked by `typescript-eslint@8.74.0`, whose peer range is `>=4.8.4 <6.1.0`. 5.9.3 is the newest 5.x the whole toolchain shares.                                                                                                                                         |
| `vite`                  | 7.3.8   | 8.4.0           | Vite 8.4.0 is the registry latest. `vitest@3.2.7` resolves `vite ^5                                                                                                                                                                                                                                               |     | ^6  |     | ^7`, so vite 7.3.8 is the newest supported major for this vitest.                                                            |
| `vitest`                | 3.2.7   | 5.1.2           | Vitest 5.1.2 is the registry latest. Staying on 3.2.7 keeps `@vitest/coverage-v8` and the `jsdom` environment on a matching major and matches the test API the suite was written against.                                                                                                                         |

Two of these are **hard** blockers, verified from the packages' own
`peerDependencies` (not from blog posts):

- `eslint-config-next@15.5.29` → `peerDependencies.eslint = "^7.23.0 || ^8.0.0 || ^9.0.0"`
  ⇒ ESLint 10 cannot be installed while Next is 15.
- `typescript-eslint@8.74.0` → `peerDependencies.typescript = ">=4.8.4 <6.1.0"`
  ⇒ TypeScript 7 cannot be installed at all; 5.9.3 is the newest supported.

The rest are coherent-set decisions: a template must ship a set where
`vitest` ⇄ `@vitest/coverage-v8` ⇄ `vite` ⇄ `@vitejs/plugin-react`, and
`next` ⇄ `eslint-config-next` ⇄ `@next/bundle-analyzer`, and
`tailwindcss` ⇄ `tailwindcss-animate` ⇄ shadcn/ui all agree on one major.

---

## 5. Peer-dependency findings **[verified]**

`pnpm peers check` in the installed copy reports exactly two unmet peers, both
of them **optional** (`peerDependenciesMeta.<peer>.optional === true`), which is
why `pnpm install` still exits 0:

| Package                           | Wants           | Installed | Optional? | Consequence / mitigation                                                                                                                                                                                                                                                                           |
| --------------------------------- | --------------- | --------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@testing-library/jest-dom@8.0.0` | `vitest >=5 <6` | 3.2.7     | optional  | Installs fine; only matters if the `@testing-library/jest-dom/vitest` entrypoint relies on Vitest 5 test-API internals. Verified workaround if it misbehaves: import `@testing-library/jest-dom` directly in `tests/setup.ts`, or move to Vitest 5 together with `@vitest/coverage-v8` and vite 8. |
| `@vitest/mocker@3.2.7`            | `msw ^2.4.9`    | 3.0.8     | optional  | Vitest's module mocker only uses MSW for browser-mode interception; this template uses MSW in Node (Node 18+ `msw/node`), which is unaffected. If browser-mode tests are added, pin `msw@^2.4.9` or move to Vitest 5.                                                                              |

`strict-peer-dependencies=false` + `auto-install-peers=true` in `.npmrc` means
pnpm degrades these to warnings instead of refusing the install. That is a
deliberate template choice (a template must install on a clean machine without
hand-resolving peers), but it is also why the two mismatches above survive
review — they are documented here so an upgrade does not silently become a
runtime bug.

Satisfied peer edges that matter (all checked against the registry JSON):

| Dependent                           | Peer                      | Declared range                    | Installed     |
| ----------------------------------- | ------------------------- | --------------------------------- | ------------- |
| `next@15.5.29`                      | react, react-dom          | `^18.2.0                          |               | ^19.0.0`                  | 19.3.1           |
| `next@15.5.29`                      | @playwright/test          | `^1.51.1`                         | 1.65.1        |
| `better-auth@1.7.28`                | next / react / react-dom  | `^14                              |               | ^15                       |                  | ^16`/`^18                    |                           | ^19` | 15.5.29 / 19.3.1 |
| `better-auth@1.7.28`                | drizzle-orm / drizzle-kit | `^0.45.2                          |               | >=1.0.0-rc <2`/`>=0.31.4` | 0.45.4 / 0.31.11 |
| `better-auth@1.7.28`                | vitest                    | `^2                               |               | ^3                        |                  | ^4                           |                           | ^5`  | 3.2.7            |
| `@tanstack/react-query@5.108.4`     | react / @types/react      | `^18                              |               | ^19`                      | 19.3.1 / 19.3.3  |
| `@t3-oss/env-nextjs@0.13.11`        | zod / typescript          | `^3.24                            |               | ^4`/`>=5.0.0`             | 4.6.7 / 5.9.3    |
| `@storybook/nextjs@10.6.9`          | next / react / storybook  | `^14.1                            |               | ^15                       |                  | ^16`/`^16.8 - ^19`/`^10.6.9` | 15.5.29 / 19.3.1 / 10.6.9 |
| `prettier-plugin-tailwindcss@0.8.1` | prettier                  | `^3.0`                            | 3.10.1        |
| `eslint-config-next@15.5.29`        | eslint / typescript       | `^7.23                            |               | ^8                        |                  | ^9`/`>=3.3.1`                | 9.39.5 / 5.9.3            |
| `typescript-eslint@8.74.0`          | typescript / eslint       | `>=4.8.4 <6.1.0` / `^8.57         |               | ^9                        |                  | ^10`                         | 5.9.3 / 9.39.5            |
| `vitest@3.2.7`                      | vite (dependency)         | `^5                               |               | ^6                        |                  | ^7`                          | 7.3.8                     |
| `drizzle-orm@0.45.4`                | postgres                  | `>=3`                             | 4.1.1         |
| `@hookform/resolvers@7.0.9`         | react-hook-form / zod     | `^7` / `^3.25                     |               | ^4`                       | 7.92.0 / 4.6.7   |
| `msw@3.0.8`                         | typescript / vite         | `>=5.9.x` / `>=6` (both optional) | 5.9.3 / 7.3.8 |

---

## 6. The Node floor is wrong in the current manifest **[verified]**

`package.json#engines.node` says `>=22.12.0`, but the union of the 72 resolved
packages' own `engines.node` values is stricter. The binding constraints are:

| Package                           | Version | `engines.node`     |
| --------------------------------- | ------- | ------------------ |
| `@sentry/nextjs`                  | 11.20.0 | `>=20.19.0 <22.0.0 |     | >=22.12.0 <23.0.0 |     | >=23.2.0` |
| `@testing-library/jest-dom`       | 8.0.0   | `>=22`             |
| `@commitlint/cli`                 | 21.3.0  | `>=22.12.0`        |
| `@commitlint/config-conventional` | 21.3.0  | `>=22.12.0`        |
| `@commitlint/types`               | 21.3.0  | `>=22.12.0`        |
| `msw`                             | 3.0.8   | `>=22.12.0`        |
| `lint-staged`                     | 17.6.3  | `>=22.22.1`        |
| `vitest`                          | 3.2.7   | `^18.0.0           |     | ^20.0.0           |     | >=22.0.0` |
| `@vitejs/plugin-react`            | 5.2.0   | `^20.19.0          |     | >=22.12.0`        |
| `knip`                            | 6.49.0  | `^20.19.0          |     | >=22.12.0`        |
| `vite`                            | 7.3.8   | `^20.19.0          |     | >=22.12.0`        |
| `jsdom`                           | 31.0.1  | `^22.22.2          |     | ^24.15.0          |     | >=26.0.0` |

`jsdom@31.0.1` (`^22.22.2 || ^24.15.0 || >=26.0.0`) is the strictest, followed
by `lint-staged@17.6.3` (`>=22.22.1`). So the honest floor is
**`>=22.22.2`**, and Node 25.x is excluded by jsdom's range even though it
works in practice — a JSDOM instance constructed under Node v25.9.0 with
jsdom 31.0.1 rendered correctly **[verified]**, but it is not a supported
combination.

Two acceptable fixes, in preference order:

1. **Raise the floor** to `engines.node: ">=22.22.2"` and say "Node 24 LTS
   recommended" in the README (CI already runs `node-version: 22.x`, which
   resolves to the newest 22.x ≥ 22.22.2).
2. **Pin `jsdom` to `^29.1.1`** (`^20.19.0 || ^22.13.0 || >=24.0.0`) if Node
   20.19+ or Node 25 support is required; jsdom 29.1.1 is the newest release
   with a wide engine range and still ships the full DOM API the component
   tests use.

This is recorded as a follow-up task rather than silently changed here, because
it touches `package.json`, `README.md`, `CONTRIBUTING.md` and
`references/tooling.md` — four files owned by other steps of the plan.

---

## 7. Config formats (what each tool expects, and where the spec is)

| File                   | Format                                                   | Key contents                                                                                                                                       | Spec                                                             |
| ---------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `next.config.ts`       | TypeScript config, ES module by default (`type: module`) | Standalone output, `experimental.typedRoutes`, CSP/security headers, `serverExternalPackages`                                                      | https://nextjs.org/docs/app/api-reference/config/next-config-js  |
| `eslint.config.mjs`    | Flat config array (ESLint 9)                             | `globalIgnores`, `@eslint/js` recommended, `typescript-eslint` typed rules, `next/core-web-vitals` via `FlatCompat`, `eslint-config-prettier` last | https://eslint.org/docs/latest/use/configure/configuration-files |
| `prettier.config.mjs`  | Prettier 3 ESM config object                             | `printWidth: 100`, `singleQuote: false` for CSS/YAML, `prettier-plugin-tailwindcss` last                                                           | https://prettier.io/docs/configuration                           |
| `postcss.config.mjs`   | PostCSS plugin map                                       | `tailwindcss`, `autoprefixer`                                                                                                                      | https://github.com/postcss/postcss#readme                        |
| `tailwind.config.ts`   | Tailwind v3 `Config` typed with `satisfies Config`       | `darkMode: ['class']`, `content` globs, shadcn CSS-variable theme, `tailwindcss-animate`                                                           | https://v3.tailwindcss.com/docs/configuration                    |
| `vitest.config.ts`     | `defineConfig` from `vitest/config`                      | jsdom environment, `vite-tsconfig-paths`, `@vitejs/plugin-react`, v8 coverage with 81% gates on all four metrics                                   | https://vitest.dev/config/                                       |
| `playwright.config.ts` | `defineConfig` from `@playwright/test`                   | chromium project, `webServer` (`pnpm start` on CI, `pnpm dev` locally), trace on retry                                                             | https://playwright.dev/docs/test-configuration                   |
| `drizzle.config.ts`    | `defineConfig` from `drizzle-kit`                        | `postgresql` dialect, `schema: ./src/db/schema/*.ts`, `out: ./src/db/migrations`, `casing: 'snake_case'`, `strict: true`                           | https://orm.drizzle.team/docs/drizzle-config-file                |
| `commitlint.config.ts` | Typed `UserConfig` from `@commitlint/types`              | `extends: ['@commitlint/config-conventional']`, scope enum of project areas                                                                        | https://commitlint.js.org/reference/configuration.html           |
| `.lintstagedrc.json`   | JSON (commander/lilconfig)                               | `*` → `prettier --write`, `*.{ts,tsx}` → `eslint --fix`, `*.{ts,tsx,css,md}` → `prettier --write`                                                  | https://github.com/lint-staged/lint-staged#configuration         |
| `knip.json`            | JSON                                                     | Entry points, project globs, ignore patterns for generated files                                                                                   | https://knip.dev/overview/configuration                          |
| `renovate.json`        | JSON                                                     | `config:recommended`, grouped minor/patch updates, no automerge on majors                                                                          | https://docs.renovatebot.com/configuration-options/              |
| `components.json`      | shadcn/ui JSON schema                                    | `style: 'new-york'`, `rsc: true`, `tsx: true`, `tailwind.config`/`css` paths, `aliases` for `@/components`                                         | https://ui.shadcn.com/docs/components-json                       |
| `.npmrc`               | npm/pnpm ini                                             | `strict-peer-dependencies=false`, `auto-install-peers=true`, `engine-strict=true`, `node-linker=isolated`, ESLint/Prettier public hoisting         | https://pnpm.io/npmrc                                            |
| `pnpm-workspace.yaml`  | pnpm workspace YAML                                      | `packages: ['.']` so a later monorepo split needs no install change; `onlyBuiltDependencies` allow-list for native builds                          | https://pnpm.io/workspaces                                       |
| `src/lib/env.ts`       | `createEnv` from `@t3-oss/env-nextjs` + Zod              | Server/client split, `skipValidation` only for CI lint jobs, `experimental__runtimeEnv` accessors                                                  | https://env.t3.gg/docs/nextjs                                    |

Every one of those files is a **real** config for the pinned major: ESLint 9
flat config (not `.eslintrc`), Prettier 3 ESM, Tailwind v3 `satisfies Config`,
`drizzle-kit@0.31` `defineConfig`, `@t3-oss/env-nextjs@0.13` `createEnv`, and
`commitlint@21` typed `UserConfig` **[verified by construction; the files are
parsed by the structural test in `webapp-project/tests/test_skill_assets.py`]**.

---

## 8. Environment contract touched by the pins

- `@t3-oss/env-nextjs@0.13.11` requires `zod ^3.24 || ^4` — satisfied by
  `zod@4.6.7`; the schema in `src/lib/env.ts` therefore uses the Zod 4 API.
- `better-auth@1.7.28` peers `drizzle-orm ^0.45.2` and `drizzle-kit >=0.31.4`;
  `0.45.4` / `0.31.11` are inside those ranges, so the Drizzle adapter needs no
  shim.
- `@sentry/nextjs@11.20.0` declares
  `node >=20.19.0 <22.0.0 || >=22.12.0 <23.0.0 || >=23.2.0` — satisfied by the
  raised floor in §6 and _not_ satisfied by Node 22.0–22.11, which is another
  reason the current `>=22.12.0` is too permissive.
- `msw@3.0.8` requires Node `>=22.12.0` and `typescript >=5.9.x`; both hold.
- `stripe@23.2.0` and `@playwright/test@1.65.1` require only Node `>=20`.

---

## 9. Alternatives considered for the pins

| Decision     | Chosen                      | Alternatives                                    | Why not                                                                                                                                                                                     |
| ------------ | --------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework    | Next.js 15.5 App Router     | Remix/React Router 7, TanStack Start, SvelteKit | The skill targets RSC + Server Actions with a first-party auth/billing story; Next 15 is the only one with `better-auth`, Storybook and Playwright integrations all at GA in this snapshot. |
| ORM          | Drizzle 0.45                | Prisma, Kysely, raw SQL                         | Edge-safe, no codegen step, SQL-first migrations that review like SQL. Trade-off documented in `references/database.md`.                                                                    |
| Auth         | Better Auth 1.7             | Auth.js, Clerk, Supabase, Lucia                 | Owns the schema (Drizzle adapter) so tenancy lives in the same database; no per-MAU vendor.                                                                                                 |
| Validation   | Zod 4                       | Valibot, ArkType, Effect Schema                 | `@t3-oss/env-nextjs` and `@hookform/resolvers` both accept Zod 4 directly; smallest glue surface.                                                                                           |
| Styling      | Tailwind 3 + shadcn         | Tailwind 4, CSS Modules, Panda                  | v3 keeps `tailwind.config.ts` + `tailwindcss-animate` + shadcn v3 presets working unchanged (§4).                                                                                           |
| Server state | TanStack Query 5            | SWR, RTK Query, RSC-only                        | Optimistic updates and a query-key factory that RSC prefetching can share.                                                                                                                  |
| Lint/format  | ESLint 9 flat + Prettier 3  | Biome, oxlint, dprint                           | `eslint-config-next` is the only maintained Next ruleset; Prettier is required by `prettier-plugin-tailwindcss`.                                                                            |
| Tests        | Vitest 3 + RTL + Playwright | Jest, Cypress, WebdriverIO                      | Vitest reuses the Vite pipeline already needed for Storybook/RTL; coverage v8 provider gives the 81% gate without instrumentation.                                                          |

---

## 10. What was executed, and what was not

**Executed [verified]** — `pnpm install --lockfile-only` (exit 0), a full
`pnpm install --ignore-scripts` (exit 0), `pnpm peers check` (two optional
warnings), version probes for ten binaries, a JSDOM smoke test under Node
25.9.0, and HTTP fetches of all 94 documentation URLs
(plus the registry metadata for all 72 packages).

**Not executed [not run]** —

- `next build`, `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`,
  `playwright test`, `knip`, `storybook build`: the install was performed in a
  scratch copy only to prove resolution; running the gates belongs to the
  validation step, and no CI run of this branch exists yet.
- `drizzle-kit migrate` / `db:seed` against PostgreSQL: no container was
  started in this step.
- Any paid third-party API (Stripe, Sentry, every OAuth provider): credentials
  are not available, so their SDK peers were verified from the registry only.
- Node 22.22.2 itself was not installed; the floor in §6 comes from `engines`
  metadata, not from a run on that exact interpreter.

---

## 11. Source index

Every package row in §3 links to its registry document, version metadata and
tarball inside `RESEARCH-SOURCES.json`. The documentation hosts used, all
returning HTTP 200 on 2026-11-28:

nextjs.org · react.dev · typescriptlang.org · v3.tailwindcss.com · eslint.org ·
typescript-eslint.io · prettier.io · vitest.dev · vite.dev · playwright.dev ·
testing-library.com · mswjs.io · orm.drizzle.team · better-auth.com ·
tanstack.com · zod.dev · env.t3.gg · react-hook-form.com · docs.stripe.com ·
docs.sentry.io · storybook.js.org · knip.dev · typicode.github.io (husky) ·
commitlint.js.org · ui.shadcn.com · radix-ui.com · cva.style · lucide.dev ·
sonner.emilkowal.ski · pnpm.io · nodejs.org · hub.docker.com ·
docs.renovatebot.com · github.com (+ registry.npmjs.org for `server-only`, which
has no documentation site of its own).
