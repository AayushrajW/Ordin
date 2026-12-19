"""Practice stations, people and cases, for showing Ordin to somebody (ADR 0055).

    python tasks.py showcase

Additive. They work at Bandra and Khar, in the real structure of config/structure.yaml: posted
nowhere else, they reach no case of another station. An officer later placed at Bandra, or
above it, would see these cases beside their own, as they would any other of that station.
The people are made here, by the
owner's role, because the application cannot make a demonstration account. The cases are not:
each is registered, filed, seized, reviewed and sent by those people through the running
API, so what a screen shows is what the product did. Run again, it adds only what is missing.

Development only. Every person is invented and every page says SPECIMEN.
"""
import asyncio
import sys
import tempfile
import textwrap
import time
import uuid
from datetime import date, timedelta
from pathlib import Path

import httpx
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from domain.capabilities import RANKS, load_capabilities
from domain.policy import latest_policy_path
from fixtures.generate import Doc, Field, _render

ROOT = Path(__file__).resolve().parent
# Where they work, all of it in config/structure.yaml already.
STATION, OTHER_STATION = "MUM-BDR", "MUM-KHR"
# who -> (name, kind, place, clearance, rank)
PEOPLE = {
    "sho": ("Arvind Deshpande", "sho", STATION, 3, None),
    "io": ("Meera Kulkarni", "io", STATION, 2, "inspector"),
    "writer": ("Kiran Pawar", "writer", STATION, 1, None),
    "malkhana": ("Sanjay Jadhav", "malkhana", STATION, 1, None),
    "reviewer": ("Imran Shaikh", "reviewer", STATION, 2, None),
    "records": ("Geeta More", "records_officer", STATION, 2, None),
    "sho_b": ("Rajesh Thakur", "sho", OTHER_STATION, 2, None),
    "sdpo": ("Farah Khan", "sdpo", "MUM-Z9-BDR", 2, None),
    "sp": ("Vikram Rane", "sp", "MUM-Z9", 2, None),
    "dig": ("Lata Menon", "dig", "MUM-RW", 2, None),
    "fsl": ("Nikhil Joshi", "fsl", "MUM-RW", 1, None),
    "prosecutor": ("Rohini Sawant", "prosecutor", "MUM-Z9", 2, None),
    "court": ("Anil Gokhale", "court", "MUM-Z9", 1, None),
    "auditor": ("Pooja Naik", "auditor", "MUM-Z9", 1, None),
}
TODAY = date.today()


def ago(days: int) -> str:
    return (TODAY - timedelta(days=days)).strftime("%d %B %Y")


async def people(settings) -> dict[str, str]:
    policy = load_capabilities(latest_policy_path(ROOT / "policies", "capabilities"))
    engine = create_async_engine(settings.owner_dsn)
    ids: dict[str, str] = {}
    async with engine.begin() as conn:
        async def one(sql, **p):
            return (await conn.execute(sa.text(sql), p)).scalar_one_or_none()

        organizations = dict((await conn.execute(sa.text(
            "SELECT DISTINCT ON (kind) kind, CAST(id AS text) FROM organization ORDER BY kind, name"))).all())
        at = {c: await one("SELECT id FROM jurisdiction WHERE code = :c", c=c) for c in {p[2] for p in PEOPLE.values()}}
        if None in at.values() or "police" not in organizations:
            raise SystemExit("  the Mumbai structure is not here: run `python tasks.py start` first")
        for key, (name, kind, place, clearance, rank) in PEOPLE.items():
            spec = policy.for_kind(kind)
            shown = name
            found = await one("SELECT id FROM app_user WHERE is_demo AND display_name = :n", n=shown)
            if found is None:
                code = rank or spec.default_rank or None
                where = {"o": organizations.get(spec.organization or "police", organizations["police"]), "j": at[place],
                         "k": kind}
                # The post the structure already has there, if nobody holds it.
                post = await one(
                    "SELECT p.id FROM post p WHERE p.organization_id = :o AND p.jurisdiction_id = :j AND p.kind = :k "
                    "AND (CAST(:rc AS text) IS NULL OR p.rank_code = :rc) "
                    "AND NOT EXISTS (SELECT 1 FROM app_user u WHERE u.post_id = p.id) ORDER BY p.title LIMIT 1",
                    rc=rank, **where) or await one(
                    "INSERT INTO post (id, organization_id, jurisdiction_id, title, kind, rank, rank_code, is_reviewer) "
                    "VALUES (gen_random_uuid(), :o, :j, :t, :k, :r, :rc, :rev) RETURNING id",
                    t=spec.title, r=RANKS.get(code) if code else None, rc=code, rev=kind == "reviewer", **where)
                found = await one(
                    "INSERT INTO app_user (id, post_id, display_name, clearance_level, is_active, is_demo) "
                    "VALUES (gen_random_uuid(), :p, :n, :c, true, true) RETURNING id", p=post, n=shown, c=clearance)
            ids[key] = str(found)
        ids["_b"], ids["_fsl"], ids["_court"] = (str(at[OTHER_STATION]), *[
            str(await one("SELECT post_id FROM app_user WHERE id = :u", u=ids[k])) for k in ("fsl", "court")])
        ids["_held"] = set((await conn.execute(sa.text(
            "SELECT reference FROM case_record WHERE reference LIKE 'MUM-BDR/2026/%'"))).scalars())
    await engine.dispose()
    return ids


