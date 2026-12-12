"""Scientific-accuracy-first rules for quantitative visuals.

Why this gate exists
--------------------
The design review (``qa.scene_design``) asks whether a scene is *worth* showing:
is there a claim, is the type readable, is the palette cited, is the contrast
real. The single question it can only ask in prose ("does the science hold up?")
is the one that decides whether a short teaches a falsehood, and prose is not a
check. A percentage with no source, an axis with no label and a chart whose
vertical scale starts at 40 instead of 0 are all invisible to every other gate:
they render perfectly, pass a Chromium audit, and lie.

So a scene that shows a quantity must *declare* that quantity as data:

``rendering/scene-accuracy.json``
    One record per scene: whether the scene is quantitative, the data source it
    cites, the scale it draws on, every axis with its label and unit, and every
    statistic that appears on screen with the source it comes from.

This module turns that file *plus the scene's own files* into a fixed
eight-point review. The points cross-check the declaration against the pixels,
because the failure this gate catches is a declaration that flatters the scene:
an axis labelled in JSON but not on the frame, a "Source: …" caption the page
never renders, a statistic in the visible text that the declaration forgot, or a
ytd axis that claims ``zero_baseline: true`` while starting at 40. "Visible
text" means what the viewer reads, so it includes the strings a Canvas 2D or SVG
scene draws with ``fillText("66%")``, not only the markup.

What is *not* here
------------------
Nothing counts as a source unless the frame shows it. A citation the viewer
cannot read does not make a chart honest, so ``data_source.caption`` must appear
in the scene's own HTML. Nothing here opens a browser, touches the network or
reads the clock, so the same run directory always produces the same
``reports/scene-accuracy.json``.

Using it
--------
    >>> report = review_run(Path(run_dir))
    >>> report["ok"]
    False
    >>> [point["name"] for point in report["points"] if not point["ok"]]
    ['statistics_are_cited']

The runner's ``_gate_scene_accuracy`` is the only caller that matters: it writes
the report, records ``reports/gate-scene-accuracy.json`` and routes a scene that
misrepresents its data to repair instead of letting it reach narration.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

from scene_design import (
    _URL_RE,
    _scene_text,
    _text,
    has_placeholder,
    load_design_specs,
    load_manifest,
    word_count,
)

#: Bumped whenever the required declaration fields change, so a stale
#: declaration is rejected loudly instead of being read half-understood.
SCHEMA_VERSION = 1

#: Run-relative paths this module reads and writes.
DECLARATION_PATH = "rendering/scene-accuracy.json"
REPORT_PATH = "reports/scene-accuracy.json"

#: The scale kinds a scene may declare. ``categorical``/``ordinal`` describe an
#: axis of labels rather than numbers, and are held to the labelling rules only.
SCALE_KINDS: tuple[str, ...] = ("linear", "log", "categorical", "ordinal")

#: Axis types. A numeric axis draws a measurable coordinate and therefore needs a
#: unit, a range and an explicit zero-baseline decision; a categorical axis draws
#: labels and needs the labels.
AXIS_TYPES: tuple[str, ...] = ("numeric", "categorical")

#: Required keys per axis type. A numeric axis is exactly this set: extra keys are
#: rejected, so a scene cannot smuggle in a "truncated: no really it is fine".
AXIS_FIELDS: dict[str, tuple[str, ...]] = {
    "numeric": ("axis", "type", "label", "unit", "min", "max", "zero_baseline", "break"),
    "categorical": ("axis", "type", "label", "categories"),
}

#: Keys a declaration may carry beside the data itself (bookkeeping).
DECLARATION_META_FIELDS: tuple[str, ...] = ("scene_id", "notes", "version", "declared_by")

#: Required keys of the ``data_source`` block.
DATA_SOURCE_FIELDS: tuple[str, ...] = ("name", "url", "retrieved", "caption")

#: Required keys of the ``scale`` block.
SCALE_FIELDS: tuple[str, ...] = ("kind", "axes")

#: Required keys of one ``statistics`` entry.
STATISTIC_FIELDS: tuple[str, ...] = ("text", "value", "unit", "source")

#: Markers that mean "this scene draws a quantity", used when a scene fails to
#: declare anything at all. Deliberately concrete: a data attribute, a chart class
#: or a measurement in the visible text. A scene may show a diagram without ever
#: tripping one of these, and then it has nothing to declare.
_QUANTITY_MARKERS: tuple[str, ...] = (
    "data-axis",
    "data-chart",
    "data-series",
    "data-scale",
    "axis-label",
    "x-axis",
    "y-axis",
    "class=\"chart",
    "class='chart",
    "id=\"chart",
    "id='chart",
    "role=\"img\"",
)

#: A measurement in visible text: "73%", "1.5x", "3 million", "42 km", "20 ms".
#: Only unambiguous units are listed. "40 years" is prose; "40%" is a claim.
_STATISTIC_RE = re.compile(
    r"(?<![\w.])(\d+(?:[.,]\d+)?)\s*"
    r"(%|percent\b|×|x\b|bn\b|billion\b|million\b|trillion\b|"
    r"km\b|kg\b|ms\b|nm\b|µm\b|um\b|mm\b|cm\b|hz\b|khz\b|mhz\b|ghz\b|ev\b|"
    r"°c\b|kb\b|mb\b|gb\b|tb\b)",
    re.IGNORECASE,
)

_SCRIPT_STYLE_RE = re.compile(r"<(script|style)\b[^>]*>.*?</\1\s*>", re.IGNORECASE | re.DOTALL)
_TAG_RE = re.compile(r"<[^>]+>")

#: Code files whose string literals can reach the frame. A Canvas 2D or SVG scene
#: writes its labels with ``fillText("66%")`` or ``textContent = "66%"``, so a
#: number that never appears in the HTML is still on screen.
_CODE_SUFFIXES: tuple[str, ...] = (".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx")

#: The call shapes that put a literal on the frame. Only these literals are read:
#: a layout value such as ``style.width = "50%"`` is not a measurement, and
#: treating every string in a script as data would make the gate cry wolf.
_DRAWN_TEXT_RE = re.compile(
    r"(?:\.fillText|\.strokeText|\btextContent|\binnerText|\binnerHTML|\bsetText)"
    r"\s*[=(]\s*(['\"`])((?:\\.|(?!\1).){1,120})\1",
)
_AXIS_ATTR_RE = re.compile(r"<[^>]*\bdata-axis=(?:\"([^\"]*)\"|'([^']*)')[^>]*>", re.IGNORECASE)
_AXIS_LABEL_ATTR_RE = re.compile(
    r"\bdata-axis-label=(?:\"([^\"]*)\"|'([^']*)')", re.IGNORECASE
)
_AXIS_BREAK_MARKERS: tuple[str, ...] = (
    "data-axis-break",
    "axis-break",
    "axis_break",
    "broken axis",
    "axisbreak",
)

#: The eight accuracy points, in the order they are reported. A quantitative
#: scene must pass all eight; there is no weighting and no partial pass.
POINTS: tuple[tuple[str, str], ...] = (
    ("quantities_are_declared", "a scene that draws a quantity declares it"),
    ("declaration_is_complete", "the declaration carries every required field and no invented one"),
    ("data_source_is_cited_on_screen", "the frame shows the source the numbers come from"),
    ("scale_is_declared", "the declared scale names its kind, its axes and their units"),
    ("axes_are_labelled", "every axis carries a visible label, in the file and on the frame"),
    ("scale_is_not_misleading", "no truncated range, fake zero baseline or disguised log axis"),
    ("statistics_are_cited", "every number on screen is declared and traces to the source"),
    ("matches_the_design_spec", "the accuracy claim agrees with the scene's design spec"),
)


# --------------------------------------------------------------------------- #
# small helpers
# --------------------------------------------------------------------------- #
def _finding(message: str, severity: str = "critical") -> dict[str, str]:
    return {"severity": severity, "message": message}


def _is_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _number(value: object) -> float | None:
    """Return *value* as a float, or None when it is not a usable number."""
    if _is_number(value):
        return float(value)  # type: ignore[arg-type]
    if isinstance(value, str):
        try:
            return float(value.strip())
        except ValueError:
            return None
    return None


def visible_text(page: str) -> str:
    """Return the text a viewer actually reads on the frame.

    ``<script>``/``<style>`` blocks and every tag (with its attributes) are
    removed, so a CSS rule such as ``width: 100%`` cannot masquerade as a
    statistic and a shader constant cannot masquerade as data. What is left is
    what the scene puts in front of the viewer.
    """
    without_code = _SCRIPT_STYLE_RE.sub(" ", page)
    stripped = _TAG_RE.sub(" ", without_code)
    return re.sub(r"\s+", " ", stripped).strip()


def find_statistics(text: str) -> list[str]:
    """Return each measurement-looking string in *text*, in reading order."""
    found: list[str] = []
    for match in _STATISTIC_RE.finditer(text):
        token = re.sub(r"\s+", "", match.group(0))
        if token and token not in found:
            found.append(token)
    return found


def drawn_text(texts: Mapping[str, str]) -> str:
    """Return the text a scene's own code writes onto the frame.

    ``fillText("66%")`` and ``textContent = "66%"`` put a number in front of the
    viewer without it ever appearing in the HTML, so a review that only reads
    markup cannot see a chart drawn on a canvas. Only the call shapes that draw
    text are read: layout values such as ``style.width = "50%"`` are not data.
    """
    chunks: list[str] = []
    for name, text in sorted(texts.items()):
        if Path(name).suffix.lower() not in _CODE_SUFFIXES:
            continue
        for match in _DRAWN_TEXT_RE.finditer(text):
            chunks.append(match.group(2))
    return "\n".join(chunks)


def frame_statistics(texts: Mapping[str, str]) -> list[str]:
    """Return every measurement the viewer can read on the frame.

    That is the visible text of the markup plus the text the scene's scripts
    draw. Numbers a script computes into an attribute are covered by the scene's
    declaration instead; this is the set the review can see without running code.
    """
    shown: list[str] = []
    for token in find_statistics(_html_visible(texts)) + find_statistics(drawn_text(texts)):
        if token not in shown:
            shown.append(token)
    return shown


def _html_visible(texts: Mapping[str, str]) -> str:
    """Visible text of every HTML file in an already-loaded scene."""
    return "\n".join(
        visible_text(text)
        for name, text in sorted(texts.items())
        if name.lower().endswith((".html", ".htm"))
    )


def _normalise_statistic(value: object) -> str:
    return re.sub(r"\s+", "", _text(value)).lower()


def _tokens(value: object) -> set[str]:
    return {
        word
        for word in re.split(r"[^0-9a-z]+", _text(value).lower())
        if len(word) >= 3
    }


def _declarations_payload(payload: object) -> list[Mapping[str, Any]]:
    """Return the declaration entries from any accepted top-level shape."""
    if isinstance(payload, Mapping):
        scenes = payload.get("scenes", payload)
    else:
        scenes = payload
    if isinstance(scenes, Mapping):
        entries: list[Mapping[str, Any]] = []
        for key in sorted(map(str, scenes)):
            if key in ("schema_version", "version", "kind", "notes"):
                continue
            value = scenes[key]
            if isinstance(value, Mapping):
                entry = dict(value)
                entry.setdefault("scene_id", key)
                entries.append(entry)
        return entries
    if isinstance(scenes, list):
        return [item for item in scenes if isinstance(item, Mapping)]
    return []


def load_declarations(run_dir: Path) -> dict[str, Mapping[str, Any]]:
    """Load ``rendering/scene-accuracy.json`` as ``scene_id -> declaration``."""
    target = Path(run_dir) / DECLARATION_PATH
    try:
        payload = json.loads(target.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    declarations: dict[str, Mapping[str, Any]] = {}
    for entry in _declarations_payload(payload):
        scene_id = _text(entry.get("scene_id")) or _text(entry.get("id"))
        if scene_id:
            declarations[scene_id] = entry
    return declarations


# --------------------------------------------------------------------------- #
# schema validation
# --------------------------------------------------------------------------- #
def validate_declaration(entry: object) -> list[dict[str, str]]:
    """Validate one scene's accuracy declaration against the schema.

    Every finding carries a ``severity``. Missing or unknown fields, a
    non-boolean ``quantitative``, a numeric axis without a unit and a statistic
    without a source are all critical: the declaration is the only place the
    provenance of the numbers is written down, so a half-written one is
    indistinguishable from no declaration at all.
    """
    findings: list[dict[str, str]] = []
    if not isinstance(entry, Mapping):
        return [_finding("the accuracy declaration is not an object")]

    quantitative = entry.get("quantitative")
    if not isinstance(quantitative, bool):
        findings.append(_finding("quantitative must be true or false"))
        return findings

    allowed = set(DECLARATION_META_FIELDS) | {"quantitative", "data_source", "scale", "statistics", "note"}
    for key in sorted(str(key) for key in entry):
        if key not in allowed:
            findings.append(_finding(f"unknown accuracy field {key!r}"))

    note = _text(entry.get("note"))
    if word_count(note) < 5:
        findings.append(_finding("note must state in at least five words how the numbers are shown"))
    elif has_placeholder(note):
        findings.append(_finding("note still contains placeholder text"))

    if not quantitative:
        for key in ("data_source", "scale", "statistics"):
            if entry.get(key) not in (None, {}, []):
                findings.append(
                    _finding(
                        f"{key} must be empty for a non-quantitative scene, or set "
                        "quantitative to true and declare the data"
                    )
                )
        return findings

    findings.extend(_validate_data_source(entry.get("data_source")))
    findings.extend(_validate_scale(entry.get("scale")))
    findings.extend(_validate_statistics(entry.get("statistics")))
    return findings


def _validate_data_source(block: object) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    if not isinstance(block, Mapping):
        return [_finding("data_source is required for a quantitative scene and must be an object")]
    for key in sorted(str(key) for key in block):
        if key not in DATA_SOURCE_FIELDS:
            findings.append(_finding(f"unknown data_source field {key!r}"))
    name = _text(block.get("name"))
    url = _text(block.get("url"))
    caption = _text(block.get("caption"))
    if word_count(name) < 2:
        findings.append(_finding("data_source.name must name the source in at least two words"))
    elif has_placeholder(name):
        findings.append(_finding("data_source.name still contains placeholder text"))
    if not url:
        findings.append(_finding("data_source.url is required: a named source needs a link"))
    elif not _URL_RE.match(url):
        findings.append(_finding("data_source.url must be an http(s) URL"))
    if not _text(block.get("retrieved")):
        findings.append(_finding("data_source.retrieved is required (the date the data was read)"))
    if word_count(caption) < 3:
        findings.append(
            _finding("data_source.caption must be the on-screen citation, at least three words")
        )
    return findings


def _validate_scale(block: object) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    if not isinstance(block, Mapping):
        return [_finding("scale is required for a quantitative scene and must be an object")]
    for key in sorted(str(key) for key in block):
        if key not in SCALE_FIELDS:
            findings.append(_finding(f"unknown scale field {key!r}"))
    kind = _text(block.get("kind")).lower()
    if kind not in SCALE_KINDS:
        findings.append(_finding(f"scale.kind must be one of {list(SCALE_KINDS)}"))
    axes = block.get("axes")
    if not isinstance(axes, list) or not axes:
        findings.append(_finding("scale.axes must list at least one axis"))
        return findings
    seen: list[str] = []
    for index, axis in enumerate(axes):
        findings.extend(_validate_axis(axis, index, seen))
    if not any(
        isinstance(axis, Mapping) and _text(axis.get("type")).lower() == "numeric"
        for axis in axes
    ):
        findings.append(_finding("a quantitative scene must declare at least one numeric axis"))
    if kind == "log" and not any(
        isinstance(axis, Mapping) and "log" in _text(axis.get("label")).lower()
        for axis in axes
    ):
        findings.append(
            _finding("a log scale must say so in an axis label; a disguised log axis misleads")
        )
    return findings


def _validate_axis(axis: object, index: int, seen: list[str]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    if not isinstance(axis, Mapping):
        return [_finding(f"scale.axes[{index}] is not an object")]
    axis_type = _text(axis.get("type")).lower()
    if axis_type not in AXIS_TYPES:
        return [_finding(f"scale.axes[{index}].type must be one of {list(AXIS_TYPES)}")]
    required = AXIS_FIELDS[axis_type]
    for key in sorted(str(key) for key in axis):
        if key not in required:
            findings.append(_finding(f"scale.axes[{index}] has unknown field {key!r}"))
    for key in required:
        if axis.get(key) is None:
            findings.append(_finding(f"scale.axes[{index}].{key} is required"))
    name = _text(axis.get("axis")).lower()
    if not name:
        findings.append(_finding(f"scale.axes[{index}].axis must name the axis"))
    elif name in seen:
        findings.append(_finding(f"scale.axes[{index}].axis {name!r} is declared twice"))
    else:
        seen.append(name)
    if word_count(axis.get("label")) < 1:
        findings.append(_finding(f"scale.axes[{index}].label must be the visible axis label"))
    elif has_placeholder(axis.get("label")):
        findings.append(_finding(f"scale.axes[{index}].label still contains placeholder text"))
    if axis_type == "categorical":
        categories = axis.get("categories")
        if not isinstance(categories, list) or len(categories) < 2:
            findings.append(
                _finding(f"scale.axes[{index}].categories must list at least two categories")
            )
        elif not all(_text(item) for item in categories):
            findings.append(_finding(f"scale.axes[{index}].categories must not be blank"))
        return findings
    unit = _text(axis.get("unit"))
    if not unit:
        findings.append(
            _finding(f"scale.axes[{index}].unit is required: an axis without a unit is unreadable")
        )
    low = _number(axis.get("min"))
    high = _number(axis.get("max"))
    if low is None or high is None:
        findings.append(_finding(f"scale.axes[{index}] min and max must be numbers"))
    elif high <= low:
        findings.append(_finding(f"scale.axes[{index}].max must be greater than min"))
    for key in ("zero_baseline", "break"):
        if not isinstance(axis.get(key), bool):
            findings.append(_finding(f"scale.axes[{index}].{key} must be true or false"))
    return findings


def _validate_statistics(block: object) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    if block is None:
        return findings
    if not isinstance(block, list):
        return [_finding("statistics must be a list (an empty one is fine)")]
    for index, item in enumerate(block):
        if not isinstance(item, Mapping):
            findings.append(_finding(f"statistics[{index}] is not an object"))
            continue
        for key in sorted(str(key) for key in item):
            if key not in STATISTIC_FIELDS:
                findings.append(_finding(f"statistics[{index}] has unknown field {key!r}"))
        text = _text(item.get("text"))
        if not text:
            findings.append(_finding(f"statistics[{index}].text must be the string shown on screen"))
        elif not find_statistics(text):
            findings.append(
                _finding(f"statistics[{index}].text {text!r} contains no measurement to cite")
            )
        if _number(item.get("value")) is None:
            findings.append(_finding(f"statistics[{index}].value must be a number"))
        if not _text(item.get("unit")):
            findings.append(_finding(f"statistics[{index}].unit is required"))
        if word_count(item.get("source")) < 2:
            findings.append(
                _finding(f"statistics[{index}].source must name where this number comes from")
            )
    return findings


# --------------------------------------------------------------------------- #
# reading a run
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class AccuracyFacts:
    """Everything the eight points are allowed to look at, gathered once."""

    scene_id: str
    declaration: Mapping[str, Any] | None
    design: Mapping[str, Any]
    texts: Mapping[str, str]
    quantity_markers: tuple[str, ...]
    duration: float
    declared_in_run: bool

    @property
    def page_text(self) -> str:
        return self.texts.get("index.html", "")

    @property
    def all_text(self) -> str:
        return "\n".join(self.texts.values())

    @property
    def visible(self) -> str:
        """Visible text of every HTML file in the scene, not only index.html."""
        return _html_visible(self.texts)

    @property
    def quantitative(self) -> bool:
        """The declaration's verdict, defaulting to what the files show."""
        declaration = self.declaration
        if isinstance(declaration, Mapping) and isinstance(declaration.get("quantitative"), bool):
            return bool(declaration["quantitative"])
        return bool(self.quantity_markers)

    def block(self, name: str) -> Mapping[str, Any]:
        declaration = self.declaration
        value = declaration.get(name) if isinstance(declaration, Mapping) else None
        return value if isinstance(value, Mapping) else {}

    def axes(self) -> list[Mapping[str, Any]]:
        axes = self.block("scale").get("axes")
        if not isinstance(axes, list):
            return []
        return [axis for axis in axes if isinstance(axis, Mapping)]

    def statistics(self) -> list[Mapping[str, Any]]:
        statistics = self.declaration.get("statistics") if isinstance(self.declaration, Mapping) else None
        if not isinstance(statistics, list):
            return []
        return [item for item in statistics if isinstance(item, Mapping)]

    def design_accuracy(self) -> Mapping[str, Any]:
        block = self.design.get("scientific_accuracy")
        return block if isinstance(block, Mapping) else {}


