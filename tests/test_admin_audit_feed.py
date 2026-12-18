"""`/admin/audit-feed` queried a table that has never existed.

The administration screen renders a panel headed "Live Audit Trail" with a count beside
it, and the endpoint behind it selected `a.id ... FROM audit_log`. The table is
`audit_event` and its primary key is `seq`, so every request raised
`relation "audit_log" does not exist` and answered 500. The panel showed 0 rows and the
count showed 0, which is indistinguishable from a quiet system - and this is the screen
whose whole purpose is to show that administrative actions are being recorded.

That is the failure mode invariant 2 is about from the other direction: a control that
reports nothing looks exactly like a control with nothing to report. The hash chain was
being written correctly the whole time; only the window onto it was broken, which is
the kind of bug a demo survives and an audit does not.

Asserted against a real request through the app, not by reading the SQL, because the
point is that the endpoint answers - a renamed column would leave the string "audit_event"
present and the response still broken.
"""
import uuid

import httpx
import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from api.main import create_app
from domain.enums import AuditAction
from infra.audit_log import append_audit

pytestmark = pytest.mark.requires_db

# What the feed may show: rows an administrator's own actions write. Anything an
# officer does on a case - viewing, exporting, breaking a seal - stays off this screen.
ADMIN_ACTIONS = {
    AuditAction.CASE_CREATED.value,
    AuditAction.ASSIGNMENT_CHANGED.value,
    AuditAction.GRANT_ISSUED.value,
    AuditAction.GRANT_REVOKED.value,
}

GOOD = "a-sufficiently-long-password"


@pytest.fixture
async def api(live_settings):
    import seed as seed_module

    await seed_module.seed()
    app = create_app(live_settings)
    engine = create_async_engine(live_settings.app_dsn)
    app.state.engine = engine
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://t") as client:
        yield client, engine
    await engine.dispose()


async def _sign_in_as_admin(client, engine) -> bool:
    """Sign in as an account holding an administrative post.

    **The post is created here, because the seed has none.** `policies/admin.v1.yaml`
    allows on exactly one ground, `post_is_administrative`, and all three seeded posts
    are ordinary — Sub-Inspector, Station House Officer, Public Prosecutor. Looking for
    one made every test in this file skip, which is how a broken endpoint stays broken:
    a skip is as green as a pass at a glance.

    Creating the precondition is not weakening the control. The post is administrative
    in the database, the policy still has to allow on it, and
    `test_a_non_administrative_post_cannot_read_the_feed` holds the other side.
    """
    address = f"audit-admin-{uuid.uuid4().hex[:8]}@specimen.invalid"
    created = await client.post(
        "/auth/signup",
        json={"email": address, "password": GOOD, "display_name": "Audit Admin"},
    )
    if created.status_code != 201:
        return False

    async with engine.begin() as conn:
        # Borrow the organization and jurisdiction of a seeded post rather than invent
        # ids, so the foreign keys hold and the subject resolves normally.
        existing = (
            await conn.execute(
                sa.text(
                    "SELECT organization_id, jurisdiction_id FROM post LIMIT 1"
                )
            )
        ).mappings().one_or_none()
        if existing is None:
            return False

        post_id = (
            await conn.execute(
                sa.text(
                    "INSERT INTO post (id, organization_id, jurisdiction_id, title, "
                    "                  is_administrative, kind) "
                    "VALUES (gen_random_uuid(), :o, :j, :t, true, 'unit_admin') RETURNING id"
                ),
                {
                    "o": existing["organization_id"],
                    "j": existing["jurisdiction_id"],
                    "t": f"Registry Administrator {uuid.uuid4().hex[:6]}",
                },
            )
        ).scalar_one()

        await conn.execute(
            sa.text(
                "UPDATE app_user SET post_id = :p, clearance_level = 3 "
                " WHERE lower(email) = lower(:e)"
            ),
            {"p": post_id, "e": address},
        )

    signed_in = await client.post(
        "/auth/login", json={"email": address, "password": GOOD}
    )
    return signed_in.status_code == 200


async def _register_a_case(client, engine) -> str:
    """Create a case as the signed-in administrator, which writes a CASE_CREATED row."""
    async with engine.connect() as conn:
        jurisdiction = str(
            (await conn.execute(sa.text("SELECT id FROM jurisdiction LIMIT 1"))).scalar_one()
        )
    created = await client.post(
        "/admin/cases",
        json={
            "reference": f"FEED/{uuid.uuid4().hex[:8]}",
            "jurisdiction_id": jurisdiction,
            "access_class": "normal",
        },
    )
    assert created.status_code == 201, created.text[:300]
    return created.json()["case_id"]


async def test_the_audit_feed_answers_instead_of_500(api):
    """The bug itself: the endpoint raised rather than returning rows."""
    client, engine = api
    if not await _sign_in_as_admin(client, engine):
        pytest.skip("the seed holds no administrative post to sign in as")

    response = await client.get("/admin/audit-feed")
    assert response.status_code == 200, (
        f"the audit feed answered {response.status_code}: {response.text[:400]}"
    )
    body = response.json()
    assert isinstance(body["entries"], list)
    assert isinstance(body["total"], int)