class Desk:
    """One person's signed-in session against the running API."""

    def __init__(self, api: str, user_id: str) -> None:
        self.http = httpx.Client(base_url=api, timeout=180)
        self.call("POST", "/session", json={"user_id": user_id})

    def call(self, method: str, path: str, **kw):
        while True:
            answer = self.http.request(method, path, **kw)
            if answer.status_code != 429:
                break
            time.sleep(float(answer.headers.get("retry-after", "2")))
        if answer.status_code >= 400:
            raise SystemExit(f"  {method} {path} answered {answer.status_code}: {answer.text[:300]}")
        return answer.json()

    def get(self, path, **kw): return self.call("GET", path, **kw)

    def post(self, path, body=None, **kw): return self.call("POST", path, **({"json": body} if body is not None else {}), **kw)


class Show:
    def __init__(self, api: str, ids: dict) -> None:
        self.ids, self.desks, self.api = ids, {}, api
        self.pages = Path(tempfile.mkdtemp(prefix="ordin-demo-"))

    def __getitem__(self, who: str) -> Desk:
        if who not in self.desks:
            self.desks[who] = Desk(self.api, self.ids[who])
        return self.desks[who]

    def case(self, number: str, **kw) -> str:
        case = self["sho"].post("/cases", {"reference": f"MUM-BDR/2026/{number}", **kw})["case_id"]
        self["sho"].post(f"/cases/{case}/officers", {"user_id": self.ids["io"]})
        self["io"].post(f"/cases/{case}/state", {"state": "under_investigation"})
        return case

    def page(self, number, name, title, language, fields, body) -> Path:
        width = 84 if language == "eng" else 74
        lines = [line for paragraph in body for line in textwrap.wrap(paragraph, width)]
        return _render(Doc(slug=name, title=title, language=language, station="Bandra Police Station",
                           reference=f"MUM-BDR/2026/{number}", body=lines,
                           fields=[Field(k, v) for k, v in fields.items()]), self.pages)

    def file(self, case, number, name, doc_class, title, body, language="eng", who="io", **fields) -> dict:
        path = self.page(number, name, title, language, fields, body)
        return self[who].post(f"/cases/{case}/documents", params={"filename": f"{name}.pdf", "doc_class": doc_class},
                              content=path.read_bytes())

    def read(self, filed: list[dict]) -> None:
        waiting = {f["version_id"] for f in filed}
        for _ in range(240):
            waiting = {v for v in waiting if self["io"].get(f"/versions/{v}/progress")["status"] not in ("done", "failed")}
            if not waiting:
                return
            time.sleep(2)
        raise SystemExit("  the worker did not finish reading the documents: is it running?")

    def confirm(self, filed: dict, most: int = 99) -> None:
        for field in [f for f in self["io"].get(f"/versions/{filed['version_id']}/fields") if f["status"] == "draft"][:most]:
            self["io"].post(f"/fields/{field['id']}/verify")

    def accept(self, filed: dict, decision="accepted", reason=None) -> None:
        desk = self["reviewer"]
        checks = desk.get(f"/reviews/{filed['version_id']}")["checklist"]
        desk.post(f"/reviews/{filed['version_id']}", {
            "decision": decision, "reason": reason,
            "checklist": {(c["key"] if isinstance(c, dict) else c): decision == "accepted" for c in checks}})

    def person(self, case, role, name, **kw): self["io"].post(f"/cases/{case}/people", {"role": role, "display_name": name, **kw})

    def seize(self, case, what, days, seal, quantity="1") -> str:
        return self["io"].post(f"/cases/{case}/custody", {
            "item_id": str(uuid.uuid4()), "description": what, "quantity": quantity, "seal_no": seal,
            "seized_on": (TODAY - timedelta(days=days)).isoformat()})["item_id"]

    def move(self, item, who="malkhana", **kw): self[who].post(f"/custody/{item}/movements", kw)


