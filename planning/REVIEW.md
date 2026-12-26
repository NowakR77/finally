# Review of PLAN.md

Reviewed 2026-12-26 against the plan and the existing code, before and during the backend build.

**Verdict:** The plan is sound and ready to build. The architecture suits a single-user demo and the scope is well contained. The gaps are mostly unspecified behaviour. Three needed a decision and all are now agreed; the rest were settled in the backend and are listed below.

## Decisions (all recommendations agreed 2026-12-26)

### 1. Simulated prices reset on restart, but the portfolio does not
The database survives a restart; simulator prices start again from their seeds. Tickers without a seed get a new random price between $50 and $300. In a test, 20 PYPL bought at $116.60 showed a false **+$499.60 (21%)** profit after a restart.

**Done:** save the last price per ticker and start the simulator from it.

### 2. "Daily change %" has no data source (section 10)
The price feed's `change_percent` compares with the previous tick, about 500 ms earlier. Displaying it as the daily change would be wrong.

**Done:** add a `day_open` price to the feed: the previous close for Massive, and the first price of the session for the simulator.

### 3. No login, but a cloud deployment is suggested (section 11)
Anyone who can reach the port can trade and spend your OpenRouter credit through `/api/chat`. The documented `-p 8000:8000` also exposes the app to the local network.

**Done in the README and plan (scripts to follow):** use `-p 127.0.0.1:8000:8000` in the README and scripts, and require a password before any cloud deployment.

## Settled in the backend

| Gap or conflict in the plan | What the backend does |
|---|---|
| Prices follow the watchlist only, so removing a held ticker would leave it without a price | Tracks watched **and** held tickers |
| Trading a ticker that has no price is undefined | Rejected with a clear message; the ticker must be on the watchlist or held |
| Section 9 says the LLM can report failed trades, but it writes its message before they run | Each action returns `executed` or `failed` with a reason; the LLM sees the results on the next turn |
| Order of AI actions is undefined | Watchlist changes first, so "buy PYPL" can work in one message (simulator only; Massive needs a poll first) |
| Chat is stored but no endpoint returns it, so a page refresh would lose it | Added `GET /api/chat/history` |
| Response formats and error codes are not specified | See `backend/CLAUDE.md`; errors are `{"detail": "..."}` |
| Rounding and tiny fractional trades are undefined | Cash to the cent, quantity to 6 decimals, minimum trade $0.01 |
| Snapshots taken before prices load would distort the P&L chart | Skipped until every held ticker has a price |
| `OPENROUTER_API_KEY` is "required" | Only chat needs it; without it chat returns 503 and the rest works |
| Schema in `backend/db/` would fall outside the Python package | Lives in `backend/app/db.py` |
| The plan says `finally.db` is gitignored, but it was not; `lib/` was ignored, which would hide `frontend/lib` | Fixed in `.gitignore` |
| The stream router was shared between app instances, so a second one could serve the first one's prices | Fixed in `app/market/stream.py` |

## Smaller points for later

- **Massive free tier:** check that your plan includes the snapshot endpoint and last-trade data the client uses. A failure is only logged, so the UI would show no prices.
- **Unknown tickers:** the simulator prices any valid-looking symbol, so typos become tradeable.
- **Massive removal race:** a ticker removed during a poll can reappear in the price feed.
- **Snapshot growth:** 30-second snapshots add about 1 million rows a year, and the history endpoint returns at most 5,000 (about 42 hours). Thin out old ones if long-range charts matter.
- **Realized P&L:** the plan only shows unrealized P&L, so profit disappears from view once a position is sold.
- **One worker only:** prices live in memory, so the Docker command must not start several workers.
- **Node 20:** it reached end of life in April 2026; use a supported LTS version in the Dockerfile.
