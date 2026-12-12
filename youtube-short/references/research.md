# Research and claim verification

Two phases, because sourcing and judging are different jobs and conflating them is how a video
ships a confident falsehood.

## Research — the dossier

Write `research/research.md` (the readable dossier) and `research/references.json`:

```json
{
  "references": [
    {
      "title": "Quantum Entanglement",
      "url": "https://plato.stanford.edu/entries/qt-entangle/",
      "publisher": "Stanford Encyclopedia of Philosophy",
      "published": "2024",
      "retrieved": "2026-02-14"
    }
  ]
}
```

Every reference needs a real http(s) URL and a title. A source you cannot link is not a source.

## Verification — the claim ledger

`research/claim-verification.json`:

```json
{
  "claims": [
    {
      "claim": "Entangled pairs share a joint quantum state",
      "verdict": "supported",
      "evidence": "SEP §2 defines entanglement as a joint state that cannot be factored."
    },
    {
      "claim": "Entanglement sends information faster than light",
      "verdict": "unsupported",
      "evidence": "No-signalling theorem; SEP §4."
    }
  ]
}
```

Verdicts are `supported`, `partially` or `unsupported` (the tool also accepts
`verified`/`unverified`). Each claim carries the evidence that decides it — a citation, a
derivation, a measurement.

## The audit that keeps honesty

- Never invent a source, a date, a statistic or a quotation.
- A partial claim is written as partial, with the part that holds and the part that does not.
- A claim that fails verification is removed from the script's basis, not merely omitted from
  the ledger.
- Record retrieval dates: a number is only true at a time.

## Gates

```bash
python3 <skill>/scripts/ys.py gate research          # dossier + references list
python3 <skill>/scripts/ys.py gate verify_research   # claim ledger
```

`research` requires at least one reference with a title and an http(s) URL. `verify_research`
requires each claim to state the claim, carry a valid verdict and cite evidence.

## Failure modes

- A dossier of prose with `[1]` markers and no reference list.
- Marking everything `supported` because the agent wrote the dossier and now agrees with
  itself. The verification phase must be able to find something to mark partial.
