import type { Position } from "@/lib/api";
import { percent } from "@/lib/format";
import { treemap } from "@/lib/portfolio";
import { Empty, Panel } from "./Panel";

/** Stronger colour for a larger gain or loss, full strength at 5%. */
export function heat(pnlPercent: number): string {
  const strength = 0.25 + 0.55 * Math.min(Math.abs(pnlPercent) / 5, 1);
  if (Math.abs(pnlPercent) < 0.005) return "#2a3441";
  return pnlPercent > 0 ? `rgba(30,130,75,${strength})` : `rgba(190,50,65,${strength})`;
}

export function Heatmap({ positions, onSelect }: {
  positions: Position[]; onSelect: (ticker: string) => void;
}) {
  const tiles = treemap(positions, (p) => p.market_value, 200, 100);
  return (
    <Panel title="Portfolio heatmap" className="[grid-area:heat]">
      {tiles.length === 0 ? (
        <Empty>Your positions appear here, sized by value and coloured by profit or loss.</Empty>
      ) : (
        <div className="relative m-1 min-h-0 flex-1">
          {tiles.map(({ item, x, y, w, h }) => (
            <button
              key={item.ticker}
              onClick={() => onSelect(item.ticker)}
              title={`${item.ticker} ${percent(item.unrealized_pnl_percent)}`}
              style={{
                left: `${x / 2}%`, top: `${y}%`, width: `${w / 2}%`, height: `${h}%`,
                background: heat(item.unrealized_pnl_percent),
              }}
              className="absolute flex flex-col items-center justify-center overflow-hidden border-2 border-panel leading-tight"
            >
              <span className="font-semibold">{item.ticker}</span>
              <span className="num text-xs">{percent(item.unrealized_pnl_percent)}</span>
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}
