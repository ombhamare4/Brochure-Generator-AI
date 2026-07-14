"""API routes for brochure generation."""

import asyncio
import json
import logging
import queue
import threading
import time
from collections.abc import Iterator

import requests
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app.config import settings
from app.models import BrochureRequest, BrochureResponse
from app.services.brochure import create_brochure, stream_brochure

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/brochure", tags=["brochure"])

_QUEUE_END = object()


def _friendly_error(exc: Exception) -> str:
    """Map internal exceptions to messages safe to show the user."""
    if isinstance(exc, requests.RequestException):
        return "Could not reach that website. Please check the URL and try again."
    return "Brochure generation failed. Please verify your LLM settings and try again."


@router.post("", response_model=BrochureResponse)
async def generate_brochure(request: BrochureRequest) -> BrochureResponse:
    """Generate the full brochure and return it as a single markdown string."""
    started = time.perf_counter()
    model = request.model or settings.default_model
    try:
        markdown = await asyncio.to_thread(
            create_brochure, request.company_name, request.url, model
        )
    except Exception as exc:
        logger.exception("Brochure generation failed for %s", request.url)
        raise HTTPException(status_code=502, detail=_friendly_error(exc)) from exc

    return BrochureResponse(
        markdown=markdown,
        elapsed_seconds=round(time.perf_counter() - started, 2),
        model=model,
    )


def _stream_events(request: BrochureRequest) -> Iterator[str]:
    """Run the pipeline in a worker thread and yield NDJSON events as they occur.

    Event shapes: {"type": "status"|"chunk"|"done"|"error", "data": str}
    """
    events: queue.Queue = queue.Queue()
    model = request.model or settings.default_model
    started = time.perf_counter()

    def worker() -> None:
        try:
            for chunk in stream_brochure(
                request.company_name,
                request.url,
                model=model,
                on_progress=lambda step: events.put({"type": "status", "data": step}),
            ):
                events.put({"type": "chunk", "data": chunk})
            events.put(
                {
                    "type": "done",
                    "data": f"{time.perf_counter() - started:.1f}",
                }
            )
        except Exception as exc:  # Surface a friendly error to the client.
            logger.exception("Streaming brochure failed for %s", request.url)
            events.put({"type": "error", "data": _friendly_error(exc)})
        finally:
            events.put(_QUEUE_END)

    threading.Thread(target=worker, daemon=True).start()

    while True:
        event = events.get()
        if event is _QUEUE_END:
            break
        yield json.dumps(event) + "\n"


@router.post("/stream")
async def generate_brochure_stream(request: BrochureRequest) -> StreamingResponse:
    """Stream the brochure as newline-delimited JSON events."""
    return StreamingResponse(
        _stream_events(request),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
