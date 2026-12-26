"""Trading rules, shared by the REST API and the AI chat."""

from __future__ import annotations

import math
import re

from .db import USER_ID, Database, new_id, now_iso
from .market import MarketDataSource, PriceCache

TICKER_RE = re.compile(r"[A-Z][A-Z0-9.\-]{0,9}")
MAX_WATCHLIST = 50
QUANTITY_DECIMALS = 6


class TradingError(Exception):
    """A request that breaks a trading rule. The message is safe to show the user."""

    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


def normalize_ticker(ticker: str) -> str:
    ticker = ticker.strip().upper()
    if not TICKER_RE.fullmatch(ticker):
        raise TradingError(f"Invalid ticker: {ticker[:20]!r}")
    return ticker


class TradingService:
    def __init__(self, db: Database, cache: PriceCache, source: MarketDataSource) -> None:
        self.db = db
        self.cache = cache
        self.source = source

    # --- Price tracking ---

    def tracked_tickers(self) -> list[str]:
        """Watched and held tickers: a held ticker needs prices even when unwatched."""
        with self.db.transaction() as conn:
            rows = conn.execute(
                "SELECT ticker FROM watchlist WHERE user_id = ? "
                "UNION SELECT ticker FROM positions WHERE user_id = ? ORDER BY ticker",
                (USER_ID, USER_ID),
            ).fetchall()
        return [r["ticker"] for r in rows]

    async def _sync_tracking(self, ticker: str) -> None:
        if ticker in self.tracked_tickers():
            # Re-adding a tracked ticker would overwrite its cached price.
            if ticker not in self.source.get_tickers():
                await self.source.add_ticker(ticker)
        else:
            await self.source.remove_ticker(ticker)

    # --- Watchlist ---

    def _watchlist_entry(self, ticker: str) -> dict:
        update = self.cache.get(ticker)
        if update:
            return update.to_dict()
        return {
            "ticker": ticker,
            "price": None,
            "previous_price": None,
            "timestamp": None,
            "change": None,
            "change_percent": None,
            "direction": "flat",
            "day_open": None,
            "day_change_percent": None,
        }

    def get_watchlist(self) -> list[dict]:
        with self.db.transaction() as conn:
            rows = conn.execute(
                "SELECT ticker FROM watchlist WHERE user_id = ? ORDER BY added_at, rowid",
                (USER_ID,),
            ).fetchall()
        return [self._watchlist_entry(r["ticker"]) for r in rows]

    async def add_to_watchlist(self, ticker: str) -> dict:
        """Add a ticker. Adding one that is already there changes nothing."""
        ticker = normalize_ticker(ticker)
        with self.db.transaction() as conn:
            existing = {
                r["ticker"]
                for r in conn.execute("SELECT ticker FROM watchlist WHERE user_id = ?", (USER_ID,))
            }
            if ticker not in existing:
                if len(existing) >= MAX_WATCHLIST:
                    raise TradingError(f"Watchlist is full ({MAX_WATCHLIST} tickers)")
                conn.execute(
                    "INSERT INTO watchlist (id, user_id, ticker, added_at) VALUES (?, ?, ?, ?)",
                    (new_id(), USER_ID, ticker, now_iso()),
                )
        await self._sync_tracking(ticker)
        return self._watchlist_entry(ticker)

    async def remove_from_watchlist(self, ticker: str) -> None:
        ticker = normalize_ticker(ticker)
        with self.db.transaction() as conn:
            deleted = conn.execute(
                "DELETE FROM watchlist WHERE user_id = ? AND ticker = ?", (USER_ID, ticker)
            ).rowcount
        if not deleted:
            raise TradingError(f"{ticker} is not on the watchlist", status=404)
        await self._sync_tracking(ticker)

    # --- Portfolio ---

    def get_portfolio(self) -> dict:
        with self.db.transaction() as conn:
            cash = conn.execute(
                "SELECT cash_balance FROM users_profile WHERE id = ?", (USER_ID,)
            ).fetchone()["cash_balance"]
            rows = conn.execute(
                "SELECT ticker, quantity, avg_cost FROM positions WHERE user_id = ? ORDER BY ticker",
                (USER_ID,),
            ).fetchall()

        positions = []
        for row in rows:
            price = self.cache.get_price(row["ticker"])
            cost = row["quantity"] * row["avg_cost"]
            # Until a first price arrives, value the position at cost.
            value = row["quantity"] * price if price is not None else cost
            positions.append(
                {
                    "ticker": row["ticker"],
                    "quantity": row["quantity"],
                    "avg_cost": round(row["avg_cost"], 4),
                    "current_price": price,
                    "market_value": round(value, 2),
                    "unrealized_pnl": round(value - cost, 2),
                    "unrealized_pnl_percent": round((value - cost) / cost * 100, 2),
                }
            )
        invested = sum(p["market_value"] for p in positions)
        return {
            "cash_balance": round(cash, 2),
            "positions_value": round(invested, 2),
            "total_value": round(cash + invested, 2),
            "unrealized_pnl": round(sum(p["unrealized_pnl"] for p in positions), 2),
            "positions": positions,
        }

    async def execute_trade(self, ticker: str, side: str, quantity: float) -> dict:
        """Fill a market order at the latest cached price, atomically."""
        ticker = normalize_ticker(ticker)
        if side not in ("buy", "sell"):
            raise TradingError("Side must be 'buy' or 'sell'")
        if not math.isfinite(quantity) or round(quantity, QUANTITY_DECIMALS) <= 0:
            raise TradingError("Quantity must be greater than zero")
        quantity = round(quantity, QUANTITY_DECIMALS)

        price = self.cache.get_price(ticker)
        if price is None:
            raise TradingError(
                f"No price available for {ticker}. Add it to the watchlist and wait for a price."
            )
        amount = round(quantity * price, 2)
        if amount < 0.01:
            raise TradingError("Trade value must be at least $0.01")

        with self.db.transaction() as conn:
            cash = conn.execute(
                "SELECT cash_balance FROM users_profile WHERE id = ?", (USER_ID,)
            ).fetchone()["cash_balance"]
            pos = conn.execute(
                "SELECT quantity, avg_cost FROM positions WHERE user_id = ? AND ticker = ?",
                (USER_ID, ticker),
            ).fetchone()
            held, avg_cost = (pos["quantity"], pos["avg_cost"]) if pos else (0.0, 0.0)

            if side == "buy":
                if amount > cash:
                    raise TradingError(
                        f"Insufficient cash: {quantity:g} {ticker} costs ${amount:,.2f}, "
                        f"you have ${cash:,.2f}"
                    )
                cash -= amount
                new_quantity = round(held + quantity, QUANTITY_DECIMALS)
                avg_cost = (held * avg_cost + quantity * price) / (held + quantity)
            else:
                if quantity > held:
                    raise TradingError(
                        f"Insufficient shares: you hold {held:g} {ticker}, tried to sell {quantity:g}"
                    )
                cash += amount
                new_quantity = round(held - quantity, QUANTITY_DECIMALS)

            now = now_iso()
            conn.execute(
                "UPDATE users_profile SET cash_balance = ? WHERE id = ?", (round(cash, 2), USER_ID)
            )
            if new_quantity <= 0:
                conn.execute(
                    "DELETE FROM positions WHERE user_id = ? AND ticker = ?", (USER_ID, ticker)
                )
            else:
                conn.execute(
                    "INSERT INTO positions (id, user_id, ticker, quantity, avg_cost, updated_at) "
                    "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, ticker) DO UPDATE SET "
                    "quantity = excluded.quantity, avg_cost = excluded.avg_cost, "
                    "updated_at = excluded.updated_at",
                    (new_id(), USER_ID, ticker, new_quantity, avg_cost, now),
                )
            trade = {
                "id": new_id(),
                "ticker": ticker,
                "side": side,
                "quantity": quantity,
                "price": price,
                "executed_at": now,
            }
            conn.execute(
                "INSERT INTO trades (id, user_id, ticker, side, quantity, price, executed_at) "
                "VALUES (:id, :user_id, :ticker, :side, :quantity, :price, :executed_at)",
                {**trade, "user_id": USER_ID},
            )
        await self._sync_tracking(ticker)
        self.save_prices()
        self.record_snapshot()
        return trade

    def save_prices(self) -> None:
        self.db.save_prices({t: u.price for t, u in self.cache.get_all().items()})

    def record_snapshot(self) -> bool:
        """Store the total value. Skipped while a held ticker has no price yet,
        which would otherwise draw a false step in the P&L chart."""
        portfolio = self.get_portfolio()
        if any(p["current_price"] is None for p in portfolio["positions"]):
            return False
        with self.db.transaction() as conn:
            conn.execute(
                "INSERT INTO portfolio_snapshots (id, user_id, total_value, recorded_at) "
                "VALUES (?, ?, ?, ?)",
                (new_id(), USER_ID, portfolio["total_value"], now_iso()),
            )
        return True

    def get_history(self, limit: int) -> list[dict]:
        """The latest `limit` snapshots, oldest first."""
        with self.db.transaction() as conn:
            rows = conn.execute(
                "SELECT total_value, recorded_at FROM portfolio_snapshots WHERE user_id = ? "
                "ORDER BY recorded_at DESC LIMIT ?",
                (USER_ID, limit),
            ).fetchall()
        return [dict(r) for r in reversed(rows)]
