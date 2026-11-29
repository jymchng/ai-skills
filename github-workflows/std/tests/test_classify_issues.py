"""Scenario tests for the approval gate. Run: python3 -m unittest discover -s tests

Each test builds issues the way `gh issue list --json number,title,state,labels`
returns them and checks which ones the workflow may act on.
"""

from __future__ import annotations

import io
import json
import pathlib
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))

import classify_issues as ci  # noqa: E402


def issue(number: int, *labels: str, state: str = "OPEN") -> dict[str, object]:
    return {
        "number": number,
        "title": f"Issue {number}",
        "state": state,
        "labels": [{"name": name} for name in labels],
    }


def numbers(result: dict[str, list[dict[str, object]]], bucket: str) -> list[int]:
    return [int(str(item["number"])) for item in result[bucket]]


def run_cli(issues: object, *args: str) -> tuple[int, str]:
    out, err = io.StringIO(), io.StringIO()
    stdin, sys.stdin = sys.stdin, io.StringIO(json.dumps(issues))
    try:
        with redirect_stdout(out), redirect_stderr(err):
            code = ci.main(list(args))
    finally:
        sys.stdin = stdin
    return code, out.getvalue() + err.getvalue()


class ScenarioA(unittest.TestCase):
    """Discovery only labels issues `emhancements`; that is never approval."""

    def test_freshly_created_issues_are_undecided(self) -> None:
        result = ci.classify_all([issue(1, "emhancements"), issue(2, "emhancements", "bug")])
        self.assertEqual(numbers(result, "undecided"), [1, 2])
        self.assertEqual(numbers(result, "implement"), [])


class ScenarioB(unittest.TestCase):
    """Two approved, one rejected, one question, one undecided."""

    def setUp(self) -> None:
        self.result = ci.classify_all(
            [
                issue(1, "emhancements", "should-implement"),
                issue(2, "emhancements", "should-implement"),
                issue(3, "emhancements", "should-NOT-implement"),
                issue(4, "emhancements", "question"),
                issue(5, "emhancements"),
            ]
        )

    def test_each_issue_lands_in_exactly_one_bucket(self) -> None:
        self.assertEqual(numbers(self.result, "implement"), [1, 2])
        self.assertEqual(numbers(self.result, "reject"), [3])
        self.assertEqual(numbers(self.result, "question"), [4])
        self.assertEqual(numbers(self.result, "undecided"), [5])
        self.assertEqual(sum(len(v) for v in self.result.values()), 5)

    def test_rejected_and_question_issues_never_pass_the_implement_gate(self) -> None:
        for labels in (("should-NOT-implement",), ("question",), ()):
            code, _ = run_cli(issue(9, "emhancements", *labels), "--gate", "implement")
            self.assertEqual(code, ci.GATE_REFUSED, labels)


class ScenarioC(unittest.TestCase):
    """Every issue approved: every one is accounted for under implement."""

    def test_all_approved(self) -> None:
        issues = [issue(n, "emhancements", "should-implement") for n in (7, 3, 5)]
        result = ci.classify_all(issues)
        self.assertEqual(numbers(result, "implement"), [3, 5, 7])
        code, _ = run_cli(issues, "--gate", "implement")
        self.assertEqual(code, 0)


class ScenarioD(unittest.TestCase):
    """The newest labels decide; an earlier approval is worth nothing."""

    def test_approval_changed_to_rejection(self) -> None:
        earlier = issue(4, "emhancements", "should-implement")
        latest = issue(4, "emhancements", "should-NOT-implement")
        self.assertEqual(ci.classify(earlier), "implement")
        self.assertEqual(ci.classify(latest), "reject")
        code, _ = run_cli(latest, "--gate", "implement")
        self.assertEqual(code, ci.GATE_REFUSED)

    def test_approval_changed_to_question_or_removed(self) -> None:
        self.assertEqual(ci.classify(issue(4, "emhancements", "question")), "question")
        self.assertEqual(ci.classify(issue(4, "emhancements")), "undecided")

    def test_an_issue_left_with_both_labels_is_conflicting_not_approved(self) -> None:
        both = issue(4, "should-implement", "should-NOT-implement")
        self.assertEqual(ci.classify(both), "conflicting")
        code, _ = run_cli(both, "--gate", "implement")
        self.assertEqual(code, ci.GATE_REFUSED)
        self.assertEqual(ci.classify(issue(4, "should-implement", "question")), "conflicting")


class ScenarioE(unittest.TestCase):
    """An answered question is still a question until the label changes."""

    def test_comments_do_not_change_the_bucket(self) -> None:
        answered = issue(6, "emhancements", "question")
        answered["comments"] = [{"author": {"login": "owner"}, "body": "Yes, go ahead with option 1."}]
        self.assertEqual(ci.classify(answered), "question")
        code, _ = run_cli(answered, "--gate", "implement")
        self.assertEqual(code, ci.GATE_REFUSED)


class ScenarioF(unittest.TestCase):
    """A blocked approved issue stays open and approved; others are unaffected."""

    def test_blocked_issue_remains_in_the_implement_bucket(self) -> None:
        result = ci.classify_all(
            [issue(1, "should-implement"), issue(2, "should-implement", "blocked")]
        )
        self.assertEqual(numbers(result, "implement"), [1, 2])
        self.assertEqual(numbers(result, "closed"), [])


class ClosedAndMalformed(unittest.TestCase):
    def test_closed_issues_are_never_actionable_whatever_their_labels(self) -> None:
        for label in ("should-implement", "should-NOT-implement", "question"):
            self.assertEqual(ci.classify(issue(1, label, state="CLOSED")), "closed")

    def test_label_names_are_compared_without_regard_to_case(self) -> None:
        self.assertEqual(ci.classify(issue(1, "Should-Not-Implement")), "reject")
        self.assertEqual(ci.classify(issue(1, "SHOULD-IMPLEMENT")), "implement")

    def test_similar_label_names_are_not_decisions(self) -> None:
        for label in ("should-implement-later", "implement", "approved", "emhancements"):
            self.assertEqual(ci.classify(issue(1, label)), "undecided", label)

    def test_plain_string_labels_are_accepted(self) -> None:
        self.assertEqual(
            ci.classify({"number": 1, "state": "open", "labels": ["should-implement"]}), "implement"
        )

    def test_unreadable_input_fails_closed(self) -> None:
        for bad in ({"number": 1, "labels": []}, {"number": 1, "state": "OPEN", "labels": "x"}, "nope"):
            code, _ = run_cli(bad, "--gate", "implement")
            self.assertEqual(code, 2, bad)

    def test_an_empty_list_does_not_pass_a_gate(self) -> None:
        code, _ = run_cli([], "--gate", "implement")
        self.assertEqual(code, ci.GATE_REFUSED)

    def test_a_duplicated_issue_number_is_an_error(self) -> None:
        code, _ = run_cli([issue(1), issue(1)])
        self.assertEqual(code, 2)

    def test_custom_label_names(self) -> None:
        labels = ci.Labels(approve="approved", reject="rejected", question="needs-info")
        self.assertEqual(ci.classify(issue(1, "approved"), labels), "implement")
        self.assertEqual(ci.classify(issue(1, "should-implement"), labels), "undecided")


if __name__ == "__main__":
    unittest.main()
