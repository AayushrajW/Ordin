"""The OCR fine-tuning set, from the API's side (ADR 0046).

Three routes, each refused unless the post holds `ocr.training_build`
(policies/capabilities v8, granted to no post by default), each decision logged with its
policy id:

  GET    /ocr-training           counts: samples held, the last requests
  POST   /ocr-training/builds    ask the worker to add newly verified fields to the set
  POST   /ocr-training/purge     ask the worker to delete the set and any model from it

**No route returns a crop, a file name, or a line of text.** The set exists to be read by
Tesseract's training tools on the server, and by nothing else. Building it happens in the
worker, which already reads every original (threat CD-01); the API only queues it.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request

from api.deps import require_capability, require_subject
from domain.subject import Subject
from infra import ocr_training
from infra.authz import capability_policy

router = APIRouter(tags=["ocr-training"])
CAPABILITY = "ocr.training_build"


async def _authorised(conn, subject: Subject) -> None:
    await require_capability(conn, subject, CAPABILITY, resource_type="ocr_training", resource_id="-")


@router.get("/ocr-training")
async def training_summary(request: Request, subject: Subject = Depends(require_subject)) -> dict:
    async with request.app.state.engine.connect() as conn:
        await _authorised(conn, subject)
        out = await ocr_training.summary(conn)
        await conn.commit()
    return {**out, "maturity": ocr_training.maturity, "max_level": ocr_training.MAX_LEVEL_FOR_TRAINING}


async def _queue(request: Request, subject: Subject, kind: str) -> dict:
    now = datetime.now(timezone.utc)
    async with request.app.state.engine.connect() as conn:
        await _authorised(conn, subject)
        build_id = await ocr_training.request(conn, kind=kind, requested_by=subject.user_id,
                                              policy_id=capability_policy().policy_id, at=now)
        await conn.commit()
    return {"id": build_id, "kind": kind, "status": "pending"}


@router.post("/ocr-training/builds", status_code=202)
async def request_build(request: Request, subject: Subject = Depends(require_subject)) -> dict:
    return await _queue(request, subject, "build")


@router.post("/ocr-training/purge", status_code=202)
async def request_purge(request: Request, subject: Subject = Depends(require_subject)) -> dict:
    return await _queue(request, subject, "purge")
