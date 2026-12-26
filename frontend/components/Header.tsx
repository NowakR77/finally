import type { Portfolio } from "@/lib/api";
import { money, signedMoney, tone } from "@/lib/format";
import type { Status } from "@/lib/useMarket";

const STATUS: Record<Status, [string, string]> = {
  connected: ["bg-up", "Connected"],
  reconnecting: ["bg-accent", "Reconnecting"],
  disconnected: ["bg-down", "Disconnected"],
};

export function Header({ portfolio, status, chatOpen, onToggleChat }: {
  portfolio: Portfolio | null; status: Status; chatOpen: boolean; onToggleChat: () => void;
}) {
  const [color, label] = STATUS[status];
  const stats: [string, string, string][] = portfolio
    ? [
        ["Total value", money(portfolio.total_value), "text-accent text-base"],
        ["Cash", money(portfolio.cash_balance), ""],
        ["Open P&L", signedMoney(portfolio.unrealized_pnl), tone(portfolio.unrealized_pnl)],
      ]
    : [];
  return (
    <header className="flex min-h-12 flex-wrap items-center gap-x-6 gap-y-1 bg-panel px-3 py-1.5">
      <h1 className="text-lg font-semibold">
        Fin<span className="text-accent">Ally</span>
      </h1>
      <dl className="flex flex-wrap items-baseline gap-x-6">
        {stats.map(([name, value, style]) => (
          <div key={name} className="flex items-baseline gap-2">
            <dt className="text-dim">{name}</dt>
            <dd className={`num font-semibold ${style}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <div role="status" className="ml-auto flex items-center gap-2 text-dim">
        <span className={`size-2 rounded-full ${color}`} />
        {label}
      </div>
      <button
        onClick={onToggleChat}
        aria-expanded={chatOpen}
        className="h-7 rounded border border-line px-3 hover:bg-raised"
      >
        {chatOpen ? "Hide chat" : "Show chat"}
      </button>
    </header>
  );
}
