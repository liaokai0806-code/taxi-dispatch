import type { FareQuote } from "@/src/lib/fare";
import { formatCurrency } from "@/lib/format";

export function MeterFare({
  quote,
  amount,
  note,
  rateLabel,
  tone = "light",
}: {
  quote: FareQuote | null;
  amount: number | null;
  note?: string;
  rateLabel?: string;
  tone?: "light" | "dark";
}) {
  const dark = tone === "dark";
  return (
    <div>
      <p className={`text-sm font-semibold ${dark ? "text-amber-200" : "text-zinc-800"}`}>{quote?.rateLabel ?? rateLabel ?? "跳表費率"}</p>
      <p className={`mt-1 text-lg font-bold ${dark ? "text-amber-300" : "text-zinc-950"}`}>預估跳表車資 {formatCurrency(amount)}</p>
      {quote && quote.lines.length > 0 ? (
        <ul className={`mt-2 space-y-0.5 text-sm ${dark ? "text-zinc-200" : "text-zinc-600"}`}>
          {quote.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {note ? <p className={`mt-2 text-xs leading-5 ${dark ? "text-zinc-400" : "text-zinc-500"}`}>{note}</p> : null}
      <p className={`mt-1 text-xs leading-5 ${dark ? "text-zinc-400" : "text-zinc-500"}`}>預估值僅供參考，實際以跳表金額為準。</p>
    </div>
  );
}
