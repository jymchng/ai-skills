"""Catalogue-first resource selection for a scene brief.

Before a scene's technology is researched, it is *chosen*: the catalogue already
records which animation resources exist, what they can draw, how their bytes
arrive and what they cost.  This module turns that knowledge into a ranked
shortlist for one scene, so the workflow reuses what is already known instead of
re-discovering the same sites on every production.

Three properties are deliberate.

*Pure and deterministic.*  ``select_resources`` is a function of its two
arguments and nothing else: no clock, no randomness, no network, no file reads,
no mutation of the catalogue it is handed.  Entries are sorted by id before
ranking, so the same brief against the same catalogue yields byte-identical
output even if the input list arrives in a different order or the process runs
under a different hash seed.  That is what makes a storyboard reproducible.

*Explainable.*  A shortlist nobody can justify is a shortlist nobody can trust.
Every candidate carries the integer score and the list of reasons that produced
it, and every rejection is counted against the filter that rejected it, so
"nothing fits" can be reported as the specific mismatch it is.

*Honest about failure.*  ``needs_research`` is raised only when no catalogue
entry satisfies the brief.  It is not a hint to look around: it means the
catalogue cannot draw this scene and the workflow must go and find something
that can, which is an explicit, recorded decision rather than a silent fallback.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any, Iterable, Mapping, Sequence

from catalogue import (
    CATEGORIES,
    COST_MODELS,
    TIERS,
    TIER_ROLES,
    load_catalogue,
)

# --------------------------------------------------------------------- intent ---
@dataclass(frozen=True)
class IntentSpec:
    """What a kind of explanation needs from a drawing technology."""

    label: str
    preferred_categories: tuple[str, ...]
    capability_tokens: tuple[str, ...]
    #: When set, the intent only accepts these tiers.  A "look and feel" scene
    #: wants design material, so a tier-1 rendering library is not a candidate
    #: no matter how well engineered it is.
    preferred_tiers: tuple[int, ...] = ()


#: Closed vocabulary of pedagogical intents.  Free-text intent would make the
#: ranking depend on wording rather than on the scene's actual job, so the brief
#: names one of these and the mapping lives here, in one reviewable table.
PEDAGOGICAL_INTENTS: dict[str, IntentSpec] = {
    "explain-structure": IntentSpec(
        label="exploded or cutaway view of the parts and how they fit",
        preferred_categories=("three-d", "svg-animation", "canvas-animation", "component-library"),
        capability_tokens=("scene graph", "mesh", "path", "diagram", "svg"),
    ),
    "explain-motion": IntentSpec(
        label="a thing moving along a path, with easing and timing made visible",
        preferred_categories=("js-animation", "react-animation", "css-animation"),
        capability_tokens=("timeline", "easing", "stagger", "motion path", "animate"),
    ),
    "explain-equation": IntentSpec(
        label="mathematical notation set accurately and legibly",
        preferred_categories=("typography-design",),
        capability_tokens=("tex", "mathml", "notation", "equation"),
    ),
    "explain-quantity": IntentSpec(
        label="quantitative comparison with honest axes and scales",
        preferred_categories=("data-visualisation", "scientific-visualisation"),
        capability_tokens=("axes", "scale", "ticks", "chart", "heatmap"),
    ),
    "explain-physics": IntentSpec(
        label="forces, collisions and constrained bodies",
        preferred_categories=("canvas-animation", "three-d"),
        capability_tokens=("physics", "collision", "rigid-body", "force", "constraint"),
    ),
    "explain-field": IntentSpec(
        label="continuous fields, noise and light rendered per pixel",
        preferred_categories=("webgl-shader",),
        capability_tokens=("shader", "glsl", "fragment", "noise", "gradient"),
    ),
    "explain-sequence": IntentSpec(
        label="an ordered sequence of states, seekable to any timestamp",
        preferred_categories=("js-animation", "three-d", "react-animation"),
        capability_tokens=("timeline", "keyframe", "seek", "sequence", "frame"),
    ),
    "set-look-and-feel": IntentSpec(
        label="palette, type and layout references for the design, not the drawing",
        preferred_categories=("inspiration-gallery", "typography-design", "image-illustration"),
        capability_tokens=("palette", "contrast", "preview", "type", "layout"),
        # Design material, by definition, is not the thing that renders frames.
        preferred_tiers=(2, 3),
    ),
}

INTENT_KEYS: tuple[str, ...] = tuple(PEDAGOGICAL_INTENTS)

#: Scoring weights, all integers so the total is exact and reproducible.
WEIGHTS: dict[str, int] = {
    "intent_category": 30,
    "required_category": 20,
    "technology": 12,
    "capability_token": 9,
    "tier": 10,
    "automation": 8,
    "react": 6,
    "chromium_renderable": 4,
    "asset_download": 3,
    "free": 3,
}
#: Per-bucket caps keep a single verbose capability list from dominating.
CAPS: dict[str, int] = {
    "technology": 24,
    "capability_token": 27,
    "required_category": 20,
}

#: Cost models that need no procurement decision, most preferred first.
DEFAULT_COST_MODELS: tuple[str, ...] = ("free", "free-with-attribution")

#: React compatibility levels that mean "can be mounted in a React scene".
REACT_USABLE: tuple[str, ...] = ("first-class", "compatible")


# ---------------------------------------------------------------------- brief ---
@dataclass(frozen=True)
class SceneBrief:
    """What one scene needs.  Every field is a plain value, so a brief can be
    serialised into a storyboard and compared across runs."""

    scene_id: str
    required_categories: tuple[str, ...] = ()
    intent: str = ""
    technologies: tuple[str, ...] = ()
    tier_preference: tuple[int, ...] = TIERS
    max_tier: int = 3
    allowed_cost_models: tuple[str, ...] = DEFAULT_COST_MODELS
    #: A *filter*, not a preference: leave it off unless the scene really must
    #: render this technology in a browser.  Design references are useful
    #: precisely because they are looked at, not mounted, and Nicelydone and
    #: Realtime Colors record ``chromium_renderable: false`` for that reason.
    require_chromium_renderable: bool = False
    require_react: bool = False
    needs_automation: bool = False
    limit: int = 5

    def __post_init__(self) -> None:
        if not self.scene_id.strip():
            raise ValueError("scene_id must not be empty")
        if self.intent and self.intent not in PEDAGOGICAL_INTENTS:
            raise ValueError(
                f"unknown intent {self.intent!r}; expected one of {', '.join(INTENT_KEYS)}"
            )
        unknown = [c for c in self.required_categories if c not in CATEGORIES]
        if unknown:
            raise ValueError(f"unknown categories {unknown!r}")
        bad_tiers = [t for t in self.tier_preference if t not in TIERS]
        if bad_tiers:
            raise ValueError(f"unknown tiers {bad_tiers!r}")
        if self.max_tier not in TIERS:
            raise ValueError(f"unknown max_tier {self.max_tier!r}")
        bad_costs = [c for c in self.allowed_cost_models if c not in COST_MODELS]
        if bad_costs:
            raise ValueError(f"unknown cost models {bad_costs!r}")
        if self.limit < 1:
            raise ValueError("limit must be at least 1")

    @classmethod
    def from_mapping(cls, payload: Mapping[str, Any]) -> "SceneBrief":
        """Build a brief from the storyboard's JSON, tolerating lists for tuples."""
        known = {f for f in cls.__dataclass_fields__}  # type: ignore[attr-defined]
        unknown = sorted(set(payload) - known)
        if unknown:
            raise ValueError(f"unknown brief fields {unknown!r}")
        kwargs: dict[str, Any] = {}
        for key, value in payload.items():
            if key in {"required_categories", "technologies", "tier_preference",
                       "allowed_cost_models"}:
                kwargs[key] = tuple(value)
            else:
                kwargs[key] = value
        return cls(**kwargs)


