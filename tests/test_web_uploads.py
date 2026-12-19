"""The web side of large uploads (E1, ADR 0050): the resume logic, and rules on the source."""
import re
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web" / "app"


def test_the_browser_side_resumes_retries_and_refuses():
    node = shutil.which("node")
    if not node:
        pytest.skip("node is not installed")
    done = subprocess.run(
        [node, "--experimental-strip-types", "--no-warnings", "--test", "tests/web/chunked_upload.test.mjs"],
        cwd=ROOT, capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert done.returncode == 0, done.stdout + done.stderr


def test_every_mutating_handler_refuses_a_cross_site_request_first():
    """The first statement, so nothing is read or forwarded before it."""
    seen = 0
    for path in WEB.rglob("route.ts"):
        text = path.read_text(encoding="utf-8")
        for m in re.finditer(r"export async function (?:POST|PUT|PATCH|DELETE)\(", text):
            body = text[m.start():]
            body = body[re.search(r"\)\s*(?::[^{]+)?\{\n", body).end():]
            assert body.lstrip().startswith("if (isCrossSite(request)) return "), path
            seen += 1
    assert seen >= 4
    upload = WEB / "actions" / "upload"
    assert len(list(upload.rglob("route.ts"))) >= 6


def test_the_upload_proxies_validate_the_id_they_build_a_path_from():
    for path in [*(WEB / "actions" / "upload").rglob("route.ts"), *(WEB / "takeaway" / "original").rglob("route.ts")]:
        if "[" in str(path):
            assert "UUID.test(" in path.read_text(encoding="utf-8"), path


def test_nothing_but_the_resume_note_is_kept_in_the_browser():
    users = {p.relative_to(WEB).as_posix() for p in WEB.rglob("*.ts*")
             if re.search(r"(?:session|local)Storage", p.read_text(encoding="utf-8"))}
    assert users <= {"components/EvidenceUploader.tsx", "lib/chunkedUpload.ts", "components/VoiceAssistant.tsx"}, users
    uploader = (WEB / "components" / "EvidenceUploader.tsx").read_text(encoding="utf-8")
    assert not re.search(r"Storage\.setItem", uploader)


def test_the_small_form_can_be_reached_and_posted_with_scripting_off():
    uploader = (WEB / "components" / "EvidenceUploader.tsx").read_text(encoding="utf-8")
    form = uploader[uploader.index("<form"):]
    for needed in ('method="post"', 'action="/actions/upload"', 'encType="multipart/form-data"',
                   'name="case_id"', 'name="doc_class"', 'name="level"', 'name="file"', "<noscript>"):
        assert needed in form, needed
    # The page is streamed in behind this skeleton, hidden until a script reveals it.
    skeleton = (WEB / "loading.tsx").read_text(encoding="utf-8")
    assert '<noscript>' in skeleton and 'div[hidden][id^="S:"]{display:block!important}' in skeleton


def test_the_limits_on_screen_are_the_ones_the_server_applies():
    from api.config import Settings
    from infra.intake import MAX_BYTES

    text = (WEB / "lib" / "chunkedUpload.ts").read_text(encoding="utf-8")
    shown = {k: int(v) * 1024 * 1024 for k, v in re.findall(r"export const (\w+_BYTES) = (\d+) \* MB;", text)}
    assert shown == {
        "MAX_UPLOAD_BYTES": Settings.model_fields["ordin_upload_max_bytes"].default,
        "PDF_READ_BYTES": Settings.model_fields["ordin_parse_max_bytes"].default,
        "OTHER_READ_BYTES": MAX_BYTES,
    }