def quantity_markers(texts: Mapping[str, str]) -> tuple[str, ...]:
    """Return the markers that show this scene draws a quantity, if any.

    A scene that draws a bar chart, an axis or a measurement in its visible text
    has something to declare. A scene that draws a diagram has not.
    """
    haystack = "\n".join(texts.values()).lower()
    found = [marker for marker in _QUANTITY_MARKERS if marker in haystack]
    if frame_statistics(texts):
        found.append("visible-measurement")
    return tuple(found)


def accuracy_facts(
    run_dir: Path,
    scene_id: str,
    declarations: Mapping[str, Mapping[str, Any]] | None = None,
    designs: Mapping[str, Mapping[str, Any]] | None = None,
    manifest: Mapping[str, Mapping[str, Any]] | None = None,
) -> AccuracyFacts:
    """Gather the facts for one scene from one run directory."""
    root = Path(run_dir)
    declarations = load_declarations(root) if declarations is None else declarations
    designs = load_design_specs(root) if designs is None else designs
    manifest = load_manifest(root) if manifest is None else manifest
    texts = _scene_text(root / "animations" / scene_id)
    design = designs.get(scene_id) or {}
    entry = manifest.get(scene_id) or {}
    duration = _number(entry.get("duration")) or 0.0
    return AccuracyFacts(
        scene_id=scene_id,
        declaration=declarations.get(scene_id),
        design=design,
        texts=texts,
        quantity_markers=quantity_markers(texts),
        duration=duration,
        declared_in_run=(root / DECLARATION_PATH).is_file(),
    )


