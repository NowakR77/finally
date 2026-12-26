import { useEffect, useState } from "react";
import type { Price } from "./api";

export type Status = "connected" | "reconnecting" | "disconnected";
export interface Point {
  time: number; // Unix seconds
  value: number;
}
export interface Market {
  prices: Record<string, Price>;
  history: Record<string, Point[]>;
  status: Status;
}

const MAX_POINTS = 1800;

/** Append at most one point per second, keeping the latest value. */
export function addPoint(points: Point[], point: Point): Point[] {
  const kept = points.at(-1)?.time === point.time ? points.slice(0, -1) : points;
  return [...kept, point].slice(-MAX_POINTS);
}

/** Live prices, plus the price history collected since the page was opened. */
export function useMarket(): Market {
  const [market, setMarket] = useState<Market>({
    prices: {}, history: {}, status: "reconnecting",
  });

  useEffect(() => {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout>;
    const setStatus = (status: Status) => setMarket((m) => ({ ...m, status }));

    const connect = () => {
      source = new EventSource("/api/stream/prices");
      source.onopen = () => setStatus("connected");
      source.onmessage = (event) => {
        const prices: Record<string, Price> = JSON.parse(event.data);
        const time = Math.floor(Date.now() / 1000);
        setMarket((m) => {
          const history: Market["history"] = {};
          for (const p of Object.values(prices)) {
            const past = m.history[p.ticker] ?? [];
            history[p.ticker] = p.price == null ? past : addPoint(past, { time, value: p.price });
          }
          return { prices, history, status: "connected" };
        });
      };
      source.onerror = () => {
        // The browser retries dropped connections itself, but gives up on HTTP errors.
        if (source.readyState === EventSource.CLOSED) {
          setStatus("disconnected");
          retry = setTimeout(connect, 3000);
        } else setStatus("reconnecting");
      };
    };
    connect();
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, []);

  return market;
}
