import { type FormEvent, useEffect, useState } from "react";
import { api, errorText, type Price } from "@/lib/api";
import { money } from "@/lib/format";

export function TradeBar({ selected, prices, onTraded }: {
  selected: string | null; prices: Record<string, Price>; onTraded: () => void;
}) {
  const [ticker, setTicker] = useState("");
  const [quantity, setQuantity] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (selected) setTicker(selected);
    setResult(null);
  }, [selected]);

  const amount = Number(quantity);
  const price = prices[ticker.trim()]?.price;
  const ready = ticker.trim() !== "" && amount > 0 && !busy;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const side = button?.value === "sell" ? "sell" : "buy";
    if (!ready) return;
    setBusy(true);
    setResult(null);
    try {
      const t = await api.trade(ticker, side, amount);
      setResult({
        ok: true,
        text: `${side === "buy" ? "Bought" : "Sold"} ${t.quantity} ${t.ticker} at ${money(t.price)}`,
      });
      setQuantity("");
      onTraded();
    } catch (e) {
      setResult({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={submit}
      aria-label="Trade"
      className="flex min-h-12 flex-wrap items-center gap-2 bg-panel px-3 py-2 [grid-area:trade]"
    >
      <input
        value={ticker}
        onChange={(e) => setTicker(e.target.value.toUpperCase())}
        aria-label="Ticker"
        placeholder="Ticker"
        maxLength={10}
        className="field w-24 font-semibold"
      />
      <input
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
        type="number"
        min="0"
        step="any"
        aria-label="Quantity"
        placeholder="Quantity"
        className="field num w-28"
      />
      <button
        value="buy"
        disabled={!ready}
        className="h-8 rounded bg-purple px-5 font-semibold text-white hover:brightness-125 disabled:opacity-50"
      >
        Buy
      </button>
      <button
        value="sell"
        disabled={!ready}
        className="h-8 rounded border border-purple px-5 font-semibold hover:bg-purple/40 disabled:opacity-50"
      >
        Sell
      </button>
      {amount > 0 && price != null && (
        <span className="text-dim">
          About <span className="num text-ink">{money(amount * price)}</span>
        </span>
      )}
      {result && (
        <span role={result.ok ? "status" : "alert"} className={result.ok ? "text-up" : "text-down"}>
          {result.text}
        </span>
      )}
    </form>
  );
}
