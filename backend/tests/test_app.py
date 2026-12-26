"""Tests of the REST API, trading rules, persistence and chat."""

import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.chat import LLMReply, build_messages
from app.main import create_app


@pytest.fixture
def db_path(tmp_path):
    return tmp_path / "db" / "test.db"


@pytest.fixture
def client(db_path, monkeypatch):
    monkeypatch.delenv("MASSIVE_API_KEY", raising=False)
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.setenv("LLM_MOCK", "true")
    # Freeze the market so tests control every price.
    monkeypatch.setattr("app.market.simulator.GBMSimulator.step", lambda self: {})
    with TestClient(create_app(db_path)) as c:
        yield c


def service(client):
    return client.app.state.service


def set_price(client, ticker, price):
    service(client).cache.update(ticker, price)


def trade(client, side, quantity, ticker="AAPL"):
    return client.post(
        "/api/portfolio/trade", json={"ticker": ticker, "side": side, "quantity": quantity}
    )


def watched(client):
    return [w["ticker"] for w in client.get("/api/watchlist").json()["watchlist"]]


def test_fresh_start(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    p = client.get("/api/portfolio").json()
    assert (p["cash_balance"], p["total_value"], p["positions"]) == (10000, 10000, [])
    items = client.get("/api/watchlist").json()["watchlist"]
    assert len(items) == 10 and items[0]["ticker"] == "AAPL"
    assert all(i["price"] > 0 for i in items)


def test_buy_average_cost_and_pnl(client):
    set_price(client, "AAPL", 100)
    assert trade(client, "buy", 10, "aapl").status_code == 200
    set_price(client, "AAPL", 200)
    p = trade(client, "buy", 10).json()["portfolio"]
    assert p["cash_balance"] == 7000
    assert p["total_value"] == 11000
    pos = p["positions"][0]
    assert (pos["quantity"], pos["avg_cost"], pos["unrealized_pnl"]) == (20, 150, 1000)
    assert pos["unrealized_pnl_percent"] == 33.33


def test_sell_at_loss_keeps_average_cost_then_closes(client):
    set_price(client, "AAPL", 100)
    trade(client, "buy", 10)
    set_price(client, "AAPL", 80)
    p = trade(client, "sell", 4).json()["portfolio"]
    assert p["cash_balance"] == 9320
    assert (p["positions"][0]["quantity"], p["positions"][0]["avg_cost"]) == (6, 100)
    p = trade(client, "sell", 6).json()["portfolio"]
    assert (p["cash_balance"], p["positions"]) == (9800, [])


def test_fractional_shares_close_cleanly(client):
    set_price(client, "AAPL", 100)
    for q in (0.1, 0.2):
        trade(client, "buy", q)
    assert trade(client, "sell", 0.3).json()["portfolio"]["positions"] == []


@pytest.mark.parametrize(
    ("side", "quantity", "ticker", "status", "text"),
    [
        ("buy", 101, "AAPL", 400, "Insufficient cash"),
        ("sell", 1, "AAPL", 400, "Insufficient shares"),
        ("buy", 1, "PYPL", 400, "No price"),
        ("buy", 1, "BAD TICKER", 400, "Invalid ticker"),
        ("buy", 0.000001, "AAPL", 400, "at least"),
        ("buy", 0, "AAPL", 422, ""),
        ("buy", -5, "AAPL", 422, ""),
        ("short", 1, "AAPL", 422, ""),
    ],
)
def test_rejected_trades_change_nothing(client, side, quantity, ticker, status, text):
    set_price(client, "AAPL", 100)
    before = client.get("/api/portfolio").json()
    r = trade(client, side, quantity, ticker)
    assert r.status_code == status
    assert text in str(r.json()["detail"])
    assert client.get("/api/portfolio").json() == before


def test_watchlist_add_and_remove(client):
    for _ in range(2):  # adding twice is harmless
        assert client.post("/api/watchlist", json={"ticker": " pypl "}).json()["ticker"] == "PYPL"
    assert watched(client).count("PYPL") == 1
    assert client.delete("/api/watchlist/PYPL").status_code == 204
    assert "PYPL" not in watched(client)
    assert client.delete("/api/watchlist/PYPL").status_code == 404
    assert service(client).cache.get("PYPL") is None


def test_held_ticker_keeps_price_after_unwatching(client):
    trade(client, "buy", 1)
    client.delete("/api/watchlist/AAPL")
    assert client.get("/api/portfolio").json()["positions"][0]["current_price"] is not None
    assert trade(client, "sell", 1).status_code == 200
    assert "AAPL" not in service(client).source.get_tickers()


def test_history_after_trade_and_limit(client):
    trade(client, "buy", 1)
    trade(client, "sell", 1)
    snaps = client.get("/api/portfolio/history").json()["snapshots"]
    assert len(snaps) >= 3  # startup + two trades
    assert snaps == sorted(snaps, key=lambda s: s["recorded_at"])
    assert client.get("/api/portfolio/history?limit=1").json()["snapshots"] == snaps[-1:]


def test_no_snapshot_while_a_price_is_missing(client):
    trade(client, "buy", 1)
    service(client).cache.remove("AAPL")
    assert service(client).record_snapshot() is False


def test_state_survives_restart(client, db_path):
    trade(client, "buy", 1)
    for t in watched(client):
        client.delete(f"/api/watchlist/{t}")
    with TestClient(create_app(db_path)) as again:
        assert watched(again) == []  # not re-seeded
        position = again.get("/api/portfolio").json()["positions"][0]
        assert position["ticker"] == "AAPL" and position["current_price"] is not None


def test_mock_chat_trades_and_history(client):
    set_price(client, "AAPL", 100)
    r = client.post("/api/chat", json={"message": "please buy 5 aapl"}).json()
    assert r["actions"]["trades"][0]["status"] == "executed"
    assert client.get("/api/portfolio").json()["cash_balance"] == 9500
    r = client.post("/api/chat", json={"message": "sell 50 AAPL"}).json()
    assert r["actions"]["trades"][0]["status"] == "failed"
    messages = client.get("/api/chat/history").json()["messages"]
    assert [m["role"] for m in messages] == ["user", "assistant"] * 2
    assert "Insufficient shares" in messages[-1]["actions"]["trades"][0]["error"]
    # The model sees the failure on the next turn.
    assert "Insufficient shares" in json.dumps(build_messages(service(client), "why?"))


def fake_llm(monkeypatch, content):
    monkeypatch.setenv("LLM_MOCK", "false")
    monkeypatch.setenv("OPENROUTER_API_KEY", "test")
    calls = []

    def completion(**kwargs):
        calls.append(kwargs)
        if isinstance(content, Exception):
            raise content
        return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content))])

    monkeypatch.setattr("litellm.completion", completion)
    return calls


