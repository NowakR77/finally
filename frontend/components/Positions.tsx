import type { Position } from "@/lib/api";
import { money, percent, signedMoney, tone } from "@/lib/format";
import { Empty, Panel } from "./Panel";

const COLUMNS = ["Ticker", "Quantity", "Avg cost", "Price", "Value", "P&L", "Change"];

export function Positions({ positions, onSelect }: {
  positions: Position[]; onSelect: (ticker: string) => void;
}) {
  return (
    <Panel title="Positions" className="[grid-area:pos]">
      {positions.length === 0 ? (
        <Empty>No positions yet. Pick a ticker, enter a quantity and press Buy.</Empty>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full text-right whitespace-nowrap">
            <thead className="sticky top-0 bg-panel text-dim">
              <tr>
                {COLUMNS.map((c) => (
                  <th key={c} scope="col" className="px-3 py-1.5 font-normal first:text-left">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="num">
              {positions.map((p) => (
                <tr key={p.ticker} className="border-t border-line/60 hover:bg-raised/60 [&>td]:px-3 [&>td]:py-1.5">
                  <td className="text-left font-sans font-semibold">
                    <button onClick={() => onSelect(p.ticker)}>{p.ticker}</button>
                  </td>
                  <td>{p.quantity}</td>
                  <td>{money(p.avg_cost)}</td>
                  <td>{money(p.current_price)}</td>
                  <td>{money(p.market_value)}</td>
                  <td className={tone(p.unrealized_pnl)}>{signedMoney(p.unrealized_pnl)}</td>
                  <td className={tone(p.unrealized_pnl_percent)}>{percent(p.unrealized_pnl_percent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
