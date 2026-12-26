const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const money = (n: number | null | undefined) => (n == null ? "–" : usd.format(n));
export const signedMoney = (n: number) => (n > 0 ? "+" : "") + usd.format(n);
export const percent = (n: number | null | undefined) =>
  n == null ? "–" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
export const tone = (n: number | null | undefined) =>
  !n ? "text-dim" : n > 0 ? "text-up" : "text-down";
