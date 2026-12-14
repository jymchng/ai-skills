# CI deploy identity

CI machines should not hold a full administrator identity. Create a deploy-only identity scoped
to one app/environment.

```bash
# On a machine with full access:
tako network client add my-app-ci --network production \
  --deploy my-app/production --identity > my-app-ci.identity
```

The identity is a single string. Store it as a protected secret (GitHub:
`TAKO_CLIENT_IDENTITY`), then delete the file. A deploy identity can deploy, roll back and read
status; it cannot read secrets, read logs, or administer the network.

## GitHub Actions

```yaml
name: deploy
on:
  push:
    branches: [main]
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: production
    steps:
      - uses: actions/checkout@v4
      - name: Install Tako CLI
        run: |
          curl -fsSL https://tako.sh/install.sh -o /tmp/install.sh
          sh /tmp/install.sh
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"
      - name: Deploy
        run: tako deploy --env production --ci --yes
        env:
          TAKO_CLIENT_IDENTITY: ${{ secrets.TAKO_CLIENT_IDENTITY }}
```

The identity replaces `network join`: a stateless runner presents it directly. If the runner
builds the image locally it needs Docker + Buildx; otherwise build elsewhere and deploy by
digest with `tako deploy --image <name@sha256:…>`.

## Security notes

- A **self-hosted** runner must be dedicated to trusted workflows: any job on it can read the
  identity and deploy.
- Scoping with `--deploy` limits blast radius; grant full clients only to people who administer
  the network.
- Rotate by adding the client again with `-y/--yes` (`tako network client add my-app-ci
  --network production -y …`) so an active key is replaced without an interactive prompt.
  Revoke with `tako network client revoke my-app-ci`.