def phone_theft(s: Show) -> None:
    """Nearly ready: the case to open first."""
    n = "0001"
    case = s.case(n)
    fir = s.file(case, n, "fir-phone-theft", "fir", "First Information Report", [
        f"On the evening of {ago(24)} the complainant was buying vegetables at the Hill Road market when a man "
        "pushed against him and took his mobile phone from his shirt pocket.",
        "The complainant raised an alarm and two shopkeepers ran after the man, who escaped on a black scooter.",
        "The phone is a black Nova X2 worth about eighteen thousand rupees. The complainant still has its box and bill.",
        "An offence under BNS 303 is alleged."],
        date_of_incident=ago(24), date_of_report=ago(24), complainant_name="Ramesh Gawde",
        complainant_address="12 Neem Lane, Bandra", complainant_phone="0900000201", officer_name="Meera Kulkarni")
    shop = s.file(case, n, "statement-shopkeeper", "statement", "Witness Statement", [
        "The witness runs a tea stall at the gate of the Hill Road market.",
        "At about seven in the evening she saw a man in a blue shirt pull a phone from the pocket of Ramesh Gawde.",
        "She ran after him as far as the main road and noted the last four digits of the scooter's number, 4471.",
        "She says she can recognise the man if she sees him again."],
        date_of_incident=ago(24), witness_name="Sushila Tambe", officer_name="Meera Kulkarni")
    hindi = s.file(case, n, "bayan-gawah", "statement", "साक्षी कथन", [
        "साक्षी ने बताया कि वह उस शाम बाजार के गेट पर फल बेच रहा था।",
        "उसने देखा कि नीली कमीज वाला एक व्यक्ति फोन लेकर काले स्कूटर की ओर भागा।",
        "वह आवश्यकता होने पर थाने आने को तैयार है।"], language="hin", date_of_incident=ago(24), witness_name="मोहन तांबे")
    memo = s.file(case, n, "seizure-memo-phone", "other", "Seizure Memo", [
        "One black Nova X2 mobile phone was recovered from a repair shop near the Hill Road market.",
        "The shop owner said a man had left it for unlocking the day before.",
        "The phone was sealed in the presence of Sushila Tambe."], date_of_incident=ago(17), officer_name="Meera Kulkarni")
    s.read([fir, shop, hindi, memo])
    for f in (fir, shop, memo):
        s.confirm(f)
    s.confirm(hindi, 1)
    s.accept(fir)
    s.accept(shop)
    s.accept(memo, "doubtful", "The shop owner's signature cannot be read. Ask for a clearer copy.")
    s.person(case, "complainant", "Ramesh Gawde", aadhaar_last4="4821")
    s.person(case, "witness", "Sushila Tambe")
    s.person(case, "accused", "Vijay Salunkhe", external_reference="Station record 118/2026")
    phone = s.seize(case, "Nova X2 mobile phone, black", 17, "BDR-0101")
    s.move(phone, kind="received", register_no="M-101/2026", seal_intact=True, room="Strong room", rack="R2", shelf="S4")
    s.seize(case, "Blue cotton shirt", 2, "BDR-0102")
    entry = s["io"].post(f"/cases/{case}/diary", {"entry_date": (TODAY - timedelta(days=17)).isoformat(), "body":
        "Visited the repair shop near the Hill Road market. Recovered and sealed the phone. Asked the owner for the CCTV recording."})
    s["io"].post(f"/diary/{entry['version_id']}/submit")


