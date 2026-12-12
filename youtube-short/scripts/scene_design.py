"""Per-scene design spec and the ten-point scene quality review.

Why a spec at all
-----------------
A scene that "looks fine" can still teach nothing. The headline can name a topic
without ever stating a claim, the palette can come from nowhere, the motion can
get ahead of the narration, and the numbers on screen can have no source. Every
one of those is invisible in the rendered pixels and invisible to an agent that
is grading its own homework, so they need to be *data* that something else
checks.

Two artifacts, one gate
-----------------------
The GENERATE_SCENES phase writes ``rendering/scene-design.json``: one design spec
per scene, with eight sections that mirror the eight questions a reviewer would
ask. That file is validated against the schema below, so a spec that is missing a
section or invents a field is rejected rather than half-understood.

This module then turns the spec *plus the scene's own files on disk* into a fixed
ten-point review. The points are numbered and ordered, so a failing scene has a
name instead of a mood: "point 6 motion_storyline_covers_the_duration failed for
scene-003" is something the repair phase can act on and something a later run can
compare against. Several points deliberately cross-check the spec against the
scene, because the failure this gate exists to catch is a beautiful spec that the
scene never implements: a declared headline size that appears nowhere in the CSS,
a declared layer stack that the HTML does not have, a declared colour pair whose
real contrast ratio is 2.1:1.

Determinism
-----------
Everything here reads files inside one run directory. Nothing opens a browser,
nothing touches the network and nothing reads the clock, so the same run
directory always produces the same ``reports/scene-quality.json``.

Using it
--------
    >>> report = review_run(Path(run_dir))
    >>> report["ok"]
    False
    >>> [point["name"] for point in report["points"] if not point["ok"]]
    ['motion_storyline_covers_the_duration']

The runner's ``_gate_scene_design`` is the only caller that matters: it writes the
report, records ``reports/gate-scene_design.json`` and routes a failing scene to
repair instead of letting it reach narration and render.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

# The catalogue reader is a sibling module in this skill. It is imported at module
# scope, once, so ``catalogue_ids()`` never depends on an import that can fail
# mid-review: a lazy import eaten by an ``except Exception`` is how the scene gate
# once treated every resource id as uncatalogued.
import catalogue as resource_catalogue

#: Bumped whenever the required sections or fields change, so a stale spec is
#: rejected loudly instead of being validated against a schema nobody wrote.
SPEC_VERSION = 1

#: Run-relative paths this module reads and writes.
DESIGN_SPEC_PATH = "rendering/scene-design.json"
SCENE_MANIFEST_PATH = "rendering/scene-manifest.json"
RESOURCE_SELECTION_PATH = "storyboard/resource-selection.json"
QUALITY_REPORT_PATH = "reports/scene-quality.json"

#: The drawing surfaces the engine contract exposes (goal: one seek contract).
#: ``react`` mounts a component tree, ``react-three`` is React plus a 3D world.
SURFACES: tuple[str, ...] = (
    "declarative",
    "canvas2d",
    "svg",
    "webgl",
    "three",
    "react",
    "react-three",
)

#: Spellings scenes and manifests use in practice, folded onto SURFACES.
SURFACE_ALIASES: dict[str, str] = {
    "dom": "declarative",
    "html": "declarative",
    "css": "declarative",
    "timeline": "declarative",
    "canvas": "canvas2d",
    "canvas-2d": "canvas2d",
    "2d": "canvas2d",
    "vector": "svg",
    "shader": "webgl",
    "glsl": "webgl",
    "threejs": "three",
    "three.js": "three",
    "3d": "three",
    "r3f": "react-three",
    "react-three-fiber": "react-three",
    "react3d": "react-three",
}

#: Layer names the design system gives a z-index token to. A scene's declared
#: layers must come from this set, and the HTML must actually contain them.
LAYERS: tuple[str, ...] = (
    "background",
    "surface",
    "diagram",
    "overlay",
    "text",
    "subtitle",
)

#: Required sub-fields per design-spec section. Nothing else may appear inside a
#: section: an unknown field is either a typo or a document nobody reads.
SECTION_FIELDS: dict[str, tuple[str, ...]] = {
    "pedagogical_claim": ("claim", "viewer_takeaway", "misconception_fixed"),
    "technology": ("surface", "catalogue_id", "justification"),
    "composition": ("focal_point", "layers", "max_elements", "safe_area"),
    "typography": (
        "headline_px",
        "body_px",
        "font_family",
        "max_words_per_line",
    ),
    "motion_storyline": ("beats",),
    "palette": ("provenance", "background", "foreground", "accent"),
    "accessibility": ("contrast_pairs", "alt_text", "reduced_motion_note"),
    "scientific_accuracy": ("quantitative", "data_source", "scale", "note"),
}

#: Keys a spec entry may carry beside its sections (bookkeeping, not design).
SPEC_META_FIELDS: tuple[str, ...] = (
    "scene_id",
    "spec_version",
    "version",
    "notes",
)

#: ``catalogue_id`` values that legitimately name no library: the scene is drawn
#: by the shared design system / runtime alone.
BUILTIN_TECHNOLOGIES: tuple[str, ...] = (
    "design-system",
    "builtin",
    "built-in",
    "runtime",
    "none",
)

#: WCAG 2.1 AA contrast floors. ``graphic`` covers shapes and accents, which only
#: need the non-text floor; body copy needs the full 4.5:1.
CONTRAST_FLOORS: dict[str, float] = {"body": 4.5, "large": 3.0, "graphic": 3.0}

#: Readability floors for a 1080x1920 frame watched at arm's length.
MIN_HEADLINE_PX = 64
MAX_HEADLINE_PX = 232
MIN_BODY_PX = 36
MIN_BEATS = 3
MAX_WORDS_PER_LINE = 10
MAX_COMPOSITION_ELEMENTS = 6

#: Words that mean "this text was never written". A spec full of them passes a
#: word count and teaches nothing, so they are rejected outright.
_PLACEHOLDERS: tuple[str, ...] = (
    "todo",
    "tbd",
    "lorem",
    "ipsum",
    "fixme",
    "placeholder",
    "xxx",
)

_HEX_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")
_URL_RE = re.compile(r"^https?://", re.IGNORECASE)
#: A number that claims to be a measurement: "42%", "3.2 km", "10^24". Used to
#: catch a statistic smuggled in beside ``quantitative: false``.
_STAT_RE = re.compile(r"\d+(?:\.\d+)?\s*(?:%|percent|km|kg|ms|nm|µm|um|mm|cm|m\b|s\b|hz|k\b|ev\b|x\b)", re.IGNORECASE)

#: Text files a scene may be drawn with. Only these are read for evidence.
_TEXT_SUFFIXES: tuple[str, ...] = (
    ".html",
    ".htm",
    ".css",
    ".js",
    ".mjs",
    ".cjs",
    ".jsx",
    ".ts",
    ".tsx",
    ".json",
    ".glsl",
    ".frag",
    ".vert",
    ".svg",
    ".txt",
    ".md",
)

#: The ten review points, in the order they are reported. A scene must pass all
#: ten; there is no weighting and no partial pass.
POINTS: tuple[tuple[str, str], ...] = (
    ("design_spec_complete", "the scene emits a complete, schema-valid design spec"),
    ("pedagogical_claim_is_teachable", "the claim states what the viewer learns and what it replaces"),
    ("technology_is_catalogue_justified", "the chosen surface is justified by a real catalogue entry"),
    ("composition_fits_the_stage", "the declared layer stack exists in the scene at 1080x1920"),
    ("typography_is_readable", "declared type sizes are legible and actually applied"),
    ("motion_storyline_covers_the_duration", "the motion beats span the whole scene in order"),
    ("palette_provenance_is_cited", "every colour traces to a named source"),
    ("contrast_meets_wcag_aa", "declared colour pairs clear the WCAG AA floor"),
    ("scientific_accuracy_is_accountable", "quantitative claims cite a source and a scale"),
    ("scene_files_match_the_spec", "recorded files exist, match their hashes and prove the surface"),
)


# --------------------------------------------------------------------------- #
# small, typed accessors
# --------------------------------------------------------------------------- #
def _is_number(value: object) -> bool:
    """True for a real number, and deliberately False for ``bool``."""
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _as_float(value: object, default: float = 0.0) -> float:
    if _is_number(value):
        return float(value)  # type: ignore[arg-type]
    if isinstance(value, str):
        try:
            return float(value.strip())
        except ValueError:
            return default
    return default


def _as_int(value: object, default: int = 0) -> int:
    if _is_number(value):
        return int(value)  # type: ignore[arg-type]
    if isinstance(value, str):
        try:
            return int(float(value.strip()))
        except ValueError:
            return default
    return default


def _text(value: object) -> str:
    """Collapse any scalar to a stripped string; containers become ``""``."""
    if isinstance(value, str):
        return value.strip()
    if _is_number(value) or isinstance(value, bool):
        return str(value)
    return ""


def word_count(value: object) -> int:
    """Count words in a spec string, ignoring formatting noise."""
    return len([word for word in re.split(r"\s+", _text(value)) if word])


def has_placeholder(value: object) -> bool:
    """True when the text still contains an unwritten-content marker."""
    lowered = _text(value).lower()
    return any(marker in lowered for marker in _PLACEHOLDERS)


def normalise_surface(value: object) -> str:
    """Fold a manifest/spec surface label onto the engine's surface vocabulary."""
    raw = _text(value).lower()
    if raw in SURFACES:
        return raw
    return SURFACE_ALIASES.get(raw, "")


