#!/usr/bin/env python3
"""Classify GitHub issues by their decision label.

Reads the JSON that ``gh issue list --json number,title,state,labels`` (or
``gh issue view N --json number,title,state,labels``) prints, and says what the
workflow is allowed to do with each issue. Standard library only.

    gh issue list --state all --label emhancements --limit 500 \
        --json number,title,state,labels | python3 classify_issues.py

    gh issue view 42 --json number,title,state,labels \
        | python3 classify_issues.py --gate implement

Buckets:
    implement    open, carries the approve label and no other decision label
    reject       open, carries the reject label and no other decision label
    question     open, carries the question label and no other decision label
    undecided    open, carries no decision label: do nothing
    conflicting  open, carries more than one decision label: do nothing, report
    closed       already closed: do nothing

``--gate BUCKET`` is for the check made immediately before acting on one issue:
it exits 0 only when every issue read is in that bucket, and 3 otherwise.
"""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass

BUCKETS = ("implement", "reject", "question", "undecided", "conflicting", "closed")
GATE_REFUSED = 3


@dataclass(frozen=True)
class Labels:
    """The label names this workflow reads. Compared without regard to case."""

    approve: str = "should-implement"
    reject: str = "should-NOT-implement"
    question: str = "question"

    def decisions(self) -> dict[str, str]:
        return {
            self.approve.casefold(): "implement",
            self.reject.casefold(): "reject",
            self.question.casefold(): "question",
        }


def label_names(issue: dict[str, object]) -> list[str]:
    """Label names of one issue, accepting gh's objects or plain strings."""
    raw = issue.get("labels") or []
    if not isinstance(raw, list):
        raise ValueError(f"issue {issue.get('number')}: 'labels' is not a list")
    names: list[str] = []
    for item in raw:
        if isinstance(item, str):
            names.append(item)
        elif isinstance(item, dict) and isinstance(item.get("name"), str):
            names.append(item["name"])
        else:
            raise ValueError(f"issue {issue.get('number')}: unreadable label {item!r}")
    return names


def classify(issue: dict[str, object], labels: Labels = Labels()) -> str:
    """Return the bucket for one issue. A closed issue is never actionable."""
    state = str(issue.get("state", "")).casefold()
    if state not in {"open", "closed"}:
        raise ValueError(f"issue {issue.get('number')}: unknown state {issue.get('state')!r}")
    if state == "closed":
        return "closed"
    decisions = labels.decisions()
    found = {decisions[name.casefold()] for name in label_names(issue) if name.casefold() in decisions}
    if not found:
        return "undecided"
    if len(found) > 1:
        return "conflicting"
    return next(iter(found))


def classify_all(
    issues: list[dict[str, object]], labels: Labels = Labels()
) -> dict[str, list[dict[str, object]]]:
    """Group issues by bucket, each list ordered by issue number."""
    result: dict[str, list[dict[str, object]]] = {bucket: [] for bucket in BUCKETS}
    seen: set[int] = set()
    for issue in issues:
        number = issue.get("number")
        if not isinstance(number, int) or isinstance(number, bool):
            raise ValueError(f"issue without an integer number: {issue!r}")
        if number in seen:
            raise ValueError(f"issue {number} appears twice in the input")
        seen.add(number)
        result[classify(issue, labels)].append(
            {
                "number": number,
                "title": str(issue.get("title", "")),
                "state": str(issue.get("state", "")),
                "labels": label_names(issue),
            }
        )
    for bucket in result.values():
        bucket.sort(key=lambda item: int(str(item["number"])))
    return result


ACTIONS = {
    "implement": "implement, verify, then close",
    "reject": "close with a rejection comment; never implement",
    "question": "post clarification questions; never implement or close",
    "undecided": "leave untouched",
    "conflicting": "leave untouched and report the conflicting labels",
    "closed": "leave untouched",
}


def render(result: dict[str, list[dict[str, object]]]) -> str:
    lines: list[str] = []
    for bucket in BUCKETS:
        items = result[bucket]
        lines.append(f"{bucket} ({len(items)}): {ACTIONS[bucket]}")
        for item in items:
            shown = ", ".join(str(name) for name in item["labels"]) or "no labels"  # type: ignore[union-attr]
            lines.append(f"  #{item['number']} {item['title']} [{shown}]")
    return "\n".join(lines)


def load(text: str) -> list[dict[str, object]]:
    data = json.loads(text)
    if isinstance(data, dict):
        data = [data]
    if not isinstance(data, list) or not all(isinstance(item, dict) for item in data):
        raise ValueError("expected a JSON issue object or a list of them")
    return data


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("file", nargs="?", help="JSON file; standard input when omitted")
    parser.add_argument("--approve-label", default=Labels.approve)
    parser.add_argument("--reject-label", default=Labels.reject)
    parser.add_argument("--question-label", default=Labels.question)
    parser.add_argument("--json", action="store_true", help="print JSON instead of text")
    parser.add_argument(
        "--gate",
        choices=BUCKETS,
        help="exit 0 only if every issue read is in this bucket, else exit 3",
    )
    args = parser.parse_args(argv)
    labels = Labels(args.approve_label, args.reject_label, args.question_label)
    try:
        text = open(args.file, encoding="utf-8").read() if args.file else sys.stdin.read()
        result = classify_all(load(text), labels)
    except (OSError, ValueError) as exc:
        # Unreadable input is never a reason to act: fail closed.
        print(f"classify_issues: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2) if args.json else render(result))
    if args.gate is None:
        return 0
    total = sum(len(items) for items in result.values())
    if total and len(result[args.gate]) == total:
        return 0
    print(f"gate '{args.gate}' refused: not every issue is in that bucket", file=sys.stderr)
    return GATE_REFUSED


if __name__ == "__main__":
    raise SystemExit(main())
