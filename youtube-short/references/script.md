# Script and script review

## The narration

`script/script.md` is the spoken text and nothing else. Aim for **140–180 spoken words**, which
lands in the 65–90 second window at a normal rate. The gate enforces a 120–210 word band; a
script outside it cannot make the target duration.

Structure that works in a vertical short:

1. **Hook** (one sentence) — state the question or the surprising fact.
2. **Problem** — why the naive answer is wrong or incomplete.
3. **Explanation** — the mechanism, in the order the storyboard can draw it.
4. **Demonstration** — what the viewer watches while the explanation lands.
5. **Insight** — the one sentence you want repeated.
6. **Close** — the consequence or application, no filler.

Rules:

- Every factual sentence traces to a verified claim.
- No generic preamble ("In this video we will…") and no farewell.
- Say numbers the way a person says them ("about one in three", not "33.33%").
- Avoid pronunciation hazards; if a term is unavoidable, spell it phonetically in the transcript
  notes, not in the script.

## The review

`script/script-review.json`:

```json
{
  "verdict": "approved",
  "findings": [
    {"finding": "Hook states the misconception directly.", "severity": "info"},
    {"finding": "Sentence 7 asserts correlation without naming the no-signalling caveat.",
     "severity": "minor", "fix": "Mention that no message travels."}
  ]
}
```

Verdict `approved` (or `approved_with_notes`). A blocking finding with an `approved` verdict is
itself a failure — the gate says so. If the script is not ready, do not approve it; fix it and
re-run the gate.

## Gates

```bash
python3 <skill>/scripts/ys.py gate write_script
python3 <skill>/scripts/ys.py gate verify_script
python3 <skill>/scripts/ys.py check script/script.md     # just the word budget and placeholders
```

## Failure modes

- A script written before the claims are verified. It will contain the claim that did not survive.
- Padding to reach the word count. The gate cannot detect padding; the review can, and should.
- Approving with a blocking finding because re-running the gate is inconvenient.
