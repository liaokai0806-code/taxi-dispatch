"use client";

import { useEffect, useMemo, useState } from "react";
import { buildSettlements, downloadCsv, PLAN_LABELS, toCsv } from "@/lib/accounting";
import { planLabel, type DriverPlan, type DriverProfile, type Fleet } from "@/lib/fleets";
import { formatCurrency, taipeiMonthRange, taipeiMonthString } from "@/lib/format";
import { fetchOrders } from "@/lib/orders";
import { loadSettleStates, saveSettleState, type SettleState } from "@/lib/settlement-status";
import { useSchema } from "@/lib/use-orders";

const PLANS: { id: "all" | DriverPlan; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "project199", label: "199專案" },
  { id: "senior", label: "敬老愛心" },
  { id: "fulltime", label: "全職方案" },
];

export function SettlementPanel({ fleet, drivers }: { fleet: Fleet; drivers: DriverProfile[] }) {
  const { schema } = useSchema();
  const [month, setMonth] = useState(() => taipeiMonthString(new Date()));
  const [plan, setPlan] = useState<"all" | DriverPlan>("all");
  const [orders, setOrders] = useState<Awaited<ReturnType<typeof fetchOrders>>>([]);
  const [states, setStates] = useState<Record<string, SettleState>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!schema) return;
    let active = true;
    const range = taipeiMonthRange(month);
    Promise.all([fetchOrders(fleet, schema, { from: range.from, to: range.to, limit: 1000 }), loadSettleStates(fleet.code, month)])
      .then(([rows, next]) => {
        if (!active) return;
        setOrders(rows.filter((order) => order.status === "completed"));
        setStates(next);
        setError(null);
      })
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [fleet, month, schema]);

  const lookup = useMemo(() => ({ ...fleet, drivers: drivers.length ? drivers : fleet.drivers }), [fleet, drivers]);
  const report = useMemo(() => buildSettlements(lookup, orders, fleet.billing), [lookup, orders, fleet.billing]);
  const rows = report.drivers.filter((row) => plan === "all" || row.plan === plan);
  const totals = rows.reduce(
    (sum, row) => ({
      trips: sum.trips + row.trips,
      gross: sum.gross + row.grossFare,
      cash: sum.cash + row.cashCollected,
      fee: sum.fee + (row.plan === "fulltime" ? row.fleetFee : 0),
      offset: sum.offset + (row.plan === "senior" ? row.subsidy : row.plan === "fulltime" ? 0 : row.fleetFee),
      net: sum.net + row.settlement,
    }),
    { trips: 0, gross: 0, cash: 0, fee: 0, offset: 0, net: 0 },
  );

  const [year, mon] = month.split("-");

  function exportCsv() {
    const body = [
      ["司機姓名", "車牌", "所屬方案", "本月完成趟次", "現金", "總營業額", "方案月租費", "核銷或抽成", "應結算淨額", "對帳狀態"],
      ...rows.map((row) => [
        row.name,
        row.plate,
        PLAN_LABELS[row.plan],
        row.trips,
        row.cashCollected,
        row.grossFare,
        row.plan === "fulltime" ? row.fleetFee : 0,
        row.plan === "senior" ? row.subsidy : row.plan === "fulltime" ? 0 : row.fleetFee,
        row.settlement,
        states[row.name] === "settled" ? "已結帳" : "未結帳",
      ]),
      ["總計", "", "", totals.trips, totals.cash, totals.gross, totals.fee, totals.offset, totals.net, ""],
    ];
    downloadCsv(`${fleet.code}-${month}-月結.csv`, toCsv(body));
  }

  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          年份
          <input className="input mt-1 h-11 w-24" value={year} onChange={(e) => setMonth(`${e.target.value}-${mon}`)} />
        </label>
        <label className="text-sm">
          月份
          <select className="input mt-1 h-11 w-24" value={mon} onChange={(e) => setMonth(`${year}-${e.target.value}`)}>
            {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={exportCsv} className="btn h-11 bg-zinc-900 px-4 text-white">
          匯出 CSV 報表
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {PLANS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPlan(item.id)}
            className={`rounded-full px-3 py-2 text-sm ${plan === item.id ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      <div className="overflow-x-auto">
        <table className="min-w-[860px] w-full text-left text-sm">
          <thead className="text-xs text-zinc-500">
            <tr>
              {["司機姓名", "車牌", "所屬方案", "本月完成趟次", "現金／總營業額", "方案月租費", "核銷／抽成", "應結算淨額", "對帳狀態"].map((label) => (
                <th key={label} className="px-2 py-2 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const settled = states[row.name] === "settled";
              return (
                <tr key={row.key} className="border-t border-zinc-100">
                  <td className="px-2 py-3 font-medium">{row.name}</td>
                  <td className="px-2 py-3">{row.plate}</td>
                  <td className="px-2 py-3">{row.plan === "unassigned" ? PLAN_LABELS.unassigned : planLabel(row.plan)}</td>
                  <td className="px-2 py-3">{row.trips}</td>
                  <td className="px-2 py-3">
                    {formatCurrency(row.cashCollected)}／{formatCurrency(row.grossFare)}
                  </td>
                  <td className="px-2 py-3">{formatCurrency(row.plan === "fulltime" ? row.fleetFee : 0)}</td>
                  <td className="px-2 py-3">{formatCurrency(row.plan === "senior" ? row.subsidy : row.plan === "fulltime" ? 0 : row.fleetFee)}</td>
                  <td className="px-2 py-3 font-semibold">{formatCurrency(row.settlement)}</td>
                  <td className="px-2 py-3">
                    <button
                      type="button"
                      onClick={() =>
                        void saveSettleState(fleet.code, month, row.name, settled ? "unsettled" : "settled")
                          .then(() => setStates((prev) => ({ ...prev, [row.name]: settled ? "unsettled" : "settled" })))
                          .catch((err: Error) => setError(err.message))
                      }
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${settled ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}
                    >
                      {settled ? "已結帳" : "未結帳"}
                    </button>
                  </td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-zinc-200 font-semibold">
              <td className="px-2 py-3">總計</td>
              <td />
              <td />
              <td className="px-2 py-3">{totals.trips}</td>
              <td className="px-2 py-3">
                {formatCurrency(totals.cash)}／{formatCurrency(totals.gross)}
              </td>
              <td className="px-2 py-3">{formatCurrency(totals.fee)}</td>
              <td className="px-2 py-3">{formatCurrency(totals.offset)}</td>
              <td className="px-2 py-3">{formatCurrency(totals.net)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
