"""AI chat: builds the prompt, calls the LLM and executes the actions it returns."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from typing import Literal

from pydantic import BaseModel, Field, ValidationError

from .db import USER_ID, new_id, now_iso
from .service import TradingError, TradingService

logger = logging.getLogger(__name__)

MODEL = "openrouter/openai/gpt-oss-120b"
EXTRA_BODY = {"provider": {"order": ["cerebras"]}}
HISTORY_LIMIT = 20
TIMEOUT_SECONDS = 60

SYSTEM_PROMPT = """You are FinAlly, an AI trading assistant in a simulated trading workstation \
that uses virtual money.
- Analyze portfolio composition, risk concentration and P&L. Be concise and data-driven.
- Suggest trades with brief reasoning. Put a trade in `trades` only when the user asks for it or \
agrees to it; trades execute immediately as market orders.
- Use `watchlist_changes` to add or remove tickers. They are applied before trades, so to buy a \
ticker that has no price in the context, also add it to the watchlist.
- Actions run after you reply and can fail, so describe them as orders being placed, not as \
completed. The app shows the user each result. Results of earlier actions are in the history.
- Use only prices given in the context. Reply only with JSON matching the schema."""


class ChatError(Exception):
    def __init__(self, message: str, status: int) -> None:
        super().__init__(message)
        self.status = status


class LLMTrade(BaseModel):
    ticker: str
    side: Literal["buy", "sell"]
    quantity: float


class LLMWatchlistChange(BaseModel):
    ticker: str
    action: Literal["add", "remove"]


class LLMReply(BaseModel):
    message: str
    trades: list[LLMTrade] = Field(default_factory=list)
    watchlist_changes: list[LLMWatchlistChange] = Field(default_factory=list)


def mock_reply(message: str) -> LLMReply:
    """Deterministic replies: understands 'buy 5 AAPL', 'sell 2 TSLA', 'add PYPL', 'remove V'."""
    if m := re.search(r"\b(buy|sell)\s+(\d+(?:\.\d+)?)\s+([a-z.\-]+)", message, re.I):
        side, quantity, ticker = m[1].lower(), float(m[2]), m[3].upper()
        return LLMReply(
            message=f"Mock: placing an order to {side} {quantity:g} {ticker}.",
            trades=[LLMTrade(ticker=ticker, side=side, quantity=quantity)],
        )
    if m := re.search(r"\b(add|remove)\s+([a-z.\-]+)", message, re.I):
        action, ticker = m[1].lower(), m[2].upper()
        return LLMReply(
            message=f"Mock: watchlist change requested: {action} {ticker}.",
            watchlist_changes=[LLMWatchlistChange(ticker=ticker, action=action)],
        )
    return LLMReply(message="Mock: your portfolio looks fine.")


def call_llm(messages: list[dict]) -> LLMReply:
    if not os.environ.get("OPENROUTER_API_KEY", "").strip():
        raise ChatError("AI chat is not configured: set OPENROUTER_API_KEY", 503)
    try:
        # Imported here because litellm is slow to load and only live chat needs it.
        from litellm import completion

        response = completion(
            model=MODEL,
            messages=messages,
            response_format=LLMReply,
            reasoning_effort="low",
            extra_body=EXTRA_BODY,
            timeout=TIMEOUT_SECONDS,
        )
        content = response.choices[0].message.content
    except Exception as e:
        logger.exception("LLM call failed")
        raise ChatError("The AI service is unavailable. Please try again.", 502) from e
    try:
        return LLMReply.model_validate_json(content or "")
    except ValidationError as e:
        logger.warning("Malformed LLM reply: %s", e)
        raise ChatError("The AI returned an invalid reply. Please try again.", 502) from e


def get_messages(service: TradingService, limit: int) -> list[dict]:
    """The latest `limit` chat messages, oldest first."""
    with service.db.transaction() as conn:
        rows = conn.execute(
            "SELECT id, role, content, actions, created_at FROM chat_messages "
            "WHERE user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?",
            (USER_ID, limit),
        ).fetchall()
    return [
        {**dict(r), "actions": json.loads(r["actions"]) if r["actions"] else None}
        for r in reversed(rows)
    ]


def build_messages(service: TradingService, user_message: str) -> list[dict]:
    context = {
        "portfolio": service.get_portfolio(),
        "watchlist": [{"ticker": w["ticker"], "price": w["price"]} for w in service.get_watchlist()],
    }
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    for m in get_messages(service, HISTORY_LIMIT):
        messages.append({"role": m["role"], "content": m["content"]})
        if m["actions"] and any(m["actions"].values()):
            messages.append(
                {"role": "system", "content": f"Results of those actions: {json.dumps(m['actions'])}"}
            )
    messages.append({"role": "system", "content": f"Current state: {json.dumps(context)}"})
    messages.append({"role": "user", "content": user_message})
    return messages


async def _execute(service: TradingService, reply: LLMReply) -> dict:
    """Run every action. One failure does not stop the others."""
    changes, trades = [], []
    for change in reply.watchlist_changes:
        result = {**change.model_dump(), "status": "executed", "error": None}
        try:
            if change.action == "add":
                await service.add_to_watchlist(change.ticker)
            else:
                await service.remove_from_watchlist(change.ticker)
        except TradingError as e:
            result.update(status="failed", error=str(e))
        changes.append(result)
    for trade in reply.trades:
        result = {**trade.model_dump(), "price": None, "status": "executed", "error": None}
        try:
            result.update(await service.execute_trade(trade.ticker, trade.side, trade.quantity))
        except TradingError as e:
            result.update(status="failed", error=str(e))
        trades.append(result)
    return {"trades": trades, "watchlist_changes": changes}


async def handle_chat(service: TradingService, user_message: str) -> dict:
    asked_at = now_iso()
    if os.environ.get("LLM_MOCK", "").strip().lower() == "true":
        reply = mock_reply(user_message)
    else:
        reply = await asyncio.to_thread(call_llm, build_messages(service, user_message))
    actions = await _execute(service, reply)
    # Stored only after a valid reply, so a failed request can simply be sent again.
    with service.db.transaction() as conn:
        conn.executemany(
            "INSERT INTO chat_messages (id, user_id, role, content, actions, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            [
                (new_id(), USER_ID, "user", user_message, None, asked_at),
                (new_id(), USER_ID, "assistant", reply.message, json.dumps(actions), now_iso()),
            ],
        )
    return {"message": reply.message, "actions": actions}