def burglary(s: Show) -> None:
    """Marathi papers, and an object that went to the laboratory and came back with a report."""
    n = "0002"
    case = s.case(n)
    fir = s.file(case, n, "fir-gharphodi", "fir", "तक्रार नोंद", [
        "तक्रारदार दोन दिवस गावी गेले होते. परत आल्यावर घराचे कुलूप तोडलेले दिसले.",
        "कपाटातील सोन्याची साखळी आणि रोख रक्कम चोरीला गेली असे त्यांनी सांगितले.",
        "दाराजवळ एक लोखंडी कटावणी पडलेली आढळली."], language="mar",
        date_of_incident=ago(31), complainant_name="सुनीता भोईर")
    words = s.file(case, n, "statement-neighbour", "statement", "Witness Statement", [
        "The witness lives in the next house.",
        "At about two in the morning he heard metal being struck and saw a torch moving behind the window.",
        "He thought the family had returned and did not call anyone until the next day."],
        date_of_incident=ago(31), witness_name="Dinesh Mhatre", officer_name="Meera Kulkarni")
    s.read([fir, words])
    s.confirm(fir)
    s.accept(fir)
    s.person(case, "complainant", "Sunita Bhoir")
    s.person(case, "witness", "Dinesh Mhatre")
    bar = s.seize(case, "Iron crowbar with paint marks", 30, "BDR-0201")
    s.move(bar, kind="received", register_no="M-102/2026", seal_intact=True, room="Strong room", rack="R1", shelf="S1")
    s.move(bar, kind="sent_out", to_post_id=s.ids["_fsl"], reference="Letter 88/2026")
    s.move(bar, who="fsl", kind="lab_received", seal_intact=True)
    report = s.page(n, "lab-report-crowbar", "Laboratory Report", "eng", {"date_of_report": ago(9)}, [
        "One iron crowbar was received with its seal unbroken.",
        "The paint on the crowbar and the paint from the door were compared under a microscope.",
        "The two samples agree in colour, layers and texture.",
        "No fingerprint fit for comparison was found."])
    s["fsl"].post(f"/custody/{bar}/report", params={"filename": "lab-report-crowbar.pdf"}, content=report.read_bytes())
    s.move(bar, kind="returned", party="Forensic laboratory", seal_intact=True, room="Strong room", rack="R1", shelf="S2")


def online_fraud(s: Show) -> None:
    """An IT Act case: only an Inspector or above may investigate it."""
    n = "0003"
    case = s.case(n, offence_tags=["it_act"])
    fir = s.file(case, n, "fir-online-fraud", "fir", "First Information Report", [
        "The complainant received a call from a man who said he was from her bank and that her card would be blocked.",
        "He sent a link and asked her to enter the code she received on her phone.",
        f"On {ago(12)} three payments totalling forty-two thousand rupees left her account.",
        "An offence under BNS 318 is alleged."],
        date_of_incident=ago(12), date_of_report=ago(11), complainant_name="Fatima Ansari",
        complainant_phone="0900000203", officer_name="Meera Kulkarni")
    calls = s.file(case, n, "call-records", "cdr", "Call Detail Records", [
        f"Number 0900000991 called 0900000203 four times on {ago(12)} between 11:05 and 11:40.",
        "The calls were placed through one tower in Bandra West.",
        "The same number called sixty-one other numbers that morning."], date_of_report=ago(6))
    s.read([fir, calls])
    s.confirm(fir, 3)
    s.person(case, "complainant", "Fatima Ansari")


