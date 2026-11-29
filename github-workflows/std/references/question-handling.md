# Handling `question` issues

The user has said: "I cannot decide yet." Your job is to make the decision easy,
then wait.

## Procedure, per issue

1. Re-fetch the issue with its comments. Confirm it is open and carries exactly
   `question`.
2. Read the body and every comment. Work out what is unclear: the user may have
   said it in a comment, or the proposal itself may leave a choice open.
3. **Check whether you have already asked.** If your last comment asks questions
   and the user has not replied since, do not post again. Report it as "awaiting
   reply".
4. If the user has replied since your last questions, go to "When the user
   answers" below.
5. Try to answer each open point from the repository first. Re-read the code,
   the tests and the documentation. Anything the repository settles is not a
   question for the user: state the answer and its evidence instead.
6. What remains are decisions only the user can make. Write them with
   `templates/clarification-comment.md` and post one comment.

## What a good question looks like

| Property | Meaning |
|---|---|
| Specific | Names the exact behaviour or choice |
| Concise | One decision per question; three questions is plenty, five is the limit |
| Actionable | The user can answer in a line |
| Contextualised | Says why it matters and what depends on it |
| Material | The answer changes what would be built. If it does not, do not ask |

Offer alternatives with their consequences when there are a few clear options,
and say which you would recommend and why. Example:

> **Clarification required: configuration inheritance**
>
> The proposal does not say whether child configurations inherit parent
> settings. Should the implementation:
>
> 1. Inherit all parent settings automatically?
> 2. Inherit only settings explicitly marked inheritable?
> 3. Require every child to be configured independently?
>
> Option 1 is the smallest change but alters behaviour for existing nested
> configurations (`config/loader.py:88`). Option 2 is backwards compatible.
> I recommend option 2.
>
> Please reply here, then label the issue `should-implement` or
> `should-NOT-implement` when you have decided.

Do not ask:

- what the code already tells you;
- for permission to implement (that is what the label is for);
- open-ended "any thoughts?" questions.

## After commenting

- Do not implement the issue, or any part of it.
- Do not close it.
- Do not remove or change the `question` label. It is the user's.
- Report the issue as "questions posted", with the comment link.

## When the user answers

An answer is information. It is not approval.

0. Re-fetch the issue first: the user may have changed the label when replying.
1. Read the reply and incorporate it: if it settles the open points, post one
   comment summarising the agreed behaviour. If it changes the scope and the
   issue is not labelled `should-implement`, update the acceptance criteria in
   the issue body and say in the comment that you did. If the issue is already
   `should-implement`, do not edit its criteria: put the proposed wording in the
   comment and ask the user to confirm it.
2. If the reply raises new questions, ask them.
3. Check the labels as they are now:

| Labels now | Do |
|---|---|
| Still `question` | Do not implement. Tell the user the issue is ready for their decision and needs `should-implement` or `should-NOT-implement` |
| `should-implement` (and `question` removed) | It is approved: it enters implementation through the normal gate |
| `should-NOT-implement` | Close it as rejected |
| Both `question` and another decision label | Conflicting: do nothing and ask the user to remove one |

A reply that says "yes, go ahead" while the label is still `question` does not
start implementation. Say so plainly and ask for the label.

## Quality gate

- [ ] Every question is one the repository could not answer.
- [ ] Each question states what depends on the answer.
- [ ] One comment per round; no repeat while awaiting a reply.
- [ ] The issue is still open and still labelled `question`.