def test_live_chat_applies_watchlist_before_trades(client, monkeypatch):
    calls = fake_llm(
        monkeypatch,
        json.dumps(
            {
                "message": "Buying PYPL",
                "trades": [{"ticker": "PYPL", "side": "buy", "quantity": 1}],
                "watchlist_changes": [{"ticker": "PYPL", "action": "add"}],
            }
        ),
    )
    r = client.post("/api/chat", json={"message": "get me a PYPL"}).json()
    assert r["actions"]["trades"][0]["status"] == "executed"
    assert calls[0]["response_format"] is LLMReply
    assert calls[0]["messages"][-1] == {"role": "user", "content": "get me a PYPL"}


@pytest.mark.parametrize("content", ["not json", '{"trades": []}', None, RuntimeError("secret")])
def test_llm_failures_return_502_and_store_nothing(client, monkeypatch, content):
    fake_llm(monkeypatch, content)
    r = client.post("/api/chat", json={"message": "hi"})
    assert r.status_code == 502 and "secret" not in r.text
    assert client.get("/api/chat/history").json()["messages"] == []


def test_chat_without_key(client, monkeypatch):
    monkeypatch.setenv("LLM_MOCK", "false")
    assert client.post("/api/chat", json={"message": "hi"}).status_code == 503


def test_static_files_do_not_hide_api(tmp_path, db_path):
    (tmp_path / "index.html").write_text("frontend")
    with TestClient(create_app(db_path, static_dir=tmp_path)) as c:
        assert c.get("/").text == "frontend"
        assert c.get("/api/health").json() == {"status": "ok"}


def test_prices_continue_after_restart(client, db_path):
    client.post("/api/watchlist", json={"ticker": "PYPL"})
    set_price(client, "PYPL", 123.45)
    trade(client, "buy", 1, "PYPL")
    with TestClient(create_app(db_path)) as again:
        p = again.get("/api/portfolio").json()
        assert p["positions"][0]["current_price"] == 123.45
        assert p["unrealized_pnl"] == 0


def test_daily_change_uses_session_open(client):
    client.post("/api/watchlist", json={"ticker": "PYPL"})
    start = client.post("/api/watchlist", json={"ticker": "PYPL"}).json()["price"]
    for factor in (1.05, 1.1):
        set_price(client, "PYPL", start * factor)
    entry = client.post("/api/watchlist", json={"ticker": "PYPL"}).json()
    assert entry["day_open"] == start
    assert entry["day_change_percent"] == pytest.approx(10, abs=0.02)