# ------------------------------------------------------------------ selection ---
@dataclass(frozen=True)
class Candidate:
    """One ranked resource, with the arithmetic that put it there."""

    id: str
    name: str
    tier: int
    category: str
    score: int
    reasons: tuple[str, ...]
    access_model: str
    automation_status: str
    cost_model: str
    technologies: tuple[str, ...]
    capabilities: tuple[str, ...]
    website: str
    docs_url: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "tier": self.tier,
            "tier_role": TIER_ROLES.get(self.tier, ""),
            "category": self.category,
            "score": self.score,
            "reasons": list(self.reasons),
            "access_model": self.access_model,
            "automation_status": self.automation_status,
            "cost_model": self.cost_model,
            "technologies": list(self.technologies),
            "capabilities": list(self.capabilities),
            "website": self.website,
            "docs_url": self.docs_url,
        }


@dataclass(frozen=True)
class SelectionResult:
    """The ranked shortlist for one brief, plus why everything else was dropped."""

    scene_id: str
    ranked: tuple[Candidate, ...]
    considered: int
    rejections: Mapping[str, int] = field(default_factory=dict)
    needs_research: bool = False
    reason: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "scene_id": self.scene_id,
            "considered": self.considered,
            "ranked": [candidate.to_dict() for candidate in self.ranked],
            "rejections": dict(sorted(self.rejections.items())),
            "needs_research": self.needs_research,
            "reason": self.reason,
        }

    def ids(self) -> tuple[str, ...]:
        return tuple(candidate.id for candidate in self.ranked)


