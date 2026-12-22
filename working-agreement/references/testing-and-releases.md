# Tests, CI and releases

## What runs where

| Where | What |
| --- | --- |
| Implementer, locally | format, lint, build, and the tests of the code they changed |
| Integration owner, before pushing a merge | the same for everything the merge changed, and the cheap repository-wide checks |
| CI | the full suite, once per change to the release branch |

This keeps a shared machine usable and makes CI the one place that decides. It works only
if CI is complete: anything the release needs and CI does not check is a gap in CI. Close
it with a test. If the repository has no CI, run the full suite locally before a merge or
a release, and say so.

## Reading results

- Look for the failures by name. The last lines of a long log can hide them.
- Keep the exit code of the test command. In `test | tail`, the code is that of `tail`.
- A new test for a fix must fail on the old code. Check that it does.
- A timeout is not a pass. Neither is "no tests to run".

## Failing and flaky tests

A flaky test is a bug in the product or in the test. Find out which:

1. Read the failure and the code it points to.
2. Find the order of events that produces it.
3. Write a test that forces that order.
4. Fix the cause.

Never skip it, raise a limit without a reason, add a retry, or re-run CI until it is
green. A slow machine can be the reason; show that with a measurement before you say so.

The release branch stays green. If it turns red, that comes before the next merge.

## Releases

Release only when the owner asked for it or gave standing permission.

1. Choose the next version by the repository's scheme. Check that its tag does not exist.
2. Update every place that holds the version, and the changelog. Write the changelog for
   users: what changes for them, and what they have to do.
3. Push the release commit and wait for **its** CI run.
4. Push nothing else to the release branch until the tag is made. Many CI setups cancel a
   run when a newer push arrives.
5. When CI passed for exactly that commit, tag it and push the tag.
6. Watch the release workflow. Then check that the published release has its files and
   notes.

If CI fails, nothing is tagged: fix the cause and go back to step 3 with the new commit.

If the release workflow fails before anything was published, delete the tag and the
unfinished release, fix the cause, and tag the same version again. A version that was
published is never moved or replaced: fix it with a new version.
