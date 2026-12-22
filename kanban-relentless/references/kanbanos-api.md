# KanbanOS API cookbook

All paths are relative to `http://<host>:8080/api/v1` unless noted. The exact routes
come from the checkout's `docs/api/rest-api.md`; re-read it if the server disagrees.

## Deploying

Only if no board runs yet. The checkout's own README and Makefile are the source of truth.
The login in the migration command is the default of its local Compose file; do not use it
for a database others can reach. The generic Compose flow is:

```bash
cd <kanbanos-repo>
docker compose up -d postgres

# Apply every migration, including the demo seed. Do not use a -seed flag
# unless the current migrate binary actually defines it.
docker compose run --rm migrate \
  -database "postgres://kanbanos:kanbanos@postgres:5432/kanbanos?sslmode=disable" up

docker compose up -d --no-deps server worker web
docker compose ps
```

Default ports from the repository's `docker-compose.yml`:

| Service | Port |
| --- | --- |
| REST/WebSocket API | `8080` |
| Web UI (nginx) | `3000` |
| Server metrics | `9090` |
| Worker metrics | `9091` |
| PostgreSQL | `5432` |

Verify, do not assume:

```bash
curl -fsS http://localhost:8080/api/v1/health
curl -sS -X POST http://localhost:8080/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"tenant_slug":"<demo-tenant>","username":"<demo-user>","password":"<demo-password>"}'
```

## Authentication

```bash
API=http://localhost:8080/api/v1
TOKEN=$(curl -sS -X POST "$API/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"tenant_slug":"<tenant>","username":"<user>","password":"<password>"}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["data"]["token"])')
AUTH="Authorization: Bearer $TOKEN"
```

The token is a JWT. Never echo it into logs or commit it.

## Discovery

```bash
curl -sS -H "$AUTH" "$API/boards"
curl -sS -H "$AUTH" "$API/tasks?limit=100"
curl -sS -H "$AUTH" "$API/identities?limit=50"
```

A board record contains `id`, `workspace_id`, `owner_node_id`, `workflow_key`,
`task_types` and `columns`. Use those values; do not hardcode ids from another
deployment.

## Creating a card

```bash
curl -sS -X POST "$API/tasks" -H "$AUTH" -H 'Content-Type: application/json' -d '{
  "workspace_id": "<workspace>",
  "board_id": "<board>",
  "node_id": "<owner-node>",
  "type_key": "feature",
  "title": "Add ...",
  "description": "Context ... Acceptance: ...",
  "priority": "medium"
}'
```

Response: `{"data": {id, number, state_key, ...}}`. Keep the id and number.

Useful query parameters on `GET /tasks`: `board_id`, `workspace_id`, `state`,
`type`, `assignee`, `tag`, `q`, `limit`, `offset`, `include_cancelled_archived`.
Newer checkouts also support `sort`/`order` and cursor pagination; verify before
using them.

## Transitions

Never guess a transition key.

```bash
curl -sS -H "$AUTH" "$API/tasks/<task-id>/transitions"
# {"data":[{"key":"start_impl","from":"ready","to":"implementation",...}]}

curl -sS -X POST "$API/tasks/<task-id>/transitions" \
  -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"transition_key":"start_impl","note":"starting"}'
```

A guarded transition fails with `invalid_transition` and a message naming the
missing guard (often `pr_url is missing`). Fill the guarded attribute first:

```bash
curl -sS -X PUT "$API/tasks/<task-id>" -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"expected_version":4,"attributes":{"pr_url":"https://github.com/..."}}'
```

Then re-read the task for its new `version` and retry the transition.

## Comments

```bash
curl -sS -X POST "$API/tasks/<task-id>/comments" \
  -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"body":"Implementation merged in PR #123 (commit abc1234). Tests: ..."}'
```

## Agent event subscription

```bash
# subscribe
curl -sS -X POST "$API/agent/subscriptions" -H "$AUTH" -H 'Content-Type: application/json' -d '{
  "name":"orchestrator-transitions",
  "event_types":["task.transitioned"],
  "board_id":"<board>"
}'

# poll
curl -sS -H "$AUTH" \
  "$API/agent/events?subscription_id=<sub>&cursor=<n>&limit=50"

# ack one delivery
curl -sS -X POST -H "$AUTH" "$API/agent/events/<delivery-id>/ack"
```

Delivery page shape (fields may grow; ignore unknown ones):

```json
{"data":{"events":[
  {"id":"...","event_seq":42,"event_type":"task.transitioned",
   "payload":{"task_id":"...","from":"ready","to":"implementation"}}
 ],"next_cursor":42,"has_more":false}}
```

Event filters include exact names (`task.created`), prefixes (`task.*`) and
aliases (`board.activity`, `task.reviewed`, `task.commented`). A new
subscription starts at the latest sequence; there is no historical backfill.

SSE is also available at `GET /agent/events/stream?subscription_id=...&cursor=...`
with the bearer header. Polling is simpler for agents that cannot set headers on
an `EventSource`.

## Cursor loop

```bash
CURSOR=0
for round in $(seq 1 20); do
  PAGE=$(curl -sS -H "$AUTH" \
    "$API/agent/events?subscription_id=$SUB&cursor=$CURSOR&limit=50")
  # handle each delivery, then ack it
  CURSOR=$(printf '%s' "$PAGE" | python3 -c \
    'import sys,json; print(json.load(sys.stdin)["data"]["next_cursor"])')
  sleep 2
done
```

Deduplicate by delivery id and by `(task_id, new_state)`. Ack only after the
work for that delivery is recorded.

## Error handling

The envelope is `{"data": ...}` or `{"data":{"error":{"code","message","details"}}}`.
Common codes: `validation_failed` (400), `unauthorized` (401), `forbidden`
(403), `not_found` (404), `conflict` / `concurrency_conflict` (409),
`invalid_transition` (422). Retry only 429/5xx; never retry a write blindly
without an idempotency key.