# --------------------------------------------------------------------------- #
# the eight points
# --------------------------------------------------------------------------- #
def _point_declared(facts: AccuracyFacts) -> tuple[bool, str]:
    if facts.declaration is None:
        if facts.quantity_markers:
            return False, (
                "the scene shows quantities ("
                + ", ".join(facts.quantity_markers[:3])
                + ") but has no entry in "
                + DECLARATION_PATH
            )
        return True, "no quantity is drawn, so there is nothing to declare"
    quantitative = facts.declaration.get("quantitative")
    if not isinstance(quantitative, bool):
        return False, "quantitative is not true or false"
    if quantitative and not facts.quantity_markers:
        return False, (
            "the declaration claims quantities but no axis, chart or measurement "
            "appears in the scene files"
        )
    if quantitative:
        return True, f"quantitative scene declared with markers {list(facts.quantity_markers[:3])}"
    return True, "declared non-quantitative"


def _point_complete(facts: AccuracyFacts) -> tuple[bool, str]:
    if facts.declaration is None:
        return True, "no declaration is needed for this scene"
    findings = validate_declaration(facts.declaration)
    critical = [item["message"] for item in findings if item.get("severity") == "critical"]
    if critical:
        return False, "; ".join(critical[:4])
    return True, "every required field is present and no unknown field was found"


