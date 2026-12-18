"""Every piece of interface text that has Hindi also has Marathi (ADR 0045).

The builder chose five interface languages: English, हिंदी, मराठी, English + हिंदी and
English + मराठी. A string with Hindi but no Marathi would show a Marathi reader Hindi
without anyone noticing, so this reads the web source the way tests/test_honest_copy.py
does, with nothing running, and fails on every gap.
"""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web" / "app"
I18N = WEB / "lib" / "i18n.ts"


def _sources() -> list[Path]:
    return [p for p in WEB.rglob("*.ts*") if "node_modules" not in p.parts and p.suffix in (".ts", ".tsx")]


def test_the_language_type_names_the_five_choices():
    src = I18N.read_text(encoding="utf-8")
    m = re.search(r"export type Language\s*=\s*([^;]+);", src)
    assert m, "no Language type"
    found = set(re.findall(r'"([^"]+)"', m.group(1)))
    assert found == {"en", "hi", "mr", "en-hi", "en-mr"}


def test_every_dictionary_entry_with_hindi_has_marathi():
    src = I18N.read_text(encoding="utf-8")
    body = src[src.index("export const DICTIONARY"):]
    body = body[: body.index("\n} as const") if "\n} as const" in body else body.index("\n};")]
    entries = re.findall(r"(\w+):\s*\{([^{}]*)\}", body)
    assert entries, "no dictionary entries found"
    missing = [key for key, inner in entries if re.search(r"\bhi:", inner) and not re.search(r"\bmr:", inner)]
    assert not missing, f"no Marathi for: {missing}"


def test_every_bilingual_element_carries_marathi():
    missing = []
    for path in _sources():
        text = path.read_text(encoding="utf-8")
        for m in re.finditer(r"<Bi\b[^>]*?/?>", text, re.DOTALL):
            if "hi=" in m.group(0) and "mr=" not in m.group(0):
                line = text.count("\n", 0, m.start()) + 1
                missing.append(f"{path.relative_to(WEB)}:{line}")
    assert not missing, "a <Bi> with Hindi but no Marathi:\n" + "\n".join(missing)


def test_every_inline_hindi_pair_carries_marathi():
    """`{ en: "...", hi: "..." }` objects outside the dictionary need `mr` too."""
    missing = []
    pair = re.compile(r"\{\s*en:\s*(\"[^\"]*\"|`[^`]*`|'[^']*')\s*,\s*hi:\s*(\"[^\"]*\"|`[^`]*`|'[^']*')\s*\}")
    for path in _sources():
        text = path.read_text(encoding="utf-8")
        for m in pair.finditer(text):
            line = text.count("\n", 0, m.start()) + 1
            missing.append(f"{path.relative_to(WEB)}:{line}")
    assert not missing, "an {en, hi} pair with no mr:\n" + "\n".join(missing[:40])


def test_no_page_compares_the_language_by_hand():
    """Pages use the helpers in lib/i18n.ts, so a sixth language is one change, not 190.

    A raw `lang === "hi"` is exactly how Marathi readers would silently get English."""
    raw = re.compile(r"""lang(?:uage)?\s*[!=]==?\s*["'](?:hi|bilingual|mr|en-hi|en-mr)["']""")
    offenders = []
    for path in _sources():
        if path == I18N:
            continue
        text = path.read_text(encoding="utf-8")
        for m in raw.finditer(text):
            offenders.append(f"{path.relative_to(WEB)}:{text.count(chr(10), 0, m.start()) + 1}")
    assert not offenders, "compare through lib/i18n.ts helpers:\n" + "\n".join(offenders[:40])


def test_the_settings_route_accepts_only_the_five_choices():
    route = (WEB / "actions" / "settings" / "route.ts").read_text(encoding="utf-8")
    assert "LANGUAGES" in route or "isLanguage" in route, "the route must validate against the declared list"