def _norm(value: str) -> str:
    return " ".join(value.strip().lower().split())


def _matches_token(capability: str, token: str) -> bool:
    """Whole-word match that tolerates a plural, so ``tex`` never hits ``text``
    and ``scale`` still finds ``scales``."""
    pattern = rf"(?<![a-z0-9]){re.escape(token)}s?(?![a-z0-9])"
    return re.search(pattern, capability.lower()) is not None


def _entries(payload: Any) -> list[Mapping[str, Any]]:
    """Return the catalogue's entries, sorted by id so input order cannot matter."""
    resources: Iterable[Any]
    if isinstance(payload, Mapping):
        resources = payload.get("resources") or ()
    else:
        resources = payload
    entries = [entry for entry in resources if isinstance(entry, Mapping)]
    return sorted(entries, key=lambda entry: str(entry.get("id", "")))


def _reject_reason(entry: Mapping[str, Any], brief: SceneBrief) -> str:
    """Return the first filter this entry fails, in a fixed order, or ``""``.

    A fixed order matters: the reported reason must not depend on which
    constraint the iteration happened to reach first.
    """
    if brief.required_categories and entry["category"] not in brief.required_categories:
        return "category"
    if entry["tier"] > brief.max_tier or entry["tier"] not in brief.tier_preference:
        return "tier"
    intent = PEDAGOGICAL_INTENTS.get(brief.intent) if brief.intent else None
    if intent and intent.preferred_tiers and entry["tier"] not in intent.preferred_tiers:
        return "intent_tier"
    if entry["cost_model"] not in brief.allowed_cost_models:
        return "cost_model"
    if brief.require_chromium_renderable and not entry["chromium_renderable"]:
        return "chromium_renderable"
    if brief.require_react and entry["react_compatibility"] not in REACT_USABLE:
        return "react_compatibility"
    if brief.needs_automation and not entry["programmatic_access"]:
        return "programmatic_access"
    return ""


def _score(entry: Mapping[str, Any], brief: SceneBrief) -> tuple[int, tuple[str, ...]]:
    """Score one eligible entry and explain every point it earned."""
    score = 0
    reasons: list[str] = []
    intent = PEDAGOGICAL_INTENTS.get(brief.intent) if brief.intent else None

    if intent and entry["category"] in intent.preferred_categories:
        rank = intent.preferred_categories.index(entry["category"])
        points = WEIGHTS["intent_category"] - 5 * rank
        score += points
        reasons.append(f"+{points} intent category {entry['category']}")

    if brief.required_categories and entry["category"] in brief.required_categories:
        rank = brief.required_categories.index(entry["category"])
        points = min(WEIGHTS["required_category"] - 4 * rank, CAPS["required_category"])
        if points > 0:
            score += points
            reasons.append(f"+{points} requested category {entry['category']} (choice {rank + 1})")

    entry_techs = {_norm(technology) for technology in entry["technologies"]}
    wanted = {_norm(technology) for technology in brief.technologies}
    matched = sorted(wanted & entry_techs)
    if matched:
        points = min(WEIGHTS["technology"] * len(matched), CAPS["technology"])
        score += points
        reasons.append(f"+{points} technology {'/'.join(matched)}")

    if intent:
        hits = sorted(
            {
                token
                for token in intent.capability_tokens
                for capability in entry["capabilities"]
                if _matches_token(capability, token)
            }
        )
        if hits:
            points = min(WEIGHTS["capability_token"] * len(hits), CAPS["capability_token"])
            score += points
            reasons.append(f"+{points} capability {'/'.join(hits)}")

    if entry["tier"] in brief.tier_preference:
        rank = brief.tier_preference.index(entry["tier"])
        points = max(WEIGHTS["tier"] - 3 * rank, 0)
        if points > 0:
            score += points
            reasons.append(f"+{points} tier {entry['tier']} ({TIER_ROLES.get(entry['tier'], '')})")

    if entry["automation_status"] == "automated":
        score += WEIGHTS["automation"]
        reasons.append(f"+{WEIGHTS['automation']} automated access")
    elif entry["automation_status"] == "semi-automated":
        half = WEIGHTS["automation"] // 2
        score += half
        reasons.append(f"+{half} semi-automated access")

    if entry["react_compatibility"] == "first-class":
        score += WEIGHTS["react"]
        reasons.append(f"+{WEIGHTS['react']} first-class React")
    elif entry["react_compatibility"] == "compatible":
        half = WEIGHTS["react"] // 2
        score += half
        reasons.append(f"+{half} React-compatible")

    if entry["chromium_renderable"]:
        score += WEIGHTS["chromium_renderable"]
        reasons.append(f"+{WEIGHTS['chromium_renderable']} renders in Chromium")

    if entry["asset_download"]:
        score += WEIGHTS["asset_download"]
        reasons.append(f"+{WEIGHTS['asset_download']} ships downloadable assets")

    if entry["cost_model"] == "free":
        score += WEIGHTS["free"]
        reasons.append(f"+{WEIGHTS['free']} free")

    return score, tuple(reasons)


