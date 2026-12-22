# Subagent budget and ledger

The budget is **cumulative**, not concurrent. A finished subagent still counts.

```
MAX_TOTAL  = 15   # never exceed
MIN_ACTIVE = 10   # target at all times
SPAWNED    = number of sessions ever created
ACTIVE     = sessions currently working
IDLE       = finished sessions that can be reused
SPAWNED    = ACTIVE + IDLE
```

## Reuse before spawn

Sending a follow-up to an existing session id does **not** create a subagent.
It reuses one. Prefer it whenever a card or task is ready.

```text
if IDLE > 0:
    assign a card to an idle session      # SPAWNED unchanged
elif SPAWNED < MAX_TOTAL:
    spawn one new session                # SPAWNED += 1
else:
    report the budget wall; do not spawn
```

## Reserves

If an orchestrator is allowed to spawn helpers, reserve those slots before
spawning anything else:

```
available = MAX_TOTAL - SPAWNED - reserve_for_orchestrators
```

Give an orchestrator an explicit child budget (`you may spawn at most N`) and
make every child prompt say `Do not spawn subagents.` unless it is itself a
budgeted orchestrator.

## Worked example

| Step | SPAWNED | ACTIVE | IDLE | Action |
| --- | --- | --- | --- | --- |
| start | 6 | 4 | 2 | reuse 2 idle sessions for new cards |
| after reuse | 6 | 6 | 0 | spawn 4 more to reach 10 |
| after spawn | 10 | 10 | 0 | stop spawning; only reuse |
| one child finishes | 10 | 9 | 1 | reuse it immediately for the next card |
| orchestrator needs 2 helpers | 10 | 9 | 1 | reuse the idle one, spawn 1, reserve the last |

## Idle checklist

Run this after **every** completion:

1. Mark the session idle in the ledger.
2. Is there an unassigned card?
   - Yes -> send a follow-up to the idle session.
   - No -> author a new performance/ergonomics card first, then assign it.
3. Is `ACTIVE < MIN_ACTIVE`?
   - Reuse more idle sessions; spawn only if `SPAWNED < MAX_TOTAL`.
4. Does an orchestrator have a reserve?
   - Keep it; do not spend it on unrelated work.
5. Record the new ledger line in your report.

## Child prompt boilerplate

```text
Global subagent budget: MAX_TOTAL=15, currently SPAWNED=<n>, ACTIVE=<n>.
You are one of them. Do not spawn subagents.
```

For a budgeted orchestrator:

```text
You may spawn at most N helpers. Every helper prompt must say:
"Do not spawn subagents." Do not exceed N.
```
