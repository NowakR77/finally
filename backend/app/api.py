"""REST endpoints. Rule violations are turned into {"detail": ...} responses in main.py.

Handlers are async and database calls are short, so requests run one at a time on the
event loop and price tracking cannot get out of step with the database.
"""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from .chat import get_messages, handle_chat
from .service import TradingService

router = APIRouter(prefix="/api")


def get_service(request: Request) -> TradingService:
    return request.app.state.service


Service = Annotated[TradingService, Depends(get_service)]


class TradeRequest(BaseModel):
    ticker: str
    side: Literal["buy", "sell"]
    quantity: float = Field(gt=0, allow_inf_nan=False)


class WatchlistRequest(BaseModel):
    ticker: str


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)


@router.get("/health")
async def health() -> dict:
    return {"status": "ok"}


@router.get("/portfolio")
async def portfolio(service: Service) -> dict:
    return service.get_portfolio()


@router.post("/portfolio/trade")
async def trade(body: TradeRequest, service: Service) -> dict:
    result = await service.execute_trade(body.ticker, body.side, body.quantity)
    return {"trade": result, "portfolio": service.get_portfolio()}


@router.get("/portfolio/history")
async def history(service: Service, limit: Annotated[int, Query(ge=1, le=5000)] = 1000) -> dict:
    return {"snapshots": service.get_history(limit)}


@router.get("/watchlist")
async def watchlist(service: Service) -> dict:
    return {"watchlist": service.get_watchlist()}


@router.post("/watchlist")
async def add_ticker(body: WatchlistRequest, service: Service) -> dict:
    return await service.add_to_watchlist(body.ticker)


@router.delete("/watchlist/{ticker}", status_code=204)
async def remove_ticker(ticker: str, service: Service) -> None:
    await service.remove_from_watchlist(ticker)


@router.post("/chat")
async def chat(body: ChatRequest, service: Service) -> dict:
    return await handle_chat(service, body.message)


@router.get("/chat/history")
async def chat_history(service: Service, limit: Annotated[int, Query(ge=1, le=200)] = 50) -> dict:
    return {"messages": get_messages(service, limit)}
