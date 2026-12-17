"use client";

import { useState, type ReactNode } from "react";
import { Banknote, Download, HeartHandshake, Percent, Receipt, Wallet } from "lucide-react";
import { OpsShell } from "@/components/ops-shell";
import { ErrorBox, Loading, SchemaNotice, StatCard } from "@/components/ui";
import { buildSettlements, downloadCsv, PLAN_LABELS, toCsv } from "@/lib/accounting";
import type { Fleet } from "@/lib/fleets";
import { formatCurrency, formatDateTime, taipeiMonthRange, taipeiMonthString } from "@/lib/format";
import { PAYMENT_LABELS } from "@/lib/orders";
import { useFleet } from "@/lib/use-fleet";
import { useLiveOrders } from "@/lib/use-orders";

export function AccountingApp() {
  const { fleet, unknownCode } = useFleet();
  return <AccountingView key={fleet.code} fleet={fleet} unknownCode={unknownCode} />;
}

function AccountingView({ fleet, unknownCode }: { fleet: Fleet; unknownCode: string | null }) {
  const [month, setMonth] = useState(() => taipeiMonthString(new Date()));
  const range = taipeiMonthRange(month);
  const { orders, schema, loading, error } = useLiveOrders(fleet, { ...range, limit: 5000 });
  const [monthlyFee, setMonthlyFee] = useState(fleet.billing.fulltimeMonthlyFee);
  const [commissionPct, setCommissionPct] = useState(Math.round(fleet.billing.parttimeCommissionRate * 100));
  const [subsidyCap, setSubsidyCap] = useState(fleet.billing.seniorCardSubsidyCap);

  const billing = {
    ...fleet.billing,
    fulltimeMonthlyFee: monthlyFee,
    parttimeCommissionRate: commissionPct / 100,
    seniorCardSubsidyCap: subsidyCap,
  };
  const completed = orders.filter((order) => order.status === "completed");
  const { drivers, totals } = buildSettlements(fleet, completed, billing);

  function exportSettlement() {
    const rows: (string | number)[][] = [
      [`${fleet.name} ${month} 司機對帳單`],
      [`專職月費 ${monthlyFee} 元／月`, `兼職抽成 ${commissionPct}%`, `${fleet.billing.seniorCardLabel}每趟補貼上限 ${subsidyCap} 元`],
      [],
      ["司機", "車牌", "計費方式", "趟數", "車資總額", "乘客現付", `${fleet.billing.seniorCardLabel}趟數`, "補貼請款", "車行收入（月費／抽成）", "結算金額", "結算方向"],
      ...drivers.map((row) => [
        row.name,
        row.plate,
        PLAN_LABELS[row.plan],
        row.trips,
        row.grossFare,
        row.cashCollected,
        row.seniorTrips,
        row.subsidy,
        row.fleetFee,
        Math.abs(row.settlement),
        row.settlement >= 0 ? "車行應付司機" : "司機應繳車行",
      ]),
      ["合計", "", "", totals.trips, totals.grossFare, totals.cashCollected, totals.seniorTrips, totals.subsidy, totals.fleetFee, "", ""],
    ];
    downloadCsv(`${fleet.code}-司機對帳單-${month}.csv`, toCsv(rows));
  }

  function exportOrders() {
    const rows: (string | number)[][] = [
      ["完成時間", "訂單編號", "司機", "乘客", "電話", "上車", "下車", "付款方式", "車資", "補貼", "乘客現付", "來源"],
      ...drivers.flatMap((row) =>
        row.orders.map((order) => {
          const fare = order.fare ?? 0;
          const subsidy = order.paymentType === "senior_card" ? Math.min(order.subsidyAmount || subsidyCap, fare) : 0;
          return [
            formatDateTime(order.completedAt ?? order.createdAt),
            String(order.id),
            row.name,
            order.customerName,
            order.phone,
            order.pickup,
            order.dropoff,
            order.paymentType === "senior_card" ? fleet.billing.seniorCardLabel : PAYMENT_LABELS[order.paymentType],
            fare,
            subsidy,
            fare - subsidy,
            order.source,
          ];
        }),
      ),
    ];
    downloadCsv(`${fleet.code}-訂單明細-${month}.csv`, toCsv(rows));
  }

  return (
    <OpsShell
      fleet={fleet}
      unknownCode={unknownCode}
      title="自動對帳與抽成報表"
      actions={
        <input
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          className="h-9 rounded-lg bg-white/10 px-2 text-sm text-white [color-scheme:dark]"
          aria-label="對帳月份"
        />
      }
    >
      <SchemaNotice schema={schema} need={["status", "driver_info", "fare", "payment_type", "subsidy_amount"]} />
      {error ? <ErrorBox message={error} /> : null}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="本月完成趟數" value={totals.trips} hint={`${fleet.billing.seniorCardLabel} ${totals.seniorTrips} 趟`} icon={<Receipt className="size-5" />} />
        <StatCard label="車資總額" value={formatCurrency(totals.grossFare)} hint={`乘客現付 ${formatCurrency(totals.cashCollected)}`} icon={<Banknote className="size-5" />} />
        <StatCard label="補貼請款" value={formatCurrency(totals.subsidy)} hint="由車行向縣府請款後撥給司機" icon={<HeartHandshake className="size-5" />} />
        <StatCard
          label="車行本月收入"
          value={formatCurrency(totals.fleetFee)}
          hint={`月費 ${formatCurrency(totals.monthlyFees)}＋抽成 ${formatCurrency(totals.commissions)}`}
          icon={<Wallet className="size-5" />}
        />
      </section>

      <section className="grid gap-3 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-3">
        <RuleInput label="專職月費制（元／月）" value={monthlyFee} onChange={setMonthlyFee} hint="車資全歸司機，每月固定繳車行" />
        <RuleInput label="兼職單趟抽成（%）" value={commissionPct} onChange={setCommissionPct} hint="每趟依車資比例抽成" icon={<Percent className="size-4" />} />
        <RuleInput
          label={`${fleet.billing.seniorCardLabel}每趟補貼上限（元）`}
          value={subsidyCap}
          onChange={setSubsidyCap}
          hint="乘客只付差額，補貼月結撥付"
        />
      </section>

      <section className="rounded-2xl bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 p-4">
          <div>
            <h2 className="font-semibold">{month} 司機拆帳</h2>
            <p className="text-xs text-zinc-500">結算金額＝補貼請款 − 車行月費或抽成；正數由車行付給司機，負數由司機繳回車行</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={exportSettlement} className="btn bg-zinc-900 text-white">
              <Download className="size-4" /> 匯出對帳單 CSV
            </button>
            <button type="button" onClick={exportOrders} className="btn bg-white text-zinc-700 ring-1 ring-zinc-200">
              <Download className="size-4" /> 訂單明細 CSV
            </button>
          </div>
        </div>

        {loading ? (
          <Loading />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-zinc-50 text-left text-xs text-zinc-500">
                <tr>
                  {["司機", "計費方式", "趟數", "車資總額", "乘客現付", "補貼請款", "車行收入", "結算"].map((h) => (
                    <th key={h} className="px-4 py-2.5 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {drivers.map((row) => (
                  <tr key={row.key} className="border-t border-zinc-100">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <b>{row.name}</b>
                      <span className="block text-xs text-zinc-500">{row.registered ? row.plate : "未登錄於車行名冊"}</span>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{PLAN_LABELS[row.plan]}</td>
                    <td className="px-4 py-3">{row.trips}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatCurrency(row.grossFare)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatCurrency(row.cashCollected)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatCurrency(row.subsidy)}
                      {row.seniorTrips ? <span className="block text-xs text-zinc-500">{row.seniorTrips} 趟</span> : null}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatCurrency(row.fleetFee)}
                      <span className="block text-xs text-zinc-500">
                        {row.plan === "fulltime" ? "月費" : row.plan === "parttime" ? `抽成 ${commissionPct}%` : "不計費"}
                      </span>
                    </td>
                    <td className={`px-4 py-3 font-semibold whitespace-nowrap ${row.settlement >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                      {formatCurrency(Math.abs(row.settlement))}
                      <span className="block text-xs font-normal">{row.settlement >= 0 ? "車行應付司機" : "司機應繳車行"}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </OpsShell>
  );
}

function RuleInput({
  label,
  value,
  onChange,
  hint,
  icon,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  hint: string;
  icon?: ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="flex items-center gap-1 font-medium text-zinc-700">
        {icon}
        {label}
      </span>
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="input mt-1 h-10"
      />
      <span className="mt-1 block text-xs text-zinc-500">{hint}</span>
    </label>
  );
}
