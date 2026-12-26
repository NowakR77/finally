import { type FormEvent, useState } from "react";
import { errorText, type Price } from "@/lib/api";
import { money, percent, tone } from "@/lib/format";
import type { Point } from "@/lib/useMarket";
import { Empty, Panel } from "./Panel";

export function Sparkline({ points }: { points: Point[] }) {
  if (points.length < 2) return <svg className="h-5 w-14" aria-hidden />;
  const recent = points.slice(-120);
  const values = recent.map((p) => p.value);
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const path = values
    .map((v, i) => `${(i / (values.length - 1)) * 64},${18 - ((v - min) / range) * 16}`)
    .join(" ");
  const rising = values[values.length - 1] >= values[0];
  return (
    <svg className="h-5 w-14" viewBox="0 0 64 20" aria-hidden>
      <polyline
        points={path}
        fill="none"
        strokeWidth="1.25"
        className={rising ? "stroke-up" : "stroke-down"}
      />
    </svg>
  );
}

/** Remounts on every price change, which restarts the flash animation. */
export function FlashPrice({ price }: { price: Price }) {
  const flash = price.direction === "flat" ? "" : `flash-${price.direction}`;
  return (
    <span key={price.price} className={`num rounded-sm px-1 ${flash}`}>
      {money(price.price)}
    </span>
  );
}

export function Watchlist({ items, history, selected, onSelect, onAdd, onRemove }: {
  items: Price[] | null;
  history: Record<string, Point[]>;
  selected: string | null;
  onSelect: (ticker: string) => void;
  onAdd: (ticker: string) => Promise<void>;
  onRemove: (ticker: string) => Promise<void>;
}) {
  const [ticker, setTicker] = useState("");
  const [error, setError] = useState("");

  const run = async (action: () => Promise<void>) => {
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (ticker.trim()) run(() => onAdd(ticker).then(() => setTicker("")));
  };

  return (
    <Panel title="Watchlist" className="[grid-area:watch]">
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {items?.map((item) => (
          <li
            key={item.ticker}
            className={`group flex h-9 items-center border-b border-line/60 ${
              selected === item.ticker ? "bg-raised" : "hover:bg-raised/60"
            }`}
          >
            <button
              onClick={() => onSelect(item.ticker)}
              aria-pressed={selected === item.ticker}
              className="grid h-full min-w-0 flex-1 grid-cols-[1fr_auto_5rem_3.5rem] items-center gap-1 pl-3 text-left"
            >
              <span className="truncate font-semibold">{item.ticker}</span>
              <Sparkline points={history[item.ticker] ?? []} />
              <span className="text-right"><FlashPrice price={item} /></span>
              <span className={`num text-right text-xs ${tone(item.day_change_percent)}`}>
                {percent(item.day_change_percent)}
              </span>
            </button>
            <button
              onClick={() => run(() => onRemove(item.ticker))}
              aria-label={`Remove ${item.ticker}`}
              className="h-full w-7 shrink-0 text-dim opacity-40 hover:text-down group-hover:opacity-100 focus-visible:opacity-100"
            >
              ×
            </button>
          </li>
        ))}
        {items?.length === 0 && <Empty>No tickers yet. Add one below to follow its price.</Empty>}
      </ul>
      <form onSubmit={add} className="border-t border-line p-2">
        <div className="flex gap-2">
          <input
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
            placeholder="Add ticker"
            aria-label="Ticker to add"
            maxLength={10}
            className="field flex-1"
          />
          <button className="h-8 rounded border border-line px-3 hover:bg-raised">Add</button>
        </div>
        {error && <p role="alert" className="pt-2 text-down">{error}</p>}
      </form>
    </Panel>
  );
}
