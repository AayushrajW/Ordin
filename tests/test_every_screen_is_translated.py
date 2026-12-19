"""No screen shows English to somebody who chose Hindi or Marathi (ADR 0045).

`tests/test_i18n_marathi.py` checks that Hindi never appears without Marathi. Nothing
checked the English that had neither, so whole screens stayed in English behind a menu in
Marathi. `scripts/untranslated.mjs` reads the web source with the TypeScript parser and
lists every such string; this runs it. Nothing else is running: no server, no database.

The second half checks that `web/app/lib/labels.ts` has words for every code the Python
and the policy files can send, so a new rank or field cannot arrive on a screen untranslated.
"""
import re
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

from domain.capabilities import OFFENCE_TAGS, RANK_LABELS
from domain.enums import AuditAction, JobStage, NotRead, PartyRole
from domain.extraction import EXTRACTORS
from domain.integrity import VerificationState
from domain.review import CHECKLIST

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "web" / "app" / "lib"
LABELS = (LIB / "labels.ts").read_text(encoding="utf-8")


def _checker(*arguments: str) -> subprocess.CompletedProcess:
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    done = subprocess.run([node, "scripts/untranslated.mjs", *arguments], cwd=ROOT,
                          capture_output=True, text=True, encoding="utf-8", timeout=120)
    if done.returncode == 2 and "TypeScript is not installed" in done.stderr:
        pytest.skip("web/node_modules is not installed")
    return done


def test_every_screen_is_translated():
    done = _checker()
    assert done.returncode == 0, done.stdout[-6000:] + done.stderr


@pytest.mark.parametrize("english", [
    "<p>Nothing here yet</p>",
    '<input placeholder="Seal number" />',
    "<p>{open ? \"Open\" : \"Closed\"}</p>",
    "<Notice tone=\"danger\" title={ERRORS[code]} />; const ERRORS = { x: \"That was refused.\" }",
    "<p>{when(at)}</p>",
    "<p>{t(`until ${when(at, \"en\")}`, `${when(at)} तक`, `${when(at, \"mr\")} पर्यंत`)}</p>",
    "<p>{t(\"Open case\", \"मामला खोलें\", \"Open case\")}</p>",
    "<p>{kind.replace(/_/g, \" \")}</p>",
])
def test_the_checker_finds_english(tmp_path, english):
    """A check nobody has seen fail is a check nobody can trust."""
    (tmp_path / "page.tsx").write_text(f"export const x = {english};\n", encoding="utf-8")
    assert _checker(str(tmp_path / "page.tsx")).returncode == 1


@pytest.mark.parametrize("fine", [
    "<p>{t(\"Nothing here yet\", \"यहाँ अभी कुछ नहीं\", \"येथे अद्याप काही नाही\")}</p>",
    "<p>{pick({ en: \"Open\", hi: \"खुला\", mr: \"खुले\" }, lang)}</p>",
    "<Bi en=\"Open\" hi=\"खुला\" mr=\"खुले\" lang={lang} />",
    "<p className=\"mt-2 flex items-center\">Ordin · SHA-256 · {when(at, lang)}</p>",
    "<p>{/* a note for us */}{record.reference}</p>",
    "<p>{add(n, \"late\", \"danger\", t(\"Late\", \"देर\", \"उशीर\"), \"/cases\")}</p>",
])
def test_the_checker_leaves_translated_text_alone(tmp_path, fine):
    (tmp_path / "page.tsx").write_text(f"export const x = {fine};\n", encoding="utf-8")
    done = _checker(str(tmp_path / "page.tsx"))
    assert done.returncode == 0, done.stdout


# ------------------------------------------------------------------ labels.ts knows every code

def _table(name: str, source: str = LABELS) -> str:
    """The body of one `const NAME ... = {` or `= [` or `textMap([` in the file."""
    m = re.search(rf"\bconst {name}\b[^\n]*=[^\n]*[\[{{]\n(.*?)\n[\]}}]", source, re.S)
    assert m, f"labels.ts has no {name}"
    return m.group(1)


def _keys(name: str, source: str = LABELS) -> set[str]:
    return set(re.findall(r"^  (\w+): \{", _table(name, source), re.M))


def _newest(policy: str) -> dict:
    files = sorted((ROOT / "policies").glob(f"{policy}.v*.yaml"), key=lambda p: int(p.stem.rsplit("v", 1)[1]))
    return yaml.safe_load(files[-1].read_text(encoding="utf-8"))


