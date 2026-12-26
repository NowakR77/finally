import type { Portfolio, Price } from "./api";

/** Revalue a portfolio at the latest streamed prices. */
export function revalue(portfolio: Portfolio, prices: Record<string, Price>): Portfolio {
  const positions = portfolio.positions.map((p) => {
    const price = prices[p.ticker]?.price ?? p.current_price;
    if (price == null) return p;
    const cost = p.quantity * p.avg_cost;
    const value = p.quantity * price;
    return {
      ...p,
      current_price: price,
      market_value: value,
      unrealized_pnl: value - cost,
      unrealized_pnl_percent: cost ? ((value - cost) / cost) * 100 : 0,
    };
  });
  const sum = (key: "market_value" | "unrealized_pnl") =>
    positions.reduce((total, p) => total + p[key], 0);
  return {
    cash_balance: portfolio.cash_balance,
    total_value: portfolio.cash_balance + sum("market_value"),
    unrealized_pnl: sum("unrealized_pnl"),
    positions,
  };
}

export interface Tile<T> {
  item: T;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Squarified treemap filling a width x height box, area proportional to value. */
export function treemap<T>(
  items: T[], value: (item: T) => number, width: number, height: number,
): Tile<T>[] {
  const sorted = items.filter((i) => value(i) > 0).sort((a, b) => value(b) - value(a));
  const total = sorted.reduce((sum, i) => sum + value(i), 0);
  const area = (i: T) => (value(i) / total) * width * height;
  const tiles: Tile<T>[] = [];
  let [x, y, w, h] = [0, 0, width, height];

  while (sorted.length) {
    const side = Math.min(w, h);
    let row: T[] = [];
    let rowArea = 0;
    let worst = Infinity;
    // Grow the row while its least square tile keeps improving.
    for (const item of sorted) {
      const nextArea = rowArea + area(item);
      const thickness = nextArea / side;
      const ratios = [...row, item].map((i) => {
        const length = area(i) / thickness;
        return Math.max(length / thickness, thickness / length);
      });
      const next = Math.max(...ratios);
      if (next > worst) break;
      row = [...row, item];
      rowArea = nextArea;
      worst = next;
    }
    const thickness = rowArea / side;
    let offset = 0;
    for (const item of row) {
      const length = area(item) / thickness;
      tiles.push(
        w >= h
          ? { item, x, y: y + offset, w: thickness, h: length }
          : { item, x: x + offset, y, w: length, h: thickness },
      );
      offset += length;
    }
    if (w >= h) [x, w] = [x + thickness, w - thickness];
    else [y, h] = [y + thickness, h - thickness];
    sorted.splice(0, row.length);
  }
  return tiles;
}