def _point_data_source(facts: AccuracyFacts) -> tuple[bool, str]:
    if not facts.quantitative or facts.declaration is None:
        return True, "no quantitative claim to source"
    block = facts.block("data_source")
    caption = _text(block.get("caption"))
    name = _text(block.get("name"))
    url = _text(block.get("url"))
    if not caption:
        return False, "a quantitative scene must show a source caption on the frame"
    haystack = facts.all_text.lower()
    if caption.lower() not in haystack:
        return False, (
            f"the caption {caption!r} is declared but never rendered by the scene; "
            "a citation the viewer cannot read is not a citation"
        )
    if not url and not name:
        return False, "the data source is neither a URL nor a named source"
    return True, f"frame cites {caption!r}"


def _point_scale(facts: AccuracyFacts) -> tuple[bool, str]:
    if not facts.quantitative or facts.declaration is None:
        return True, "no scale to declare"
    scale = facts.block("scale")
    kind = _text(scale.get("kind")).lower()
    axes = facts.axes()
    if kind not in SCALE_KINDS:
        return False, f"scale.kind {kind!r} is not one of {list(SCALE_KINDS)}"
    if not axes:
        return False, "scale.axes is empty"
    numeric = [axis for axis in axes if _text(axis.get("type")).lower() == "numeric"]
    if not numeric:
        return False, "a quantitative scene must declare at least one numeric axis"
    missing = [axis.get("axis") for axis in numeric if not _text(axis.get("unit"))]
    if missing:
        return False, f"axis {missing[0]!r} declares no unit, so its numbers are meaningless"
    return True, f"{kind} scale with {len(axes)} labelled axis/axes"


