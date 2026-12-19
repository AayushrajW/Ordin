"""Where the worker is with a version, page by page (E1, ADR 0050).

The stages run in one transaction that commits at the end, so nothing they write can be
seen while they run. Progress is therefore written on its own connection and committed at
once: a browser refresh, or a worker restart, loses nothing. Counts and times only.

It is also the only thing that survives a worker killed mid-document, so it carries how
many times a version was begun and not finished - what stops one hostile file from
restarting the worker for ever.

Recording progress never fails a document: every write here swallows its error.
"""
import logging

import sqlalchemy as sa

log = logging.getLogger("ordin.progress")


class ProgressRecorder:
    def __init__(self, engine) -> None:
        self.engine = engine

    async def _write(self, statement: str, **params):
        try:
            async with self.engine.begin() as conn:
                result = await conn.execute(sa.text(statement), params)
                return result.scalar_one_or_none() if result.returns_rows else None
        except Exception as exc:  # noqa: BLE001 - type only (invariant 12)
            log.warning("progress not recorded", extra={"error_type": type(exc).__name__})
            return None

    async def begin(self, version_id: str) -> int:
        """Start on a version. Returns how many starts, this one included, have not
        reached the end; 0 if that could not be recorded."""
        return await self._write(
            "INSERT INTO version_progress (version_id, stage, starts) VALUES (:v, 'queued', 1) "
            "ON CONFLICT (version_id) DO UPDATE SET stage = 'queued', pages_done = 0, pages_total = NULL, "
            "  starts = version_progress.starts + 1, started_at = clock_timestamp(), "
            "  stage_started_at = clock_timestamp(), updated_at = clock_timestamp() RETURNING starts",
            v=version_id) or 0

    async def stage(self, version_id: str, stage: str) -> None:
        await self._write(
            "UPDATE version_progress SET stage = :s, stage_started_at = clock_timestamp(), "
            "updated_at = clock_timestamp() WHERE version_id = :v", v=version_id, s=stage)

    async def pages(self, version_id: str, done: int, total: int) -> None:
        # The clock for "time per page" starts when the first page does.
        await self._write(
            "UPDATE version_progress SET pages_done = :d, pages_total = :t, updated_at = clock_timestamp(), "
            "  stage_started_at = CASE WHEN :d = 0 THEN clock_timestamp() ELSE stage_started_at END "
            "WHERE version_id = :v", v=version_id, d=done, t=total)

    async def end(self, version_id: str) -> None:
        """Processing came to an end of its own accord, whatever the outcome."""
        await self._write(
            "UPDATE version_progress SET starts = 0, updated_at = clock_timestamp() WHERE version_id = :v",
            v=version_id)
