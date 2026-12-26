# Backend — Developer Guide

## Project Setup

```bash
cd backend
uv sync --extra dev   # Install all dependencies including test/lint tools
```

## Application

Run from `backend/` (single worker only, prices live in memory):

```bash
uv run uvicorn app.main:get_app --factory --port 8000 --timeout-graceful-shutdown 2
```

Keep the shutdown timeout: an open price stream otherwise blocks shutdown until the browser closes.
To serve the built frontend, run `npm run build` in `frontend/` and set `STATIC_DIR=../frontend/out`.

| File | Purpose |
|---|---|
| `app/main.py` | App factory, startup/shutdown, 30s snapshots, static files |
| `app/api.py` | REST endpoints |
| `app/service.py` | Trading rules, shared by REST and chat |
| `app/chat.py` | Prompt, LLM call, mock mode, action execution |
| `app/db.py` | SQLite schema, seeding, transactions |

Optional variables: `DB_PATH` (default `<root>/db/finally.db`), `STATIC_DIR` (default `backend/static`).

### API

Errors are `{"detail": "..."}`: 400 broken trading rule, 404 not on watchlist, 422 invalid input
(`detail` is a list), 502 AI failure, 503 no AI key.

| Endpoint | Response |
|---|---|
| `GET /api/health` | `{status}` |
| `GET /api/portfolio` | `{cash_balance, positions_value, total_value, unrealized_pnl, positions: [{ticker, quantity, avg_cost, current_price, market_value, unrealized_pnl, unrealized_pnl_percent}]}` |
| `POST /api/portfolio/trade` `{ticker, side, quantity}` | `{trade: {id, ticker, side, quantity, price, executed_at}, portfolio}` |
| `GET /api/portfolio/history?limit=1000` | `{snapshots: [{total_value, recorded_at}]}`, oldest first |
| `GET /api/watchlist` | `{watchlist: [PriceUpdate]}`; price fields are null until the first price |
| `POST /api/watchlist` `{ticker}` | `PriceUpdate`; adding twice is harmless |
| `DELETE /api/watchlist/{ticker}` | 204 |
| `POST /api/chat` `{message}` | `{message, actions: {trades, watchlist_changes}}`; each action has `status` (`executed`/`failed`) and `error` |
| `GET /api/chat/history?limit=50` | `{messages: [{id, role, content, actions, created_at}]}`, oldest first |
| `GET /api/stream/prices` | SSE; each event maps every tracked ticker to its `PriceUpdate` |

`change_percent` is the change since the previous tick. For the daily change use
`day_change_percent`, measured from `day_open`: the previous close with Massive, the first price
of the session with the simulator. Last prices are saved, so the simulator continues after a restart.

## Market Data API

The market data subsystem lives in `app/market/`. Use these imports:

```python
from app.market import PriceCache, PriceUpdate, MarketDataSource, create_market_data_source
```

### Core Types

- **`PriceUpdate`** — Immutable dataclass: `ticker`, `price`, `previous_price`, `timestamp`, plus properties `change`, `change_percent`, `direction` ("up"/"down"/"flat"), and `to_dict()` for JSON serialization.

- **`PriceCache`** — Thread-safe in-memory store. Key methods:
  - `update(ticker, price, timestamp=None) -> PriceUpdate`
  - `get(ticker) -> PriceUpdate | None`
  - `get_price(ticker) -> float | None`
  - `get_all() -> dict[str, PriceUpdate]`
  - `remove(ticker)`
  - `version` property — monotonic counter, increments on every update (for SSE change detection)

- **`MarketDataSource`** — Abstract interface implemented by `SimulatorDataSource` and `MassiveDataSource`. Lifecycle: `start(tickers)` -> `add_ticker()` / `remove_ticker()` -> `stop()`.

- **`create_market_data_source(cache)`** — Factory. Returns `MassiveDataSource` if `MASSIVE_API_KEY` is set, otherwise `SimulatorDataSource`.

### SSE Streaming

```python
from app.market import create_stream_router

router = create_stream_router(price_cache)  # Returns FastAPI APIRouter
# Endpoint: GET /api/stream/prices (text/event-stream)
```

### Seed Data

Default tickers: AAPL, GOOGL, MSFT, AMZN, TSLA, NVDA, META, JPM, V, NFLX. Seed prices and per-ticker volatility/drift params are in `app/market/seed_prices.py`.

## Running Tests

```bash
uv run --extra dev pytest -v              # All tests
uv run --extra dev pytest --cov=app       # With coverage
uv run --extra dev ruff check app/ tests/ # Lint
```

## Demo

```bash
uv run market_data_demo.py   # Live terminal dashboard with simulated prices
```
