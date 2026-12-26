import { type FormEvent, useEffect, useRef, useState } from "react";
import { type Actions, api, type ChatMessage, errorText } from "@/lib/api";
import { money } from "@/lib/format";
import { Panel } from "./Panel";

function ActionList({ actions }: { actions: Actions }) {
  const lines = [
    ...actions.watchlist_changes.map((c) => ({
      ...c,
      done: c.action === "add" ? `Added ${c.ticker} to watchlist` : `Removed ${c.ticker} from watchlist`,
      tried: `${c.action === "add" ? "Add" : "Remove"} ${c.ticker}`,
    })),
    ...actions.trades.map((t) => ({
      ...t,
      done: `${t.side === "buy" ? "Bought" : "Sold"} ${t.quantity} ${t.ticker} at ${money(t.price)}`,
      tried: `${t.side === "buy" ? "Buy" : "Sell"} ${t.quantity} ${t.ticker}`,
    })),
  ];
  if (!lines.length) return null;
  return (
    <ul className="mt-2 space-y-1">
      {lines.map((l, i) => (
        <li key={i} className={`rounded bg-bg px-2 py-1 ${l.status === "executed" ? "text-up" : "text-down"}`}>
          {l.status === "executed" ? l.done : `${l.tried} failed: ${l.error}`}
        </li>
      ))}
    </ul>
  );
}

export function Chat({ onActions }: { onActions: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.chatHistory()
      .then((past) => setMessages((current) => [...past, ...current]))
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [messages, busy, error]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || busy) return;
    const question: ChatMessage = { id: crypto.randomUUID(), role: "user", content, actions: null };
    setMessages((m) => [...m, question]);
    setDraft("");
    setError("");
    setBusy(true);
    try {
      const reply = await api.chat(content);
      setMessages((m) => [
        ...m,
        { id: crypto.randomUUID(), role: "assistant", content: reply.message, actions: reply.actions },
      ]);
      onActions();
    } catch (e) {
      // Nothing was stored, so give the text back for another try.
      setMessages((m) => m.filter((x) => x.id !== question.id));
      setDraft(content);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="AI assistant" className="h-[28rem] [grid-area:chat] lg:h-auto">
      <div role="log" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-sm">
        {messages.length === 0 && !busy && (
          <p className="text-dim">
            Ask about your portfolio, or tell me what to do: “buy 5 AAPL”, “add PYPL to my watchlist”.
            Trades run immediately, with virtual money.
          </p>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={
              m.role === "user"
                ? "ml-8 self-end rounded-lg bg-blue/20 px-3 py-2"
                : "mr-4 self-start rounded-lg bg-raised px-3 py-2"
            }
          >
            <p className="break-words whitespace-pre-wrap">{m.content}</p>
            {m.actions && <ActionList actions={m.actions} />}
          </div>
        ))}
        {busy && <p role="status" className="animate-pulse text-dim">Thinking…</p>}
        {error && <p role="alert" className="text-down">{error}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="flex gap-2 border-t border-line p-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Message"
          placeholder="Ask or give an order"
          maxLength={4000}
          className="field flex-1"
        />
        <button
          disabled={busy || !draft.trim()}
          className="h-8 rounded bg-purple px-4 font-semibold text-white hover:brightness-125 disabled:opacity-50"
        >
          Send
        </button>
      </form>
    </Panel>
  );
}
