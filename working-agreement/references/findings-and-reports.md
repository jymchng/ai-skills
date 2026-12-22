# Findings, decisions and reports

## Findings

Something learned that is only in a chat, a report or a scratch folder is lost. Write it
into the repository's documentation, in the same branch as the change it belongs to:

- the fact, one per entry;
- how it was found: measured, read in the code, or taken from documentation;
- the version it holds for;
- what the project did before, what changed, and the test that covers it.

Keep measured apart from inferred. Record negative results too: "checked, no difference"
saves the next person the work.

Check captures, logs and screenshots before you commit them. Replace home paths, host
names, user names and e-mail addresses with placeholders, and remove keys.

## Decisions

When the project departs on purpose from what it follows (a specification, another
product, an earlier design), that is the owner's decision. Record it in one document,
with the reason. Any other difference is a defect.

When the owner is away, do not stop for a question that has a sensible default: take the
default, record it, and mention it. Stop for what cannot be undone, costs money, is seen
by others, or touches security.

## Reports to the owner

- Start with what they most need to know.
- Say what happened. If tests failed, say which. If a step was skipped, say so. If it was
  your mistake, say that in one sentence and say what you did about it.
- Keep "done", "running" and "planned" apart. "The checks passed" needs a run you read.
- Give numbers you counted. If you cannot count something, do not invent a percentage.
- Use plain words and full sentences. No internal IDs without an explanation.
- If you need a decision, ask one clear question at the end, with your recommendation.
- Repeat an open question while it still matters. No answer is not a yes.

## When they are the only one who can do it

Give the exact commands, say what each one changes and how to see that it worked. Then
check what you can from your side, and say what you could not check.
