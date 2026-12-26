import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Chat } from "@/components/Chat";
import { Heatmap } from "@/components/Heatmap";
import { Positions } from "@/components/Positions";
import { TradeBar } from "@/components/TradeBar";
import { FlashPrice, Watchlist } from "@/components/Watchlist";
import type { Portfolio, Price } from "@/lib/api";
import { revalue, treemap } from "@/lib/portfolio";
import { addPoint } from "@/lib/useMarket";

const price = (ticker: string, value: number, direction: Price["direction"] = "flat"): Price => ({
  ticker, price: value, direction, day_change_percent: 1.5,
});
const portfolio: Portfolio = {
  cash_balance: 9000, total_value: 10000, unrealized_pnl: 0,
  positions: [{
    ticker: "AAPL", quantity: 10, avg_cost: 100, current_price: 100,
    market_value: 1000, unrealized_pnl: 0, unrealized_pnl_percent: 0,
  }],
};

const fetchMock = vi.fn();
const reply = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(cleanup);

test("revalue uses live prices", () => {
  const live = revalue(portfolio, { AAPL: price("AAPL", 120) });
  expect(live.total_value).toBe(10200);
  expect(live.unrealized_pnl).toBe(200);
  expect(live.positions[0].unrealized_pnl_percent).toBeCloseTo(20);
});

test("treemap fills the box in proportion to value", () => {
  const tiles = treemap([1, 5, 2, 8], (n) => n, 200, 100);
  for (const t of tiles) {
    expect(t.w * t.h).toBeCloseTo((t.item / 16) * 20000);
    expect(t.x + t.w).toBeLessThanOrEqual(200.001);
    expect(t.y + t.h).toBeLessThanOrEqual(100.001);
  }
  expect(tiles).toHaveLength(4);
});

test("history keeps one point per second", () => {
  const points = addPoint(addPoint([], { time: 1, value: 5 }), { time: 1, value: 6 });
  expect(addPoint(points, { time: 2, value: 7 })).toEqual([
    { time: 1, value: 6 }, { time: 2, value: 7 },
  ]);
});

test("price flashes again on every change", () => {
  const { rerender } = render(<FlashPrice price={price("A", 1, "up")} />);
  const first = screen.getByText("$1.00");
  expect(first.className).toContain("flash-up");
  rerender(<FlashPrice price={price("A", 0.5, "down")} />);
  const second = screen.getByText("$0.50");
  expect(second.className).toContain("flash-down");
  expect(second).not.toBe(first);
});

test("watchlist adds, selects, removes and shows errors", async () => {
  const onAdd = vi.fn().mockRejectedValueOnce(new Error("Invalid ticker")).mockResolvedValue(undefined);
  const onRemove = vi.fn().mockResolvedValue(undefined);
  const onSelect = vi.fn();
  render(
    <Watchlist items={[price("AAPL", 190)]} history={{}} selected={null}
      onSelect={onSelect} onAdd={onAdd} onRemove={onRemove} />,
  );
  await userEvent.type(screen.getByLabelText("Ticker to add"), "pypl{Enter}");
  expect(onAdd).toHaveBeenCalledWith("PYPL");
  expect((await screen.findByRole("alert")).textContent).toBe("Invalid ticker");
  await userEvent.click(screen.getByText("AAPL"));
  expect(onSelect).toHaveBeenCalledWith("AAPL");
  await userEvent.click(screen.getByLabelText("Remove AAPL"));
  expect(onRemove).toHaveBeenCalledWith("AAPL");
});

test("positions and heatmap show profit", () => {
  const { positions } = revalue(portfolio, { AAPL: price("AAPL", 120) });
  render(<><Positions positions={positions} onSelect={vi.fn()} /><Heatmap positions={positions} onSelect={vi.fn()} /></>);
  expect(screen.getByText("+$200.00").className).toContain("text-up");
  expect(screen.getAllByText("+20.00%")).toHaveLength(2);
});

test("trade bar sends the chosen side and shows rejections", async () => {
  const onTraded = vi.fn();
  render(<TradeBar selected="AAPL" prices={{ AAPL: price("AAPL", 100) }} onTraded={onTraded} />);
  await userEvent.type(screen.getByLabelText("Quantity"), "2");
  expect(screen.getByText("$200.00")).toBeTruthy();
  fetchMock.mockReturnValueOnce(reply({ detail: "Insufficient shares" }, 400));
  await userEvent.click(screen.getByText("Sell"));
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ ticker: "AAPL", side: "sell", quantity: 2 });
  expect((await screen.findByRole("alert")).textContent).toBe("Insufficient shares");
  expect(onTraded).not.toHaveBeenCalled();
  fetchMock.mockReturnValueOnce(reply({ trade: { ticker: "AAPL", quantity: 2, price: 100 } }));
  await userEvent.click(screen.getByText("Buy"));
  expect(await screen.findByText("Bought 2 AAPL at $100.00")).toBeTruthy();
  expect(onTraded).toHaveBeenCalled();
});

test("chat shows loading, action results, and restores a failed message", async () => {
  fetchMock.mockReturnValueOnce(reply({ messages: [] }));
  const onActions = vi.fn();
  render(<Chat onActions={onActions} />);
  let finish!: (r: Response) => void;
  fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (finish = resolve)));
  const input = screen.getByLabelText("Message") as HTMLInputElement;
  await userEvent.type(input, "buy 5 AAPL{Enter}");
  expect(screen.getByText("Thinking…")).toBeTruthy();
  finish(new Response(JSON.stringify({
    message: "Placing order",
    actions: {
      trades: [
        { ticker: "AAPL", side: "buy", quantity: 5, price: 190, status: "executed", error: null },
        { ticker: "TSLA", side: "sell", quantity: 1, price: null, status: "failed", error: "Insufficient shares" },
      ],
      watchlist_changes: [],
    },
  })));
  expect(await screen.findByText("Bought 5 AAPL at $190.00")).toBeTruthy();
  expect(screen.getByText("Sell 1 TSLA failed: Insufficient shares")).toBeTruthy();
  expect(onActions).toHaveBeenCalled();

  fetchMock.mockReturnValueOnce(reply({ detail: "The AI service is unavailable." }, 502));
  await userEvent.type(input, "hello{Enter}");
  expect((await screen.findByRole("alert")).textContent).toContain("unavailable");
  await waitFor(() => expect(input.value).toBe("hello"));
});