def _point_axes_labelled(facts: AccuracyFacts) -> tuple[bool, str]:
    if not facts.quantitative or facts.declaration is None:
        return True, "no axes to label"
    haystack = facts.all_text.lower()
    problems: list[str] = []
    for axis in facts.axes():
        label = _text(axis.get("label"))
        name = _text(axis.get("axis")) or "?"
        if not label:
            problems.append(f"axis {name!r} has no label")
        elif label.lower() not in haystack:
            problems.append(
                f"axis {name!r} is labelled {label!r} in the declaration but that label "
                "never appears in the scene files"
            )
        categories = axis.get("categories")
        if isinstance(categories, list):
            absent = [item for item in categories if _text(item).lower() not in haystack]
            if absent:
                problems.append(
                    f"axis {name!r} declares category {absent[0]!r}, which the scene never draws"
                )
    # The other direction: an axis the scene draws but never labels is exactly
    # the defect the viewer sees, so it is caught here rather than in a spec.
    for match in _AXIS_ATTR_RE.finditer(facts.all_text):
        element = match.group(0)
        name = (match.group(1) or match.group(2) or "").strip() or "axis"
        label = _AXIS_LABEL_ATTR_RE.search(element)
        if not label or not (label.group(1) or label.group(2) or "").strip():
            problems.append(f"{name} axis element has no data-axis-label")
    if problems:
        return False, "; ".join(problems[:4])
    return True, f"{len(facts.axes())} axis/axes labelled on the frame"


