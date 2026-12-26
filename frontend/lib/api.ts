export interface Price {
  ticker: string;
  price: number | null;
  direction: "up" | "down" | "flat";
  day_change_percent: number | null;
}

export interface Position {
  ticker: string;
  quantity: number;
  avg_cost: number;
  current_price: number | null;
  market_value: number;
  unrealized_pnl: number;
  unrealized_pnl_percent: number;
}

export interface Portfolio {
  cash_balance: number;
  total_value: number;
  unrealized_pnl: number;
  positions: Position[];
}

export interface Snapshot {
  total_value: number;
  recorded_at: string;
}

interface ActionResult {
  ticker: string;
  status: "executed" | "failed";
  error: string | null;
}

export interface Actions {
  trades: (ActionResult & { side: "buy" | "sell"; quantity: number; price: number | null })[];
  watchlist_changes: (ActionResult & { action: "add" | "remove" })[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  actions: Actions | null;
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Cannot reach the server. Check that it is running.");
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null))?.detail;
    throw new Error(typeof detail === "string" ? detail : "The request was not accepted.");
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export const api = {
  portfolio: () => request<Portfolio>("/portfolio"),
  history: () => request<{ snapshots: Snapshot[] }>("/portfolio/history").then((r) => r.snapshots),
  trade: (ticker: string, side: "buy" | "sell", quantity: number) =>
    request<{ trade: { ticker: string; quantity: number; price: number } }>(
      "/portfolio/trade", "POST", { ticker, side, quantity },
    ).then((r) => r.trade),
  watchlist: () => request<{ watchlist: Price[] }>("/watchlist").then((r) => r.watchlist),
  watch: (ticker: string) => request<Price>("/watchlist", "POST", { ticker }),
  unwatch: (ticker: string) =>
    request<void>(`/watchlist/${encodeURIComponent(ticker)}`, "DELETE"),
  chat: (message: string) =>
    request<{ message: string; actions: Actions }>("/chat", "POST", { message }),
  chatHistory: () => request<{ messages: ChatMessage[] }>("/chat/history").then((r) => r.messages),
};

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
