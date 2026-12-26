"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Chat } from "@/components/Chat";
import { Header } from "@/components/Header";
import { Heatmap } from "@/components/Heatmap";
import { LineChart } from "@/components/LineChart";
import { Empty, Panel } from "@/components/Panel";
import { Positions } from "@/components/Positions";
import { TradeBar } from "@/components/TradeBar";
import { FlashPrice, Watchlist } from "@/components/Watchlist";
import { api, errorText, type Portfolio, type Price, type Snapshot } from "@/lib/api";
import { percent, tone } from "@/lib/format";
import { revalue } from "@/lib/portfolio";
import { addPoint, type Point, useMarket } from "@/lib/useMarket";

const STARTING_CASH = 10_000;
const REFRESH_MS = 30_000;

export default function Page() {
  const { prices, history, status } = useMarket();
  const [stored, setStored] = useState<Portfolio | null>(null);
  const [watched, setWatched] = useState<Price[] | null>(null);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [p, w, h] = await Promise.all([api.portfolio(), api.watchlist(), api.history()]);
      setStored(p);
      setWatched(w);
      setSnapshots(h);
      setSelected((s) => s ?? w[0]?.ticker ?? null);
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  // Also reloads after a reconnect, when the server may have restarted.
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh, status]);

  const portfolio = stored && revalue(stored, prices);
  const values = useMemo(
    () =>
      snapshots.reduce<Point[]>(
        (points, s) =>
          addPoint(points, {
            time: Math.floor(Date.parse(s.recorded_at) / 1000), value: s.total_value,
          }),
        [],
      ),
    [snapshots],
  );
  const current = selected ? prices[selected] : undefined;
  const points = (selected && history[selected]) || [];

  return (
    <div className="flex min-h-screen flex-col gap-px bg-line lg:h-screen">
      <Header
        portfolio={portfolio}
        status={status}
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((open) => !open)}
      />
      {error && <p role="alert" className="bg-panel px-3 py-2 text-down">{error}</p>}
      <main className={`workspace min-h-0 flex-1 ${chatOpen ? "with-chat" : ""}`}>
        <Watchlist
          items={watched && watched.map((w) => prices[w.ticker] ?? w)}
          history={history}
          selected={selected}
          onSelect={setSelected}
          onAdd={async (ticker) => {
            setSelected((await api.watch(ticker)).ticker);
            await refresh();
          }}
          onRemove={async (ticker) => {
            await api.unwatch(ticker);
            await refresh();
          }}
        />
        <Panel
          title={selected ?? "Chart"}
          className="[grid-area:chart]"
          aside={
            current && (
              <span className="flex items-center gap-3">
                <FlashPrice price={current} />
                <span className={`num ${tone(current.day_change_percent)}`}>
                  {percent(current.day_change_percent)} today
                </span>
              </span>
            )
          }
        >
          {selected && points.length ? (
            <LineChart points={points} resetKey={selected} label={`${selected} price since page load`} />
          ) : (
            <Empty>{selected ? `Waiting for ${selected} prices.` : "Select a ticker to see its chart."}</Empty>
          )}
        </Panel>
        <TradeBar selected={selected} prices={prices} onTraded={refresh} />
        <Heatmap positions={portfolio?.positions ?? []} onSelect={setSelected} />
        <Panel title="Portfolio value" className="[grid-area:pnl]">
          <LineChart points={values} resetKey="value" baseline={STARTING_CASH} label="Portfolio value over time" />
        </Panel>
        <Positions positions={portfolio?.positions ?? []} onSelect={setSelected} />
        {/* Hidden rather than removed, so a pending reply and the draft survive. */}
        <div className={chatOpen ? "contents" : "hidden"}>
          <Chat onActions={refresh} />
        </div>
      </main>
    </div>
  );
}
