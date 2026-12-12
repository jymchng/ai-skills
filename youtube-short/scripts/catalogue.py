"""Read the committed animation-resource catalogue that selections and specs cite.

The review modules only need one thing from the catalogue: the set of ids that a
scene's `technology.catalogue_id` may name (plus the four "drawn by the shared
runtime" ids, which the review itself allows). Keeping that here means the two
review engines are copied verbatim from the workflow and carry no package import.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Mapping

#: The catalogue ships beside this module in the skill.
CATALOGUE_PATH = Path(__file__).resolve().parent.parent / "template" / "catalogue.json"

#: Ids that legitimately name no library: the scene is drawn by the shared
#: design system / runtime alone.
BUILTIN_TECHNOLOGIES: tuple[str, ...] = (
    "design-system",
    "builtin",
    "built-in",
    "runtime",
    "none",
)

#: The thirteen categories the catalogue covers. Slugs are stable and are what code
#: matches on; ``CATEGORY_LABELS`` carries the readable form.
CATEGORY_LABELS: dict[str, str] = {
    "react-animation": "React animation libraries",
    "js-animation": "JavaScript/TypeScript animation libraries",
    "css-animation": "CSS animation libraries",
    "svg-animation": "SVG animation tools",
    "canvas-animation": "Canvas animation libraries",
    "webgl-shader": "WebGL and shader resources",
    "three-d": "Three-dimensional animation libraries",
    "scientific-visualisation": "Scientific visualization tools",
    "data-visualisation": "Data visualization libraries",
    "inspiration-gallery": "Animation inspiration galleries",
    "component-library": "Reusable component libraries",
    "image-illustration": "Image and illustration resources",
    "typography-design": "Typography and design resources",
}

CATEGORIES: tuple[str, ...] = tuple(CATEGORY_LABELS)

#: The tier answers "what is this for?", not "how good is it".
TIERS: tuple[int, ...] = (1, 2, 3)

TIER_ROLES: dict[int, str] = {
    1: "animation implementation",
    2: "visual assets",
    3: "design inspiration",
}

#: Cost shape. Only ``free`` and ``free-with-attribution`` are usable without a
#: procurement decision, so the distinction has to be explicit.
COST_MODELS: tuple[str, ...] = (
    "free",
    "free-with-attribution",
    "freemium",
    "paid",
)


def load_catalogue(path: str | Path | None = None) -> dict[str, Any]:
    """Load the catalogue document, refusing anything that is not an object."""
    target = Path(path) if path is not None else CATALOGUE_PATH
    payload = json.loads(target.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"{target} is not a JSON object")
    return payload


def catalogue_ids(path: str | Path | None = None) -> frozenset[str]:
    """Return the catalogue's resource ids, or an empty set when it is unreadable.

    A broken catalogue must not turn every scene into a gate failure with a
    misleading reason, so the failure surfaces at the point that needs it.
    """
    try:
        payload = load_catalogue(path)
    except (OSError, ValueError):
        return frozenset()
    raw = payload.get("resources") if isinstance(payload, Mapping) else None
    entries = raw if isinstance(raw, list) else []
    return frozenset(
        str(entry.get("id", "")).strip()
        for entry in entries
        if isinstance(entry, Mapping) and str(entry.get("id", "")).strip()
    )
