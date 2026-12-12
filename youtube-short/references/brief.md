# Analyze the topic — the brief

Before any research, decide what the short is *for*. A brief that names a topic but not a
claim produces a video that is pretty and teaches nothing.

## The brief

`research/brief.json`:

```json
{
  "topic": "How Quantum Entanglement Works",
  "audience": "curious adults with no physics background",
  "learning_objectives": [
    "state what an entangled pair shares",
    "explain why entanglement cannot send a message"
  ],
  "claims": [
    "entangled pairs share one joint state",
    "measurement outcomes are correlated across distance",
    "the correlation is not a signal"
  ],
  "misconceptions": ["entanglement allows faster-than-light communication"],
  "visual_strategy": "schematics for the correlation; no stock footage"
}
```

One to eight objectives. Each objective is something a viewer could repeat afterwards. Each
claim is something the research phase must be able to source; if it cannot be sourced, the claim
is dropped and the brief says so.

## Ask, don't guess

Ask one focused question through `ask_user` only when the audience or the angle would materially
change the script. Record the exchange:

```bash
python3 <skill>/scripts/ys.py ask "Is this for students or general viewers?" "General viewers."
python3 <skill>/scripts/ys.py ask "Should it mention Bell's theorem?" "Skip it."   # assumption
```

A timed-out question is not an answer: decide the safest option, record it as an assumption, and
make the relying artifact say so.

## Also write metadata

`metadata.json` already exists when the run is created. Update it with the topic and audience;
never rewrite `run_id` or the run directory.

## Gate

```bash
python3 <skill>/scripts/ys.py gate analyze_topic
```

Requires `metadata.json` and a `research/brief.json` with a topic, an audience and at least one
learning objective.

## Failure modes

- A brief with objectives like "understand entanglement" — nothing can be checked against that.
- Starting research while the angle is still undecided; the script is then written twice.