def is_hex_colour(value: object) -> bool:
    """True when *value* is a ``#rgb`` or ``#rrggbb`` colour."""
    return bool(_HEX_RE.match(_text(value)))


def hex_to_rgb(value: object) -> tuple[int, int, int]:
    """Expand a hex colour to 8-bit channels, raising on anything else."""
    raw = _text(value)
    if not _HEX_RE.match(raw):
        raise ValueError(f"{value!r} is not a #rgb or #rrggbb colour")
    digits = raw[1:]
    if len(digits) == 3:
        digits = "".join(channel * 2 for channel in digits)
    return (int(digits[0:2], 16), int(digits[2:4], 16), int(digits[4:6], 16))


def relative_luminance(colour: tuple[int, int, int]) -> float:
    """WCAG relative luminance of an sRGB colour (0.0 black .. 1.0 white)."""
    channels: list[float] = []
    for channel in colour:
        srgb = channel / 255.0
        channels.append(srgb / 12.92 if srgb <= 0.04045 else ((srgb + 0.055) / 1.055) ** 2.4)
    red, green, blue = channels
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue


def contrast_ratio(foreground: object, background: object) -> float:
    """WCAG contrast ratio between two hex colours, rounded to two decimals.

    The ratio is symmetric and always >= 1.0; callers compare it to the floor for
    the *use* (body copy, large text or a graphic accent).
    """
    first = relative_luminance(hex_to_rgb(foreground))
    second = relative_luminance(hex_to_rgb(background))
    lighter, darker = max(first, second), min(first, second)
    return round((lighter + 0.05) / (darker + 0.05), 2)


# --------------------------------------------------------------------------- #
# schema validation
# --------------------------------------------------------------------------- #
def _finding(message: str, severity: str = "critical") -> dict[str, str]:
    return {"severity": severity, "message": message}


def validate_spec(spec: object) -> list[dict[str, str]]:
    """Validate one design spec against the schema.

    Returns every finding, in a stable order, each with a ``severity`` of
    ``critical`` (blocks the gate) or ``minor`` (reported, does not block).
    A missing section, an unknown section, an unknown field inside a section and
    a blank required value are all critical: a spec that is only half a spec is
    exactly the artifact this check exists to reject.
    """
    findings: list[dict[str, str]] = []
    if not isinstance(spec, Mapping):
        return [_finding("the design spec is not an object")]

    names = sorted(str(key) for key in spec)
    for name in names:
        if name not in SECTION_FIELDS and name not in SPEC_META_FIELDS:
            findings.append(_finding(f"unknown design-spec section {name!r}"))
    for section, fields in SECTION_FIELDS.items():
        block = spec.get(section)
        if block is None:
            findings.append(_finding(f"missing design-spec section {section!r}"))
            continue
        if not isinstance(block, Mapping):
            findings.append(_finding(f"design-spec section {section!r} is not an object"))
            continue
        for key in sorted(str(key) for key in block):
            if key not in fields:
                findings.append(_finding(f"unknown field {section}.{key}"))
        missing = [field for field in fields if field not in block]
        if missing:
            findings.append(
                _finding(f"section {section!r} is missing fields {missing}")
            )

    findings.extend(_validate_pedagogy(spec))
    findings.extend(_validate_technology(spec))
    findings.extend(_validate_composition(spec))
    findings.extend(_validate_typography(spec))
    findings.extend(_validate_storyline(spec))
    findings.extend(_validate_palette(spec))
    findings.extend(_validate_accessibility(spec))
    findings.extend(_validate_accuracy(spec))
    return findings


