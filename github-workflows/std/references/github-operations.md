# GitHub operations

Every GitHub action this skill needs, with the GitHub CLI (`gh`). If `gh` is not
installed, use whatever GitHub integration your environment provides (an MCP
server, a REST client); the operations and their order are the same.

## 1. Preconditions: check before any other step

```bash
git rev-parse --show-toplevel          # are we in a repository?
gh --version                           # is gh installed?
gh auth status                         # is it authenticated?
gh repo view --json nameWithOwner,defaultBranchRef,hasIssuesEnabled,viewerPermission
```

| Result | What to do |
|---|---|
| Not a git repository | Ask which repository to work on |
| `gh` missing and no other integration | Stop. Report that GitHub access is unavailable |
| Not authenticated | Stop. Tell the user to authenticate (for `gh`: `gh auth login`). Do not attempt to supply credentials |
| `hasIssuesEnabled` is false | Stop. Issues are disabled in this repository |
| `viewerPermission` is `READ` | You cannot create issues or comment. Say so before starting. Discovery then ends with the report only, with each drafted issue body attached for the user to file; execution cannot run |
| Several remotes, or a fork | Confirm with the user which repository receives the issues |

Never print, log or commit a token. Do not run `gh auth token`. If a command
echoes a credential, do not repeat it.

Pass `--repo OWNER/NAME` on every `gh` command when you are not certain the
working directory resolves to the intended repository.

## 2. Reading

`emhancements` below stands for the repository's discovery label. If an earlier
run substituted another (`github-issues.md`, section 2), use that one in every
command.

```bash
# Every discovery issue, open and closed, with what classification needs
gh issue list --state all --label emhancements --limit 500 \
  --json number,title,state,labels,updatedAt,url

# One issue, in full, immediately before acting on it
gh issue view 42 --json number,title,state,labels,body,comments,url

# Search before creating (open and closed)
gh issue list --state all --search "retry timeout in:title,body" --limit 30 \
  --json number,title,state,labels,url
gh pr list --state all --search "retry timeout" --limit 30 \
  --json number,title,state,url

# Labels that exist
gh label list --limit 200 --json name,description
```

`--limit` defaults to 30. Set it above the number of issues you expect, and if
the result has exactly `--limit` rows, raise it and fetch again: a truncated
list hides issues from classification.

## 3. Writing

```bash
# Create the discovery label only if it is missing (see github-issues.md)
gh label create emhancements --description "Proposed by enhancement discovery; awaiting a decision"

# Create an issue from a file (never pass a long body on the command line)
gh issue create --title "Add retry with backoff to the HTTP client" \
  --body-file /path/to/body.md --label emhancements

# Comment, from a file
gh issue comment 42 --body-file /path/to/comment.md

# Close a completed issue / a rejected issue
gh issue close 42 --reason completed   --comment "..."
gh issue close 43 --reason "not planned" --comment "..."

# Update the body of an existing issue instead of creating a duplicate
gh issue edit 42 --body-file /path/to/body.md
```

You may add or remove ordinary labels (`gh issue edit 42 --add-label bug`). You
never add or remove `should-implement`, `should-NOT-implement` or `question`.

Write issue bodies and comments to a temporary file outside the repository and
pass `--body-file`. This avoids shell quoting damage and keeps drafts out of
commits.

## 4. Branches, commits and pull requests

Follow the target repository's own rules first (`CONTRIBUTING.md`, `AGENTS.md`,
`CLAUDE.md`, branch protection). In their absence:

```bash
git fetch origin
git switch -c enhancement/42-http-retry origin/<default-branch>
# ... change, test ...
git add <explicit paths>
git commit -m "feat(http): retry with backoff (#42)"
git push -u origin enhancement/42-http-retry
gh pr create --base <default-branch> --title "feat(http): retry with backoff" \
  --body-file /path/to/pr.md          # the body contains "Closes #42"
gh pr checks <number>                  # or: gh pr view <number> --json statusCheckRollup
```

- Stage explicit paths. Do not sweep unrelated or other people's changes into a
  commit.
- `Closes #42` in the pull-request body closes the issue when the pull request
  merges. Prefer this to closing by hand.
- Do not merge a pull request, force-push, or push to the default branch unless
  the user or the repository's rules say you may.

```bash
# Who applied a decision label, and when
gh api repos/OWNER/NAME/issues/42/timeline --paginate \
  --jq '.[] | select(.event=="labeled") | "\(.created_at) \(.actor.login) \(.label.name)"'
```

## 5. When a command fails

| Symptom | Likely cause | Action |
|---|---|---|
| `HTTP 401`, "authentication required" | Not logged in, or token expired | Stop and report |
| `HTTP 403`, "Resource not accessible" | No write permission, or a token without the needed scope | Stop and report which operation was refused |
| `HTTP 404` on a repository you can see locally | Wrong `--repo`, or a private repository this account cannot read | Confirm the repository |
| `HTTP 422` creating a label | It already exists (names are case-insensitive) | Use the existing label |
| Rate limit | Too many calls | Wait, then continue; do not skip the re-fetch before acting |

A failed read is never a reason to assume a label. If you cannot read an issue's
current labels, you cannot act on it.