def _source_text(block: Mapping[str, Any]) -> str:
    """Everything that identifies the declared source, for provenance matching."""
    return " ".join(
        _text(block.get(key)) for key in ("name", "url", "caption")
    )


def _source_resolves(source: object, data_source: Mapping[str, Any]) -> bool:
    """True when a statistic's source is the declared data source (or a link)."""
    text = _text(source)
    if not text:
        return False
    if _URL_RE.match(text):
        return True
    shared = _tokens(text) & _tokens(_source_text(data_source))
    return bool(shared)


def _value_matches_text(value: object, text: str) -> bool:
    """True when the number in a statistic's text agrees with its declared value."""
    number = _number(value)
    if number is None:
        return True
    found = [_number(token) for token in re.findall(r"\d+(?:[.,]\d+)?", text)]
    for candidate in found:
        if candidate is None:
            continue
        if abs(candidate - number) < 1e-6:
            return True
        if abs(candidate - number * 100) < 1e-6 or abs(candidate * 100 - number) < 0.5:
            return True
    return False


def _point_scale_not_misleading(facts: AccuracyFacts) -> tuple[bool, str]:
    if not facts.quantitative or facts.declaration is None:
        return True, "no scale to mislead with"
    problems: list[str] = []
    haystack = facts.all_text.lower()
    kind = _text(facts.block("scale").get("kind")).lower()
    for axis in facts.axes():
        name = _text(axis.get("axis")) or "?"
        axis_type = _text(axis.get("type")).lower()
        if axis_type != "numeric":
            continue
        low = _number(axis.get("min"))
        high = _number(axis.get("max"))
        zero = axis.get("zero_baseline")
        broken = axis.get("break")
        if low is None or high is None:
            problems.append(f"axis {name!r} has no numeric range")
            continue
        if high <= low:
            problems.append(f"axis {name!r} range {low}..{high} is empty")
        if zero is True and low > 0:
            problems.append(
                f"axis {name!r} claims zero_baseline but starts at {low}, so the "
                "bars are drawn against a cropped range"
            )
        elif zero is False and low > 0 and broken is not True:
            problems.append(
                f"axis {name!r} starts at {low} (not zero) without declaring a break, "
                "which exaggerates every difference on it"
            )
        elif broken is True and not any(marker in haystack for marker in _AXIS_BREAK_MARKERS):
            problems.append(
                f"axis {name!r} declares a break but the frame shows no break marker"
            )
        if kind == "log":
            if low <= 0:
                problems.append(f"axis {name!r} is logarithmic but starts at {low}")
            if not any(
                "log" in _text(candidate.get("label")).lower()
                for candidate in facts.axes()
            ):
                problems.append("the scene uses a log scale that no axis label admits")
    # A plotted value outside the declared range means the axis is cropped.
    for statistic in facts.statistics():
        value = _number(statistic.get("value"))
        if value is None:
            continue
        unit = _text(statistic.get("unit")).lower()
        for axis in facts.axes():
            if _text(axis.get("type")).lower() != "numeric":
                continue
            if _text(axis.get("unit")).lower() != unit:
                continue
            low = _number(axis.get("min"))
            high = _number(axis.get("max"))
            if low is None or high is None:
                continue
            if value < low or value > high:
                problems.append(
                    f"the plotted value {value}{unit} falls outside axis "
                    f"{_text(axis.get('axis'))!r} ({low}..{high})"
                )
                break
    if problems:
        return False, "; ".join(problems[:4])
    return True, "no cropped range, fake baseline or disguised log axis"