def _candidate(entry: Mapping[str, Any], score: int, reasons: tuple[str, ...]) -> Candidate:
    return Candidate(
        id=str(entry["id"]),
        name=str(entry["name"]),
        tier=int(entry["tier"]),
        category=str(entry["category"]),
        score=score,
        reasons=reasons,
        access_model=str(entry["access_model"]),
        automation_status=str(entry["automation_status"]),
        cost_model=str(entry["cost_model"]),
        technologies=tuple(str(technology) for technology in entry["technologies"]),
        capabilities=tuple(str(capability) for capability in entry["capabilities"]),
        website=str(entry["website"]),
        docs_url=str(entry["docs_url"]),
    )


def select_resources(
    catalogue: Any,
    brief: SceneBrief,
    *,
    entries: Sequence[Mapping[str, Any]] | None = None,
) -> SelectionResult:
    """Rank the catalogue for *brief*.  Pure: same inputs, same output, always.

    Args:
        catalogue: the loaded catalogue payload (or a bare list of entries).
        brief: what the scene needs.
        entries: optional pre-filtered entry sequence; used by callers that have
            already narrowed the catalogue, and kept out of the brief so the
            brief stays a description of the scene rather than of the query.

    Returns:
        A :class:`SelectionResult` whose ``ranked`` tuple is ordered by
        descending score, then tier, then id — never by insertion order — and
        whose ``needs_research`` flag is true only when nothing was eligible.
    """
    pool = sorted(entries, key=lambda entry: str(entry.get("id", ""))) if entries is not None else _entries(catalogue)
    rejections: dict[str, int] = {}
    scored: list[tuple[int, tuple[str, ...], Mapping[str, Any]]] = []

    for entry in pool:
        reason = _reject_reason(entry, brief)
        if reason:
            rejections[reason] = rejections.get(reason, 0) + 1
            continue
        score, reasons = _score(entry, brief)
        scored.append((score, reasons, entry))

    scored.sort(key=lambda item: (-item[0], int(item[2]["tier"]), str(item[2]["id"])))
    ranked = tuple(_candidate(entry, score, reasons) for score, reasons, entry in scored[: brief.limit])

    if ranked:
        return SelectionResult(
            scene_id=brief.scene_id,
            ranked=ranked,
            considered=len(pool),
            rejections=rejections,
            needs_research=False,
            reason=f"{len(scored)} of {len(pool)} catalogue entries satisfy the brief",
        )

    return SelectionResult(
        scene_id=brief.scene_id,
        ranked=(),
        considered=len(pool),
        rejections=rejections,
        needs_research=True,
        reason=_no_match_reason(brief, pool, rejections),
    )


def _no_match_reason(
    brief: SceneBrief, pool: Sequence[Mapping[str, Any]], rejections: Mapping[str, int]
) -> str:
    """Say precisely what the catalogue could not supply."""
    if not pool:
        return "the catalogue is empty, so nothing can be selected"
    detail = ", ".join(f"{name}={count}" for name, count in sorted(rejections.items()))
    parts = [
        f"no catalogue entry satisfies scene {brief.scene_id!r}",
        f"considered {len(pool)} entries and rejected them by {detail}",
    ]
    if brief.required_categories:
        parts.append(f"required categories {list(brief.required_categories)}")
    if brief.intent:
        parts.append(f"intent {brief.intent!r}")
    if brief.needs_automation:
        parts.append("automation was required")
    return "; ".join(parts) + "; new research is required"


def select_from_path(brief: SceneBrief, path: Any | None = None) -> SelectionResult:
    """Convenience wrapper that loads the committed catalogue, then selects."""
    return select_resources(load_catalogue(path), brief)


def catalogue_categories() -> tuple[str, ...]:
    """The category vocabulary a brief may ask for, for prompt rendering."""
    return CATEGORIES