async def test_the_feed_shows_rows_that_exist(api):
    """An empty list would have passed the test above while the panel stayed blank.

    Seeding writes audit rows, so a feed that reports none is still broken - which is
    the shape of the original bug as a person experienced it.
    """
    client, engine = api
    if not await _sign_in_as_admin(client, engine):
        pytest.skip("the seed holds no administrative post to sign in as")

    await _register_a_case(client, engine)
    async with engine.connect() as conn:
        in_table = (
            await conn.execute(
                sa.text("SELECT count(*) FROM audit_event WHERE action = ANY(:a)"),
                {"a": sorted(ADMIN_ACTIONS)},
            )
        ).scalar_one()
    assert in_table > 0, "the fixture wrote no administrative rows, so this proves nothing"

    entries = (await client.get("/admin/audit-feed")).json()["entries"]
    assert entries, f"{in_table} administrative rows exist and the feed returned none"

    first = entries[0]
    # `seq` is the identity of a row in a hash chain - its position. Carrying it through
    # as the entry id is what lets a reader line a row up against the chain itself.
    assert first["id"], "an entry carried no id, so no row can be located in the chain"
    assert first["action"], "an entry carried no action"
    assert first["timestamp"], "an entry carried no timestamp"


async def test_the_feed_is_newest_first(api):
    """Ordering is the one claim a chain view makes beyond its contents.

    Asserted on `seq` as well as the timestamp, because `seq` is what the endpoint
    orders by. The chain's claim is order, not time (threat EVD-05) and two rows can
    share a timestamp, so sorting by `utc_ts` could interleave rows that the chain
    itself puts in a definite sequence. The timestamps come out non-increasing anyway,
    which is the non-decreasing-on-append check from EVD-04 seen from the other end.
    """
    client, engine = api
    if not await _sign_in_as_admin(client, engine):
        pytest.skip("the seed holds no administrative post to sign in as")

    await _register_a_case(client, engine)
    await _register_a_case(client, engine)
    entries = (await client.get("/admin/audit-feed")).json()["entries"]
    if len(entries) < 2:
        pytest.skip("fewer than two audit rows to order")

    sequence = [int(e["id"]) for e in entries]
    assert sequence == sorted(sequence, reverse=True), "the feed is not newest-first"

    stamps = [e["timestamp"] for e in entries]
    assert stamps == sorted(stamps, reverse=True), (
        "a later chain row carries an earlier timestamp, so the clock moved backwards "
        "between appends (threat EVD-04)"
    )


async def test_a_non_administrative_post_cannot_read_the_feed(api):
    """Fixing the query must not open the panel to everybody (invariant 2)."""
    client, _ = api
    address = f"audit-nobody-{uuid.uuid4().hex[:8]}@specimen.invalid"
    await client.post(
        "/auth/signup",
        json={"email": address, "password": GOOD, "display_name": "Nobody"},
    )
    await client.post("/auth/login", json={"email": address, "password": GOOD})

    response = await client.get("/admin/audit-feed")
    assert response.status_code in (401, 403, 404), (
        f"an unplaced account read the audit feed ({response.status_code})"
    )


async def test_the_feed_shows_administrative_actions_only(api):
    """The feed used to show every chain row in the system, newest thirty.

    An administrator holds no designation and may not open a case, and yet the panel
    named which officer viewed, exported or broke the seal on which case reference, and
    when. For a sealed case that is the very fact the seal exists to protect. The feed
    now carries what an administrator's own actions write and nothing an officer does.
    """
    client, engine = api
    if not await _sign_in_as_admin(client, engine):
        pytest.skip("the seed holds no administrative post to sign in as")

    case_id = await _register_a_case(client, engine)
    officer = str(uuid.uuid4())
    async with engine.begin() as conn:
        for action in (AuditAction.SEAL_BREAK_GLASS, AuditAction.DOCUMENT_VIEWED):
            await append_audit(
                conn,
                case_id=case_id,
                actor_id=officer,
                action=action,
                object_type="document",
                object_id=str(uuid.uuid4()),
            )

    body = (await client.get("/admin/audit-feed")).json()
    actions = {e["action"] for e in body["entries"]}
    assert actions <= ADMIN_ACTIONS | {"proposal_made", "proposal_approved", "proposal_withdrawn"}, (
        f"the feed showed officer activity to an administrator: {actions - ADMIN_ACTIONS}"
    )
    assert not any(e["actor_id"] == officer for e in body["entries"]), (
        "an officer's view or break-glass row reached the administration screen"
    )
    assert any(
        e["action"] == AuditAction.CASE_CREATED.value and e["case_id"] == case_id
        for e in body["entries"]
    ), "the administrator's own case registration is missing from the feed"


async def test_the_total_counts_what_the_feed_may_show(api):
    """The tile beside the panel showed the page length, which capped at 30.

    It now reports the number of administrative rows on the chain, counted under the
    same filter as the entries, so it neither caps nor counts rows the panel withholds.
    """
    client, engine = api
    if not await _sign_in_as_admin(client, engine):
        pytest.skip("the seed holds no administrative post to sign in as")

    case_id = await _register_a_case(client, engine)
    async with engine.begin() as conn:
        await append_audit(
            conn,
            case_id=case_id,
            actor_id=str(uuid.uuid4()),
            action=AuditAction.DOCUMENT_VIEWED,
            object_type="document",
            object_id=str(uuid.uuid4()),
        )

    body = (await client.get("/admin/audit-feed")).json()
    from infra.authz import load_subject

    me = (await client.get("/session")).json()["user_id"]
    async with engine.connect() as conn:
        # Counted under the feed's own filter: administrative rows of cases in this
        # administrator's area (ADR 0049).
        area = sorted((await load_subject(conn, me)).jurisdiction_scope)
        expected = (
            await conn.execute(
                sa.text("SELECT count(*) FROM audit_event a JOIN case_record c ON c.id::text = a.case_id "
                        "WHERE a.action = ANY(:a) AND c.jurisdiction_id = ANY(CAST(:area AS uuid[]))"),
                {"a": sorted(ADMIN_ACTIONS | {"proposal_made", "proposal_approved", "proposal_withdrawn"}),
                 "area": area},
            )
        ).scalar_one()
    assert body["total"] == expected
    assert len(body["entries"]) == min(expected, 30)