def _point_statistics_cited(facts: AccuracyFacts) -> tuple[bool, str]:
    if not facts.quantitative or facts.declaration is None:
        return True, "no numbers to cite"
    data_source = facts.block("data_source")
    problems: list[str] = []
    declared: list[str] = []
    for index, statistic in enumerate(facts.statistics()):
        text = _text(statistic.get("text"))
        declared.append(_normalise_statistic(text))
        if text and text.lower() not in facts.all_text.lower():
            problems.append(f"statistic {text!r} is declared but never shown")
        if not _source_resolves(statistic.get("source"), data_source):
            problems.append(
                f"statistic {text or index!r} cites {_text(statistic.get('source'))!r}, "
                "which does not name the declared data source"
            )
        if not _value_matches_text(statistic.get("value"), text):
            problems.append(
                f"statistic {text!r} disagrees with its declared value "
                f"{_text(statistic.get('value'))}"
            )
    shown = frame_statistics(facts.texts)
    uncited = [
        token
        for token in shown
        if _normalise_statistic(token) not in declared
        and not any(_normalise_statistic(token) in item for item in declared)
    ]
    if uncited:
        problems.append(
            "the frame shows "
            + ", ".join(uncited[:3])
            + " with no declared source"
        )
    if problems:
        return False, "; ".join(problems[:4])
    return True, f"{len(declared)} on-screen statistic(s) traced to the declared source"


def _point_matches_design(facts: AccuracyFacts) -> tuple[bool, str]:
    block = facts.design_accuracy()
    design_quantitative = block.get("quantitative")
    if not isinstance(design_quantitative, bool):
        return False, "the design spec records no scientific_accuracy.quantitative verdict"
    if design_quantitative != facts.quantitative:
        return False, (
            f"the design spec says quantitative={design_quantitative} while the "
            f"accuracy declaration and the scene say {facts.quantitative}"
        )
    if not design_quantitative:
        leaked = frame_statistics(facts.texts)
        if leaked:
            return False, (
                "the design spec declares no quantitative claim but the frame shows "
                + ", ".join(leaked[:3])
            )
        return True, "both artifacts agree the scene states no quantity"
    design_source = _text(block.get("data_source"))
    declared_source = _source_text(facts.block("data_source"))
    if not _tokens(design_source) & _tokens(declared_source):
        return False, (
            "the design spec's data_source does not name the source the accuracy "
            "declaration cites"
        )
    if not _text(block.get("scale")):
        return False, "the design spec declares no scale for a quantitative scene"
    return True, "design spec and accuracy declaration agree"


_CHECKS = (
    _point_declared,
    _point_complete,
    _point_data_source,
    _point_scale,
    _point_axes_labelled,
    _point_scale_not_misleading,
    _point_statistics_cited,
    _point_matches_design,
)

if len(_CHECKS) != 8 or len(POINTS) != 8:  # pragma: no cover - import invariant
    raise AssertionError("the accuracy review must have exactly eight points")


# --------------------------------------------------------------------------- #
# the review
# --------------------------------------------------------------------------- #
def review_scene(facts: AccuracyFacts) -> dict[str, Any]:
    """Run all eight points against one scene, in the canonical order."""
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
        "quantitative": facts.quantitative,
        "ok": all(point["ok"] for point in points),
        "points": points,
        "failed_points": [point["point"] for point in points if not point["ok"]],
    }