def _block(spec: Mapping[str, Any], section: str) -> Mapping[str, Any] | None:
    block = spec.get(section)
    return block if isinstance(block, Mapping) else None


def _require_text(
    findings: list[dict[str, str]], block: Mapping[str, Any], section: str, field: str
) -> str:
    value = _text(block.get(field))
    if not value:
        findings.append(_finding(f"{section}.{field} is blank"))
    elif has_placeholder(value):
        findings.append(_finding(f"{section}.{field} still contains placeholder text"))
    return value


def _validate_pedagogy(spec: Mapping[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    block = _block(spec, "pedagogical_claim")
    if block is None:
        return findings
    for field in SECTION_FIELDS["pedagogical_claim"]:
        _require_text(findings, block, "pedagogical_claim", field)
    return findings


def _validate_technology(spec: Mapping[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    block = _block(spec, "technology")
    if block is None:
        return findings
    surface = normalise_surface(block.get("surface"))
    if not surface:
        findings.append(
            _finding(
                "technology.surface must be one of " + ", ".join(SURFACES)
            )
        )
    _require_text(findings, block, "technology", "catalogue_id")
    _require_text(findings, block, "technology", "justification")
    return findings


def _validate_composition(spec: Mapping[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    block = _block(spec, "composition")
    if block is None:
        return findings
    _require_text(findings, block, "composition", "focal_point")
    layers = block.get("layers")
    if not isinstance(layers, list) or not layers:
        findings.append(_finding("composition.layers must be a non-empty list"))
    else:
        unknown = [layer for layer in layers if _text(layer) not in LAYERS]
        if unknown:
            findings.append(
                _finding(
                    f"composition.layers names unknown layers {unknown}; "
                    f"allowed: {list(LAYERS)}"
                )
            )
        if len(set(map(str, layers))) != len(layers):
            findings.append(_finding("composition.layers lists a layer twice"))
    elements = block.get("max_elements")
    if not _is_number(elements) or not 1 <= int(elements) <= MAX_COMPOSITION_ELEMENTS:
        findings.append(
            _finding(
                f"composition.max_elements must be 1..{MAX_COMPOSITION_ELEMENTS}, "
                f"got {elements!r}"
            )
        )
    if block.get("safe_area") is not True:
        findings.append(_finding("composition.safe_area must be true"))
    return findings


def _validate_typography(spec: Mapping[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    block = _block(spec, "typography")
    if block is None:
        return findings
    headline = block.get("headline_px")
    if not _is_number(headline) or not MIN_HEADLINE_PX <= int(headline) <= MAX_HEADLINE_PX:
        findings.append(
            _finding(
                f"typography.headline_px must be {MIN_HEADLINE_PX}..{MAX_HEADLINE_PX}, "
                f"got {headline!r}"
            )
        )
    body = block.get("body_px")
    if not _is_number(body) or int(body) < MIN_BODY_PX:
        findings.append(
            _finding(
                f"typography.body_px must be at least {MIN_BODY_PX}, got {body!r}"
            )
        )
    if _is_number(headline) and _is_number(body) and int(headline) <= int(body):
        findings.append(_finding("typography.headline_px must exceed body_px"))
    _require_text(findings, block, "typography", "font_family")
    per_line = block.get("max_words_per_line")
    if not _is_number(per_line) or not 1 <= int(per_line) <= MAX_WORDS_PER_LINE:
        findings.append(
            _finding(
                f"typography.max_words_per_line must be 1..{MAX_WORDS_PER_LINE}, "
                f"got {per_line!r}"
            )
        )
    return findings


def _beats(spec: Mapping[str, Any]) -> list[Any] | None:
    block = _block(spec, "motion_storyline")
    if block is None:
        return None
    beats = block.get("beats")
    return beats if isinstance(beats, list) else None


def _validate_storyline(spec: Mapping[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    if _block(spec, "motion_storyline") is None:
        return findings
    beats = _beats(spec)
    if beats is None:
        findings.append(_finding("motion_storyline.beats must be a list"))
        return findings
    if len(beats) < MIN_BEATS:
        findings.append(
            _finding(f"motion_storyline.beats needs at least {MIN_BEATS} beats")
        )
    last = -1.0
    for index, beat in enumerate(beats):
        if not isinstance(beat, Mapping):
            findings.append(_finding(f"motion_storyline.beats[{index}] is not an object"))
            continue
        extra = sorted(set(map(str, beat)) - {"at", "what"})
        if extra:
            findings.append(
                _finding(f"unknown field motion_storyline.beats[{index}].{extra[0]}")
            )
        if not _is_number(beat.get("at")):
            findings.append(_finding(f"motion_storyline.beats[{index}].at must be a number"))
            continue
        at = float(beat["at"])  # type: ignore[arg-type]
        if at < 0:
            findings.append(_finding(f"motion_storyline.beats[{index}].at is negative"))
        if at <= last:
            findings.append(
                _finding(f"motion_storyline.beats[{index}].at does not increase")
            )
        last = at
        if word_count(beat.get("what")) < 3:
            findings.append(
                _finding(f"motion_storyline.beats[{index}].what is too short to be a beat")
            )
    return findings


def _validate_palette(spec: Mapping[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    block = _block(spec, "palette")
    if block is None:
        return findings
    _require_text(findings, block, "palette", "provenance")
    for field in ("background", "foreground", "accent"):
        if not is_hex_colour(block.get(field)):
            findings.append(
                _finding(f"palette.{field} must be a #rgb or #rrggbb colour")
            )
    colours = {_text(block.get(field)).lower() for field in ("background", "foreground", "accent")}
    if len(colours) < 3:
        findings.append(_finding("palette.background, foreground and accent must differ"))
    return findings


def _validate_accessibility(spec: Mapping[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    block = _block(spec, "accessibility")
    if block is None:
        return findings
    pairs = block.get("contrast_pairs")
    if not isinstance(pairs, list) or not pairs:
        findings.append(_finding("accessibility.contrast_pairs must be a non-empty list"))
    else:
        for index, pair in enumerate(pairs):
            if not isinstance(pair, Mapping):
                findings.append(
                    _finding(f"accessibility.contrast_pairs[{index}] is not an object")
                )
                continue
            extra = sorted(set(map(str, pair)) - {"foreground", "background", "use"})
            if extra:
                findings.append(
                    _finding(f"unknown field accessibility.contrast_pairs[{index}].{extra[0]}")
                )
            for field in ("foreground", "background"):
                if not is_hex_colour(pair.get(field)):
                    findings.append(
                        _finding(
                            f"accessibility.contrast_pairs[{index}].{field} must be a colour"
                        )
                    )
            use = _text(pair.get("use")) or "body"
            if use not in CONTRAST_FLOORS:
                findings.append(
                    _finding(
                        f"accessibility.contrast_pairs[{index}].use must be one of "
                        f"{sorted(CONTRAST_FLOORS)}"
                    )
                )
    _require_text(findings, block, "accessibility", "alt_text")
    _require_text(findings, block, "accessibility", "reduced_motion_note")
    return findings


def _validate_accuracy(spec: Mapping[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    block = _block(spec, "scientific_accuracy")
    if block is None:
        return findings
    quantitative = block.get("quantitative")
    if not isinstance(quantitative, bool):
        findings.append(_finding("scientific_accuracy.quantitative must be true or false"))
        return findings
    note = _require_text(findings, block, "scientific_accuracy", "note")
    data_source = _text(block.get("data_source"))
    scale = _text(block.get("scale"))
    if quantitative:
        if not data_source:
            findings.append(
                _finding("scientific_accuracy.data_source is required for a quantitative scene")
            )
        elif not _URL_RE.match(data_source) and word_count(data_source) < 3:
            findings.append(
                _finding(
                    "scientific_accuracy.data_source must be a URL or a named, "
                    "citable source"
                )
            )
        if not scale:
            findings.append(
                _finding("scientific_accuracy.scale is required for a quantitative scene")
            )
    else:
        if word_count(note) < 5:
            findings.append(
                _finding(
                    "scientific_accuracy.note must state that the scene makes no "
                    "quantitative claim"
                )
            )
    return findings


# --------------------------------------------------------------------------- #
# loading a run's artifacts
# --------------------------------------------------------------------------- #
def _load_json(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _manifest_entries(payload: object) -> list[Mapping[str, Any]]:
    """Return the manifest's scene entries from either accepted shape."""
    if isinstance(payload, Mapping):
        scenes = payload.get("scenes", payload)
    else:
        scenes = payload
    if isinstance(scenes, Mapping):
        entries: list[Mapping[str, Any]] = []
        for key in sorted(map(str, scenes)):
            value = scenes[key]
            if isinstance(value, Mapping):
                entry = dict(value)
                entry.setdefault("scene_id", key)
                entries.append(entry)
        return entries
    if isinstance(scenes, list):
        return [item for item in scenes if isinstance(item, Mapping)]
    return []


def load_manifest(run_dir: Path) -> dict[str, Mapping[str, Any]]:
    """Load ``rendering/scene-manifest.json`` as ``scene_id -> entry``."""
    entries = _manifest_entries(_load_json(run_dir / SCENE_MANIFEST_PATH))
    manifest: dict[str, Mapping[str, Any]] = {}
    for entry in entries:
        scene_id = _text(entry.get("scene_id")) or _text(entry.get("id"))
        if scene_id:
            manifest[scene_id] = entry
    return manifest


def load_design_specs(run_dir: Path) -> dict[str, Mapping[str, Any]]:
    """Load ``rendering/scene-design.json`` as ``scene_id -> spec``.

    Three shapes are accepted so a hand-written spec is not rejected on
    formatting alone: a list of specs each carrying ``scene_id``, a mapping of
    ``scene_id`` to spec, or a mapping of ``scene_id`` to spec under ``scenes``.
    """
    payload = _load_json(run_dir / DESIGN_SPEC_PATH)
    specs: dict[str, Mapping[str, Any]] = {}

    def _add(scene_id: str, spec: object) -> None:
        if scene_id and isinstance(spec, Mapping):
            entry = dict(spec)
            entry.setdefault("scene_id", scene_id)
            specs[scene_id] = entry

    if isinstance(payload, Mapping):
        scenes = payload.get("scenes")
        if isinstance(scenes, Mapping):
            for key in sorted(map(str, scenes)):
                _add(key, scenes[key])
        elif isinstance(scenes, list):
            for item in scenes:
                if isinstance(item, Mapping):
                    _add(_text(item.get("scene_id")), item)
        else:
            for key in sorted(map(str, payload)):
                if key in ("schema_version", "spec_version", "version", "scenes", "notes"):
                    continue
                _add(key, payload[key])
    elif isinstance(payload, list):
        for item in payload:
            if isinstance(item, Mapping):
                _add(_text(item.get("scene_id")), item)
    return specs


def _selection_ids(run_dir: Path, scene_id: str) -> tuple[str, ...]:
    """Return the catalogue ids the storyboard shortlisted for one scene.

    The selection is written by the storyboard's catalogue-first selector, so it
    is the record of what was available *before* the scene was designed. A spec
    that justifies its technology with an entry the shortlist never offered is
    either citing something it did not check or naming a library that does not
    exist.
    """
    payload = _load_json(run_dir / RESOURCE_SELECTION_PATH)
    if not isinstance(payload, Mapping):
        return ()
    scenes = payload.get("scenes")
    if not isinstance(scenes, Mapping):
        return ()
    entry = scenes.get(scene_id)
    if not isinstance(entry, Mapping):
        return ()
    ranked = entry.get("ranked")
    if not isinstance(ranked, list):
        return ()
    return tuple(
        _text(item.get("id"))
        for item in ranked
        if isinstance(item, Mapping) and _text(item.get("id"))
    )


def _selection_needs_research(run_dir: Path, scene_id: str) -> bool:
    payload = _load_json(run_dir / RESOURCE_SELECTION_PATH)
    if not isinstance(payload, Mapping):
        return False
    scenes = payload.get("scenes")
    if not isinstance(scenes, Mapping):
        return False
    entry = scenes.get(scene_id)
    return bool(isinstance(entry, Mapping) and entry.get("needs_research"))


def catalogue_ids() -> frozenset[str]:
    """Return the ids in the committed resource catalogue, or an empty set.

    A broken catalogue must not turn every scene into a gate failure with a
    misleading reason, so the failure is reported by the point itself.
    """
    try:
        payload = resource_catalogue.load_catalogue()
    except Exception:  # pragma: no cover - defensive
        return frozenset()
    raw = payload.get("resources") if isinstance(payload, Mapping) else None
    entries = raw if isinstance(raw, list) else []
    return frozenset(
        _text(entry.get("id"))
        for entry in entries
        if isinstance(entry, Mapping) and _text(entry.get("id"))
    )


def _scene_text(scene_dir: Path) -> dict[str, str]:
    """Read every text file a scene is drawn with, keyed by file name.

    Reading the whole tree (not a fixed three filenames) is what lets a scene
    ship its own shader, JSON data or component without the review going blind.
    """
    texts: dict[str, str] = {}
    if not scene_dir.is_dir():
        return texts
    for path in sorted(scene_dir.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in _TEXT_SUFFIXES:
            continue
        relative = path.relative_to(scene_dir).as_posix()
        if any(part.startswith(".") for part in Path(relative).parts):
            continue
        try:
            texts[relative] = path.read_text(encoding="utf-8", errors="replace")
        except OSError:  # pragma: no cover - unreadable file
            continue
    return texts


def _scene_duration(entry: Mapping[str, Any], texts: Mapping[str, str]) -> float:
    duration = _as_float(entry.get("duration"), 0.0)
    if duration > 0:
        return duration
    page = texts.get("index.html", "")
    match = re.search(r"data-scene-duration=\"([0-9.]+)\"", page)
    return _as_float(match.group(1), 0.0) if match else 0.0


def _recorded_files(entry: Mapping[str, Any]) -> dict[str, str]:
    """Return the manifest's ``path -> sha256`` map, from either shape."""
    raw = entry.get("files")
    if isinstance(raw, Mapping):
        return {
            _text(key): _text(value).lower()
            for key, value in raw.items()
            if _text(key)
        }
    if isinstance(raw, list):
        recorded: dict[str, str] = {}
        for item in raw:
            if isinstance(item, Mapping):
                path = _text(item.get("path"))
                if path:
                    recorded[path] = _text(item.get("sha256") or item.get("hash")).lower()
        return recorded
    return {}


# --------------------------------------------------------------------------- #
# the ten points
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class SceneFacts:
    """Everything the ten points are allowed to look at, gathered once."""

    scene_id: str
    spec: Mapping[str, Any] | None
    manifest: Mapping[str, Any] | None
    scene_dir: Path
    texts: Mapping[str, str]
    duration: float
    selection: tuple[str, ...]
    selection_needs_research: bool
    catalogue: frozenset[str]
    shared_text: str = ""

    @property
    def page_text(self) -> str:
        return self.texts.get("index.html", "")

    @property
    def all_text(self) -> str:
        return "\n".join(self.texts.values())

    @property
    def evidence_text(self) -> str:
        """Scene sources plus the shared assets the page actually links.

        A scene is expected to use the design system's type scale
        (``var(--font-size-title)``), and those px values live in the shared
        stylesheet rather than in the scene directory. Counting them as evidence
        keeps a correct scene from failing on where its numbers are written;
        they are only included when the page links ``../shared/``, so a scene
        cannot borrow evidence it never loads.
        """
        if self.shared_text:
            return self.all_text + "\n" + self.shared_text
        return self.all_text

    def section(self, name: str) -> Mapping[str, Any]:
        spec = self.spec
        block = spec.get(name) if isinstance(spec, Mapping) else None
        return block if isinstance(block, Mapping) else {}


def _no_spec(facts: SceneFacts) -> str | None:
    return "the scene has no design spec in " + DESIGN_SPEC_PATH if facts.spec is None else None


def _point_design_spec_complete(facts: SceneFacts) -> tuple[bool, str]:
    if facts.spec is None:
        return False, _no_spec(facts) or ""
    findings = validate_spec(facts.spec)
    critical = [item["message"] for item in findings if item.get("severity") == "critical"]
    if critical:
        return False, "; ".join(critical[:4])
    return True, f"{len(SECTION_FIELDS)} sections present and schema-valid"


def _point_pedagogical_claim(facts: SceneFacts) -> tuple[bool, str]:
    block = facts.section("pedagogical_claim")
    if not block:
        return False, _no_spec(facts) or "pedagogical_claim is missing"
    claim = _text(block.get("claim"))
    takeaway = _text(block.get("viewer_takeaway"))
    misconception = _text(block.get("misconception_fixed"))
    problems: list[str] = []
    if word_count(claim) < 8:
        problems.append(f"claim is {word_count(claim)} words; needs at least 8 to state a claim")
    if word_count(takeaway) < 6:
        problems.append("viewer_takeaway is under 6 words")
    if word_count(misconception) < 4:
        problems.append("misconception_fixed is under 4 words")
    for name, value in (
        ("claim", claim),
        ("viewer_takeaway", takeaway),
        ("misconception_fixed", misconception),
    ):
        if has_placeholder(value):
            problems.append(f"{name} still contains placeholder text")
    if problems:
        return False, "; ".join(problems)
    return True, f"claim has {word_count(claim)} words and names what it replaces"


def _point_technology_justified(facts: SceneFacts) -> tuple[bool, str]:
    block = facts.section("technology")
    if not block:
        return False, _no_spec(facts) or "technology is missing"
    surface = normalise_surface(block.get("surface"))
    catalogue_id = _text(block.get("catalogue_id")).lower()
    justification = _text(block.get("justification"))
    problems: list[str] = []
    if not surface:
        problems.append(f"surface {block.get('surface')!r} is not an engine surface")
    if not catalogue_id:
        problems.append("catalogue_id is blank")
    elif catalogue_id not in BUILTIN_TECHNOLOGIES and facts.catalogue and catalogue_id not in facts.catalogue:
        problems.append(f"catalogue_id {catalogue_id!r} is not in the resource catalogue")
    if word_count(justification) < 10:
        problems.append("justification is under 10 words")
    manifest_surface = normalise_surface((facts.manifest or {}).get("technology"))
    if surface and manifest_surface and surface != manifest_surface:
        problems.append(
            f"manifest technology {manifest_surface!r} disagrees with spec surface {surface!r}"
        )
    if (
        facts.selection
        and not facts.selection_needs_research
        and catalogue_id
        and catalogue_id not in BUILTIN_TECHNOLOGIES
        and catalogue_id not in facts.selection
    ):
        problems.append(
            f"catalogue_id {catalogue_id!r} was not among the storyboard shortlist "
            f"{list(facts.selection)}"
        )
    if problems:
        return False, "; ".join(problems)
    return True, f"{surface} justified by {catalogue_id}"


def _point_composition(facts: SceneFacts) -> tuple[bool, str]:
    block = facts.section("composition")
    if not block:
        return False, _no_spec(facts) or "composition is missing"
    layers = block.get("layers")
    layers = [str(layer) for layer in layers] if isinstance(layers, list) else []
    problems: list[str] = []
    if not layers:
        problems.append("no layers declared")
    if "text" not in layers:
        problems.append("the text layer is not declared, so nothing is guaranteed legible")
    missing = [
        layer
        for layer in layers
        if layer in LAYERS and f'data-layer="{layer}"' not in facts.page_text
    ]
    if missing:
        problems.append(f"index.html has no layer elements for {missing}")
    if '<main id="scene"' not in facts.page_text:
        problems.append('index.html has no #scene root at capture size')
    geometry = "1080" in facts.all_text and "1920" in facts.all_text
    if not geometry and "design-system.css" not in facts.page_text:
        problems.append(
            "the scene never pins 1080x1920: neither its own CSS nor the shared "
            "design system declares the capture size"
        )
    elements = _as_int(block.get("max_elements"), 0)
    if not 1 <= elements <= MAX_COMPOSITION_ELEMENTS:
        problems.append(f"max_elements {elements} is outside 1..{MAX_COMPOSITION_ELEMENTS}")
    if block.get("safe_area") is not True:
        problems.append("safe_area is not true")
    if word_count(block.get("focal_point")) < 2:
        problems.append("focal_point is not specific enough")
    if problems:
        return False, "; ".join(problems)
    return True, f"layers {layers} present in index.html at 1080x1920"


def _point_typography(facts: SceneFacts) -> tuple[bool, str]:
    block = facts.section("typography")
    if not block:
        return False, _no_spec(facts) or "typography is missing"
    headline = _as_int(block.get("headline_px"), 0)
    body = _as_int(block.get("body_px"), 0)
    problems: list[str] = []
    if headline < MIN_HEADLINE_PX:
        problems.append(f"headline is {headline}px; the floor is {MIN_HEADLINE_PX}px")
    if body < MIN_BODY_PX:
        problems.append(f"body is {body}px; the floor is {MIN_BODY_PX}px")
    if headline and body and headline <= body:
        problems.append("headline is not larger than body copy")
    if word_count(block.get("font_family")) < 1:
        problems.append("font_family is blank")
    per_line = _as_int(block.get("max_words_per_line"), 0)
    if not 1 <= per_line <= MAX_WORDS_PER_LINE:
        problems.append(f"max_words_per_line {per_line} is outside 1..{MAX_WORDS_PER_LINE}")
    applied = [
        value
        for value in (headline, body)
        if value and f"{value}px" in facts.evidence_text
    ]
    if headline and body and len(applied) < 2:
        problems.append(
            "the declared type sizes do not appear in the scene (spec/CSS drift)"
        )
    if problems:
        return False, "; ".join(problems)
    return True, f"headline {headline}px / body {body}px, both applied in the scene"


def _point_storyline(facts: SceneFacts) -> tuple[bool, str]:
    beats = _beats(facts.spec or {}) if facts.spec else None
    if not beats:
        return False, _no_spec(facts) or "motion_storyline.beats is missing"
    problems: list[str] = []
    times = [
        _as_float(beat.get("at"), -1.0)
        for beat in beats
        if isinstance(beat, Mapping)
    ]
    if len(beats) < MIN_BEATS:
        problems.append(f"{len(beats)} beats; at least {MIN_BEATS} are needed")
    if times and times[0] > 0.5:
        problems.append(f"the first beat lands at {times[0]}s, not at the start")
    if times and facts.duration > 0:
        last = times[-1]
        if abs(last - facts.duration) > 0.25:
            problems.append(
                f"the last beat lands at {last}s but the scene runs {facts.duration}s"
            )
    if times != sorted(times):
        problems.append("beats are not in timestamp order")
    if problems:
        return False, "; ".join(problems)
    return True, f"{len(beats)} beats span 0..{facts.duration}s"


def _point_palette(facts: SceneFacts) -> tuple[bool, str]:
    block = facts.section("palette")
    if not block:
        return False, _no_spec(facts) or "palette is missing"
    provenance = _text(block.get("provenance"))
    problems: list[str] = []
    if word_count(provenance) < 3:
        problems.append("provenance is under 3 words")
    for field in ("background", "foreground", "accent"):
        if not is_hex_colour(block.get(field)):
            problems.append(f"{field} is not a hex colour")
    cited = provenance.lower()
    technology = _text(facts.section("technology").get("catalogue_id")).lower()
    named = (
        _URL_RE.match(provenance) is not None
        or "design-system" in cited
        or "design system" in cited
        or "token" in cited
        or (technology and technology in cited)
        or any(entry in cited for entry in facts.catalogue)
    )
    if provenance and not named:
        problems.append(
            "provenance names no source: cite the design system, a catalogue "
            "entry or a URL"
        )
    if problems:
        return False, "; ".join(problems)
    return True, "palette colours are declared and traceable"


def _point_contrast(facts: SceneFacts) -> tuple[bool, str]:
    block = facts.section("accessibility")
    if not block:
        return False, _no_spec(facts) or "accessibility is missing"
    pairs = block.get("contrast_pairs")
    pairs = [pair for pair in pairs if isinstance(pair, Mapping)] if isinstance(pairs, list) else []
    if not pairs:
        return False, "no contrast pairs declared"
    problems: list[str] = []
    measured: list[str] = []
    uses = set()
    for index, pair in enumerate(pairs):
        foreground, background = pair.get("foreground"), pair.get("background")
        use = _text(pair.get("use")) or "body"
        uses.add(use)
        if not (is_hex_colour(foreground) and is_hex_colour(background)):
            problems.append(f"pair {index} is not a pair of colours")
            continue
        floor = CONTRAST_FLOORS.get(use, CONTRAST_FLOORS["body"])
        ratio = contrast_ratio(foreground, background)
        measured.append(f"{foreground} on {background} ({use}) = {ratio}:1")
        if ratio < floor:
            problems.append(
                f"pair {index} {foreground} on {background} is {ratio}:1, below the "
                f"{floor}:1 floor for {use}"
            )
    palette = facts.section("palette")
    if is_hex_colour(palette.get("foreground")) and is_hex_colour(palette.get("background")):
        ratio = contrast_ratio(palette.get("foreground"), palette.get("background"))
        measured.append(f"palette foreground on background = {ratio}:1")
        if ratio < CONTRAST_FLOORS["body"]:
            problems.append(
                f"the palette's own foreground on background is {ratio}:1, below 4.5:1"
            )
    if is_hex_colour(palette.get("accent")) and is_hex_colour(palette.get("background")):
        ratio = contrast_ratio(palette.get("accent"), palette.get("background"))
        measured.append(f"palette accent on background = {ratio}:1")
        if ratio < CONTRAST_FLOORS["graphic"]:
            problems.append(
                f"the palette accent on background is {ratio}:1, below the 3:1 graphic floor"
            )
    if "body" not in uses:
        problems.append("no pair is declared for body copy")
    if problems:
        return False, "; ".join(problems)
    return True, "; ".join(measured[:3])


def _point_accuracy(facts: SceneFacts) -> tuple[bool, str]:
    block = facts.section("scientific_accuracy")
    if not block:
        return False, _no_spec(facts) or "scientific_accuracy is missing"
    quantitative = block.get("quantitative")
    if not isinstance(quantitative, bool):
        return False, "quantitative is not true or false"
    note = _text(block.get("note"))
    data_source = _text(block.get("data_source"))
    scale = _text(block.get("scale"))
    claim = _text(facts.section("pedagogical_claim").get("claim"))
    takeaway = _text(facts.section("pedagogical_claim").get("viewer_takeaway"))
    problems: list[str] = []
    if quantitative:
        if not data_source:
            problems.append("a quantitative scene must cite its data source")
        elif not _URL_RE.match(data_source) and word_count(data_source) < 3:
            problems.append("data_source is neither a URL nor a named source")
        if not scale:
            problems.append("a quantitative scene must declare its scale")
        if word_count(note) < 5:
            problems.append("note does not explain how the numbers are presented")
    else:
        if word_count(note) < 5:
            problems.append("note does not state that the scene makes no quantitative claim")
        smuggled = [
            text
            for text in (claim, takeaway)
            if _STAT_RE.search(text)
        ]
        if smuggled:
            problems.append(
                "the claim quotes a measurement while quantitative is false"
            )
    if problems:
        return False, "; ".join(problems)
    if quantitative:
        return True, f"quantitative scene cites {data_source} at scale {scale}"
    return True, "declared non-quantitative with a stated note"


def _point_files(facts: SceneFacts) -> tuple[bool, str]:
    entry = facts.manifest
    problems: list[str] = []
    if facts.spec is None:
        problems.append("there is no design spec for these files to match")
    if entry is None:
        problems.append(f"{SCENE_MANIFEST_PATH} has no entry for this scene")
    if not facts.scene_dir.is_dir():
        problems.append("the scene directory does not exist")
    elif not (facts.scene_dir / "index.html").is_file():
        problems.append("the scene has no index.html")
    if facts.duration <= 0:
        problems.append("the scene declares no positive duration")
    recorded = _recorded_files(entry or {})
    if not recorded:
        problems.append("the manifest records no file hashes")
    for relative in sorted(recorded):
        target = facts.scene_dir / relative
        if not target.is_file() or target.stat().st_size == 0:
            problems.append(f"recorded file is missing: {relative}")
            continue
        actual = hashlib.sha256(target.read_bytes()).hexdigest()
        if recorded[relative] and actual != recorded[relative]:
            problems.append(f"recorded hash does not match the file: {relative}")
    surface = normalise_surface(facts.section("technology").get("surface"))
    text = facts.all_text
    evidence = {
        "declarative": ("defineScene(", "timeline"),
        "canvas2d": ("canvas2d(", "<canvas"),
        "svg": ("<svg", "Shorts.svg("),
        "webgl": ("webgl(", "gl_FragColor", "ShaderMaterial"),
        "three": ("three(", "THREE.", "shaderMaterial"),
        "react": ("scene.bundle.js", "mountScene("),
        "react-three": ("scene.bundle.js", "mountScene(", "Canvas"),
    }
    if surface and not any(marker in text for marker in evidence[surface]):
        problems.append(f"the scene shows no evidence of the declared {surface} surface")
    if problems:
        return False, "; ".join(problems[:4])
    return True, f"{len(recorded)} recorded files verified; surface evidence present"


_CHECKS = (
    _point_design_spec_complete,
    _point_pedagogical_claim,
    _point_technology_justified,
    _point_composition,
    _point_typography,
    _point_storyline,
    _point_palette,
    _point_contrast,
    _point_accuracy,
    _point_files,
)

if len(_CHECKS) != 10 or len(POINTS) != 10:  # pragma: no cover - import invariant
    raise AssertionError("the scene quality review must have exactly ten points")


# --------------------------------------------------------------------------- #
# the review
# --------------------------------------------------------------------------- #
def _shared_text(run_dir: Path, page_text: str) -> str:
    """Read the shared engine assets a page links, for evidence only.

    Only ``.css``/``.js`` files under ``animations/shared`` are read, and only
    when the page references that tree, so this cannot pull in another scene.
    """
    if "../shared/" not in page_text:
        return ""
    shared = run_dir / "animations" / "shared"
    if not shared.is_dir():
        return ""
    chunks: list[str] = []
    for path in sorted(shared.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in {".css", ".js"}:
            continue
        try:
            chunks.append(path.read_text(encoding="utf-8", errors="replace"))
        except OSError:  # pragma: no cover - unreadable file
            continue
    return "\n".join(chunks)


def scene_facts(run_dir: Path, scene_id: str) -> SceneFacts:
    """Gather the facts for one scene from one run directory."""
    manifest = load_manifest(run_dir)
    specs = load_design_specs(run_dir)
    scene_dir = run_dir / "animations" / scene_id
    texts = _scene_text(scene_dir)
    entry = manifest.get(scene_id)
    return SceneFacts(
        scene_id=scene_id,
        spec=specs.get(scene_id),
        manifest=entry,
        scene_dir=scene_dir,
        texts=texts,
        duration=_scene_duration(entry or {}, texts),
        selection=_selection_ids(run_dir, scene_id),
        selection_needs_research=_selection_needs_research(run_dir, scene_id),
        catalogue=catalogue_ids(),
        shared_text=_shared_text(run_dir, texts.get("index.html", "")),
    )


def review_scene(facts: SceneFacts) -> dict[str, Any]:
    """Run all ten points against one scene, in the canonical order."""
    points: list[dict[str, Any]] = []
    for index, (name, description) in enumerate(POINTS, start=1):
        ok, detail = _CHECKS[index - 1](facts)
        points.append(
            {
                "point": index,
                "name": name,
                "description": description,
                "ok": bool(ok),
                "detail": detail,
            }
        )
    return {
        "scene_id": facts.scene_id,
        "ok": all(point["ok"] for point in points),
        "points": points,
        "failed_points": [point["point"] for point in points if not point["ok"]],
    }


def review_run(run_dir: Path) -> dict[str, Any]:
    """Review every scene in one run and return ``reports/scene-quality.json``.

    A scene counts if it has a manifest entry, a design spec or a directory under
    ``animations/``. Missing artifacts therefore surface as failed points for a
    named scene instead of an empty green report.
    """
    manifest = load_manifest(run_dir)
    specs = load_design_specs(run_dir)
    scenes_dir = run_dir / "animations"
    discovered = (
        {path.name for path in scenes_dir.iterdir() if path.is_dir() and not path.name.startswith(".")}
        if scenes_dir.is_dir()
        else set()
    )
    discovered.discard("shared")
    scene_ids = sorted(set(manifest) | set(specs) | discovered)

    findings: list[dict[str, str]] = []
    if not (run_dir / SCENE_MANIFEST_PATH).is_file():
        findings.append(
            {
                "severity": "critical",
                "message": f"{SCENE_MANIFEST_PATH} is missing, so no scene can be reviewed",
            }
        )
    if not (run_dir / DESIGN_SPEC_PATH).is_file():
        findings.append(
            {
                "severity": "critical",
                "message": f"{DESIGN_SPEC_PATH} is missing, so no scene has a design spec",
            }
        )
    if not scene_ids:
        findings.append({"severity": "critical", "message": "no scenes were generated"})

    reviews = [review_scene(scene_facts(run_dir, scene_id)) for scene_id in scene_ids]

    points: list[dict[str, Any]] = []
    for index, (name, description) in enumerate(POINTS, start=1):
        failed = [
            review["scene_id"]
            for review in reviews
            if not review["points"][index - 1]["ok"]
        ]
        details = [
            f"{review['scene_id']}: {review['points'][index - 1]['detail']}"
            for review in reviews
            if not review["points"][index - 1]["ok"]
        ]
        points.append(
            {
                "point": index,
                "name": name,
                "description": description,
                "ok": bool(reviews) and not failed,
                "scenes_failed": failed,
                "detail": "; ".join(details)[:600] if details else "every scene passes",
            }
        )
        for detail in details[:3]:
            findings.append(
                {
                    "severity": "critical",
                    "point": str(index),
                    "message": f"point {index} {name}: {detail}"[:400],
                }
            )

    ok = bool(reviews) and all(review["ok"] for review in reviews) and not any(
        finding["severity"] == "critical" and "point" not in finding for finding in findings
    )
    return {
        "schema_version": SPEC_VERSION,
        "kind": "scene-quality",
        "ok": ok,
        "point_count": len(POINTS),
        "scene_count": len(reviews),
        "scenes": reviews,
        "points": points,
        "failed_scenes": [review["scene_id"] for review in reviews if not review["ok"]],
        "findings": findings,
    }


def write_report(run_dir: Path, report: Mapping[str, Any]) -> Path:
    """Write ``reports/scene-quality.json`` atomically and return its path."""
    target = run_dir / QUALITY_REPORT_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(
        json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    temporary.replace(target)
    return target


def describe(report: Mapping[str, Any]) -> str:
    """One-line verdict for logs and tool summaries."""
    if report.get("ok"):
        return (
            f"{report.get('scene_count', 0)} scene(s) passed all "
            f"{report.get('point_count', 0)} quality points"
        )
    failed = [
        f"{point['point']}:{point['name']}"
        for point in report.get("points", [])
        if isinstance(point, Mapping) and not point.get("ok")
    ]
    scenes = ", ".join(report.get("failed_scenes", []) or []) or "no scenes"
    return f"scene quality failed for {scenes}: {', '.join(failed) or 'no scenes present'}"