def test_every_post_and_what_it_may_do():
    table = _table("POST_KIND")
    for kind, spec in _newest("capabilities")["kinds"].items():
        assert f'en: "{spec["title"]}"' in table, f"{kind}: title"
        assert f'en: "{spec["about"]}"' in table, f"{kind}: about"


def test_every_rank():
    table = _table("RANK")
    missing = [c for c, label in RANK_LABELS.items() if f'  {c}: {{ en: "{label}"' not in table]
    assert not missing


def test_every_checklist_item():
    wanted = {c["label"] for r in _newest("completeness")["requirements"] for c in r["classes"]}
    assert not {w for w in wanted if f'en: "{w}"' not in _table("CHECKLIST")}


def test_every_review_question():
    table = _table("REVIEW_CHECK")
    assert not [k for k, label in CHECKLIST.items() if f'  {k}: {{ en: "{label}"' not in table]


def test_every_drafted_field():
    assert {e.key for e in EXTRACTORS} <= _keys("FIELD")


def test_every_code():
    assert set(OFFENCE_TAGS) == set(re.findall(r'value: "(\w+)"', _table("OFFENCE_TAGS")))
    assert {s.value for s in VerificationState} == _keys("VERIFICATION")
    assert {s.value for s in JobStage} <= _keys("STAGE")
    assert {s.value for s in NotRead} <= _keys("NOT_READ")
    assert {r.value for r in PartyRole} == _keys("PERSON_ROLE")
    assert {a.value for a in AuditAction} <= _keys("LABELS", (LIB / "actions.ts").read_text(encoding="utf-8"))


def test_every_verification_sentence():
    said = set(re.findall(r'VerificationState\.\w+, "([^"]+)"\)', (ROOT / "domain" / "integrity.py").read_text(encoding="utf-8")))
    said |= set(re.findall(r'facts\.version_id,\s*"([^"]+)"', (ROOT / "domain" / "integrity.py").read_text(encoding="utf-8")))
    said |= set(re.findall(r'^(?:NOT_KEPT|DERIVATIVE) = "([^"]+)"', (ROOT / "infra" / "verification.py").read_text(encoding="utf-8"), re.M))
    assert len(said) > 10
    table = _table("VERIFICATION_DETAIL") + LABELS[LABELS.index("const DISPOSED_DETAIL"):]
    # A disposal's sentence opens with a legal judgement the screen leaves out.
    missing = [s for s in said if f'en: "{s.split("lawfully ", 1)[-1]}"' not in table]
    assert not missing


def test_every_refusal_of_a_file():
    """A refused upload says why; a code with no words of its own says only "refused"."""
    source = (ROOT / "infra" / "intake.py").read_text(encoding="utf-8")
    codes = set(re.findall(r'^    [A-Z_]+ = "(\w+)"', source[source.index("class RejectionCode"):source.index("class UploadRejected")], re.M))
    assert codes
    assert codes <= set(re.findall(r"^  (\w+):", (LIB / "uploadErrors.ts").read_text(encoding="utf-8"), re.M))


def test_dates_are_india_time_with_latin_digits():
    """Run for real: the month in the reader's language, the figures always Latin."""
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    dates = (LIB / "dates.ts").read_text(encoding="utf-8").replace('"./i18n"', f'"{(LIB / "i18n.ts").as_uri()}"')
    script = dates + """
const at = "2026-12-19T20:15:00Z", now = Date.parse("2026-12-19T20:20:00Z");
console.log(JSON.stringify([
  when(at), formatDate(at, "hi"), formatDate(at, "mr", "date"), formatDate("2026-12-19", "en-hi", "date"),
  relative(at, "en", now), relative(at, "hi", now), relative(at, "mr", now),
  relative("2026-12-22T20:20:00Z", "mr", now), elapsed(at, "mr", now), when(null, "hi"), when("nonsense"),
]));
"""
    done = subprocess.run([node, "--experimental-strip-types", "--no-warnings", "--input-type=module-typescript", "-"],
                          input=script, capture_output=True, text=True, encoding="utf-8", timeout=60)
    if "bad option" in done.stderr or "ERR_INPUT_TYPE" in done.stderr or "--input-type" in done.stderr:
        pytest.skip("this node cannot run TypeScript")
    assert done.returncode == 0, done.stderr
    import json
    assert json.loads(done.stdout) == [
        "20 Dec, 01:45 IST", "20 दिसंबर 2026, 01:45 IST", "20 डिसेंबर 2026", "19 Dec 2026",
        "5 min ago", "5 मिनट पहले", "5 मिनिटांपूर्वी", "3 दिवसांत", "5 मिनिटे", "", "",
    ]