def review_run(run_dir: Path) -> dict[str, Any]:
    """Review every scene in one run and return ``reports/scene-accuracy.json``.

    A scene counts if it has a manifest entry, a design spec, a directory under
    ``animations/`` or an accuracy declaration. A declaration that names a scene
    which does not exist is a critical finding: it is a claim about a frame
    nobody made.
    """
    root = Path(run_dir)
    declarations = load_declarations(root)
    designs = load_design_specs(root)
    manifest = load_manifest(root)
    scenes_dir = root / "animations"
    discovered = (
        {
            path.name
            for path in scenes_dir.iterdir()
            if path.is_dir() and not path.name.startswith(".")
        }
        if scenes_dir.is_dir()
        else set()
    )
    discovered.discard("shared")
    scene_ids = sorted(set(manifest) | set(designs) | set(declarations) | discovered)

    findings: list[dict[str, str]] = []
    if not scene_ids:
        findings.append(_finding("no scenes were generated"))
    for scene_id in sorted(set(declarations) - (set(manifest) | set(designs) | discovered)):
        findings.append(
            _finding(
                f"{DECLARATION_PATH} describes {scene_id!r}, which no scene, manifest "
                "entry or design spec corresponds to"
            )
        )

    reviews = [
        review_scene(accuracy_facts(root, scene_id, declarations, designs, manifest))
        for scene_id in scene_ids
    ]

    quantitative_scenes = [review["scene_id"] for review in reviews if review["quantitative"]]
    if quantitative_scenes and not (root / DECLARATION_PATH).is_file():
        findings.append(
            _finding(
                f"{DECLARATION_PATH} is missing although "
                + ", ".join(quantitative_scenes[:3])
                + " show quantities"
            )
        )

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

    ok = (
        bool(reviews)
        and all(review["ok"] for review in reviews)
        and not any(
            finding["severity"] == "critical" and "point" not in finding
            for finding in findings
        )
    )
    return {
        "schema_version": SCHEMA_VERSION,
        "kind": "scene-accuracy",
        "ok": ok,
        "point_count": len(POINTS),
        "scene_count": len(reviews),
        "quantitative_scenes": quantitative_scenes,
        "scenes": reviews,
        "points": points,
        "failed_scenes": [review["scene_id"] for review in reviews if not review["ok"]],
        "findings": findings,
    }


def write_report(run_dir: Path, report: Mapping[str, Any]) -> Path:
    """Write ``reports/scene-accuracy.json`` atomically and return its path."""
    target = Path(run_dir) / REPORT_PATH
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
            f"{report.get('point_count', 0)} accuracy points "
            f"({len(report.get('quantitative_scenes') or [])} quantitative)"
        )
    failed = [
        f"{point['point']}:{point['name']}"
        for point in report.get("points", [])
        if isinstance(point, Mapping) and not point.get("ok")
    ]
    scenes = ", ".join(report.get("failed_scenes", []) or []) or "no scenes"
    return f"accuracy review failed for {scenes}: {', '.join(failed) or 'no scenes present'}"


# --------------------------------------------------------------------------- #
# writing a declaration (the tool the authoring phase calls)
# --------------------------------------------------------------------------- #
def record_declaration(run_dir: Path, entry: Mapping[str, Any]) -> dict[str, Any]:
    """Validate one declaration, merge it into the run's file and report back.

    The authoring phase calls this through ``declare_scene_accuracy`` so a
    malformed declaration is rejected at the moment it is written, with the exact
    field named, instead of surfacing as a failed gate three steps later. A
    rejected declaration is *not* written: the gate must never be able to read a
    half-corrected file.
    """
    findings = validate_declaration(entry)
    critical = [item for item in findings if item.get("severity") == "critical"]
    if critical:
        return {
            "ok": False,
            "written": False,
            "findings": findings,
            "errors": [item["message"] for item in critical],
        }
    scene_id = _text(entry.get("scene_id"))
    if not scene_id:
        return {
            "ok": False,
            "written": False,
            "findings": [_finding("scene_id is required")],
            "errors": ["scene_id is required"],
        }
    target = Path(run_dir) / DECLARATION_PATH
    payload: dict[str, Any] = {"schema_version": SCHEMA_VERSION}
    if target.is_file():
        try:
            existing = json.loads(target.read_text(encoding="utf-8"))
            if isinstance(existing, Mapping):
                payload.update({str(key): value for key, value in existing.items()})
        except (OSError, ValueError):
            payload = {"schema_version": SCHEMA_VERSION}
    scenes = payload.get("scenes")
    if not isinstance(scenes, Mapping):
        scenes = {}
    merged = dict(scenes)
    merged[scene_id] = {
        key: value for key, value in dict(entry).items() if key != "scene_id"
    }
    payload["scenes"] = merged
    payload["schema_version"] = SCHEMA_VERSION
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temporary.replace(target)
    return {
        "ok": True,
        "written": True,
        "path": DECLARATION_PATH,
        "scene_id": scene_id,
        "quantitative": bool(entry.get("quantitative")),
        "findings": findings,
    }