def assault(s: Show) -> None:
    """The whole journey: chargesheet filed, the prosecutor has it, the court has a bundle."""
    n = "0004"
    case = s.case(n)
    fir = s.file(case, n, "fir-assault", "fir", "First Information Report", [
        "The complainant was closing his shop when two men asked for money and he refused.",
        "One of them struck him on the arm with a wooden stick and threatened to burn the shop.",
        "Offences under BNS 115 and BNS 351 are alleged."],
        date_of_incident=ago(58), date_of_report=ago(58), complainant_name="Prakash Shinde", officer_name="Meera Kulkarni")
    words = s.file(case, n, "statement-customer", "statement", "Witness Statement", [
        "The witness was inside the shop buying medicine.",
        "She saw a tall man strike Prakash Shinde on the arm and heard him say that the shop would be burnt."],
        date_of_incident=ago(58), witness_name="Anita Lokhande", officer_name="Meera Kulkarni")
    doctor = s.file(case, n, "medical-report", "forensic_report", "Medical Examination Record", [
        "The injured person was examined at the municipal hospital with his consent.",
        "There is a bruise on the left forearm, consistent with a blow from a blunt object.",
        "No bone was broken."], date_of_report=ago(57))
    sheet = s.file(case, n, "charge-sheet", "charge_sheet", "Charge Sheet", [
        "Two persons are named as accused on the basis of the statements and the medical record.",
        "The wooden stick was recovered and is kept in the Malkhana.",
        "The list of witnesses and documents is attached."],
        date_of_filing=ago(8), officer_name="Meera Kulkarni")
    s.read([fir, words, doctor, sheet])
    for f in (fir, words, doctor, sheet):
        s.confirm(f)
        s.accept(f)
    s.person(case, "complainant", "Prakash Shinde")
    s.person(case, "witness", "Anita Lokhande")
    s.person(case, "accused", "Kishor Bhosale")
    stick = s.seize(case, "Wooden stick, 60 cm", 57, "BDR-0401")
    s.move(stick, kind="received", register_no="M-103/2026", seal_intact=True, room="Strong room", rack="R3", shelf="S1")
    s["sho"].post(f"/cases/{case}/state", {"state": "filed"})
    s["sho"].post(f"/cases/{case}/bundles", {
        "court_post_id": s.ids["_court"], "version_ids": [f["version_id"] for f in (fir, words, doctor, sheet)],
        "note": "For the first hearing."})


def protected(s: Show) -> None:
    """A protected identity: every page is masked until somebody writes why they need it."""
    n = "0005"
    case = s.case(n, offence_tags=["sexual_offence"])
    # Not waited for: even its own officer is told nothing of it until they give a reason.
    s.file(case, n, "fir-protected", "fir", "First Information Report", [
        "The complainant states that a man has followed her from her office to the railway station for two weeks.",
        "He has sent messages after being told to stop.",
        "An offence under BNS 78 is alleged."],
        date_of_incident=ago(15), complainant_name="Kavita Nair", officer_name="Meera Kulkarni")


def new_case(s: Show) -> None:
    """Just registered: what an almost empty file looks like. Another station is asked to take it."""
    n = "0006"
    case = s.case(n)
    fir = s.file(case, n, "complaint-lost-bag", "other", "Complaint Record", [
        "The complainant left a bag with office papers in an auto-rickshaw near Khar police station.",
        "He remembers that the driver wore a red cap."], who="writer",
        date_of_incident=ago(1), complainant_name="Harish Dalvi")
    s.read([fir]) if fir["readable_by_you"] else None
    s["sho"].post(f"/cases/{case}/transfer", {"to_jurisdiction_id": s.ids["_b"],
                  "reason": "The bag was lost within the area of Khar police station."})


def sealed(s: Show) -> None:
    """Sealed: the investigating officer's clearance does not reach it without a declared exception."""
    n = "0007"
    case = s["sho"].post("/cases", {"reference": f"MUM-BDR/2026/{n}", "sealed": True})["case_id"]
    s["sho"].post(f"/cases/{case}/officers", {"user_id": s.ids["io"]})
    s.file(case, n, "sealed-note", "other", "Information Received", [
        "Information was received in confidence about a planned theft at a warehouse.",
        "The source asked not to be named and is not named here."], who="sho", date_of_report=ago(3))


CASES = {"0001": phone_theft, "0002": burglary, "0003": online_fraud, "0004": assault, "0005": protected,
         "0006": new_case, "0007": sealed}


def main() -> int:
    from api.config import Settings

    settings = Settings()
    if settings.ordin_env != "dev":
        print("  refusing: demonstration accounts are for a development installation only")
        return 1
    api = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
    ids = asyncio.run(people(settings))
    print(f"  {len(PEOPLE)} people, from Bandra and Khar police stations to the court")
    show = Show(api, ids)
    for number, tell in CASES.items():
        reference = f"MUM-BDR/2026/{number}"
        if reference in ids["_held"]:
            print(f"  {reference}  already there")
            continue
        tell(show)
        print(f"  {reference}  {' '.join((tell.__doc__ or '').split())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
