"""Application entry point: uvicorn app.main:get_app --factory

Run a single worker: prices live in memory, so each worker would have its own market.
"""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .api import router
from .chat import ChatError
from .db import Database
from .market import PriceCache, create_market_data_source, create_stream_router
from .service import TradingError, TradingService

logger = logging.getLogger(__name__)

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BACKEND_DIR.parent
SNAPSHOT_INTERVAL = 30.0


async def _snapshot_loop(service: TradingService) -> None:
    while True:
        try:
            service.save_prices()
            service.record_snapshot()
        except Exception:
            logger.exception("Portfolio snapshot failed")
        await asyncio.sleep(SNAPSHOT_INTERVAL)


def create_app(db_path: Path | str, static_dir: Path | None = None) -> FastAPI:
    cache = PriceCache()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        db = Database(db_path)
        db.initialize()
        source = create_market_data_source(cache, db.load_prices())
        service = TradingService(db, cache, source)
        await source.start(service.tracked_tickers())
        app.state.service = service
        snapshots = asyncio.create_task(_snapshot_loop(service), name="portfolio-snapshots")
        try:
            yield
        finally:
            snapshots.cancel()
            await asyncio.gather(snapshots, return_exceptions=True)
            await source.stop()
            service.save_prices()

    app = FastAPI(title="FinAlly", lifespan=lifespan)

    @app.exception_handler(TradingError)
    @app.exception_handler(ChatError)
    async def handle_known_error(_: Request, exc: TradingError | ChatError) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=exc.status)

    app.include_router(router)
    app.include_router(create_stream_router(cache))
    if static_dir and static_dir.is_dir():
        app.mount("/", StaticFiles(directory=static_dir, html=True), name="static")
    return app


def get_app() -> FastAPI:
    """Build the app from the environment, reading .env from the project root."""
    load_dotenv(PROJECT_ROOT / ".env")
    return create_app(
        db_path=os.environ.get("DB_PATH") or PROJECT_ROOT / "db" / "finally.db",
        static_dir=Path(os.environ.get("STATIC_DIR") or BACKEND_DIR / "static"),
    )
