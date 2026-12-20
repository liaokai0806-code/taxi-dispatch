"use client";

import { useState } from "react";
import { Car, CircleCheck, CircleDollarSign, ClipboardList, Clock, LoaderCircle, Send, X } from "lucide-react";
import { DriverManager } from "@/components/driver-manager";
import { SettlementPanel } from "@/components/settlement-panel";
import { RoleHeader } from "@/components/role-header";
import { ErrorBox, Loading, RealtimeIndicator, SchemaNotice, StatCard, StatusBadge } from "@/components/ui";
import { driverSummary, isActiveDriver, matchDriver, packDriver, planLabel, type DriverProfile, type Fleet } from "@/lib/fleets";
import { MeterFare } from "@/components/meter-fare";
import { formatCurrency, formatTime, minutesSince, taipeiDayRange } from "@/lib/format";
import { describeFareRule, fareRate, quoteTrip } from "@/src/lib/fare";
import { STATUS_LABELS, updateOrder, type Order, type OrderPatch, type OrderStatus } from "@/lib/orders";
import { useDrivers } from "@/lib/use-drivers";
import { useFleet } from "@/lib/use-fleet";
import { useLiveOrders, useNow } from "@/lib/use-orders";

type Filter = "all" | OrderStatus;

export function AdminApp() {
  const { fleet, unknownCode } = useFleet();
  const [range] = useState(() => taipeiDayRange(new Date()));
  const { orders, setOrders, schema, loading, error, realtime, freshIds, reload } = useLiveOrders(fleet, range);
  const roster = useDrivers(fleet);
  const now = useNow();
  const [page, setPage] = useState<"orders" | "drivers" | "settlement">("orders");
  const [filter, setFilter] = useState<Filter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const count = (status: OrderStatus) => orders.filter((order) => order.status === status).length;
  const active = orders.filter((order) => order.status === "accepted" || order.status === "picked_up");
  const completed = orders.filter((order) => order.status === "completed");
  const revenue = completed.reduce((sum, order) => sum + (order.fare ?? 0), 0);
  const visible = filter === "all" ? orders : orders.filter((order) => order.status === filter);

  async function patch(order: Order, change: OrderPatch) {
    if (!schema) return;
    setBusyId(String(order.id));
    setActionError(null);
    try {
      const updated = await updateOrder(order, schema, change);
      setOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      void reload();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f1ea] pb-10">
      <RoleHeader fleet={fleet} title="中控台" actions={<RealtimeIndicator state={realtime} />} />
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-5">
      {unknownCode ? <ErrorBox message={`找不到車行代碼「${unknownCode}」，已改為 ${fleet.name}。`} /> : null}
      <SchemaNotice schema={schema} need={["status", "driver_info", "passenger_phone"]} />
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white p-1 shadow-sm">
        {(
          [
            ["orders", "訂單"],
            ["drivers", "司機管理"],
            ["settlement", "方案月結帳表"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setPage(key)}
            className={`rounded-xl py-3 text-sm font-semibold ${page === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {page === "drivers" ? (
        <DriverManager fleet={fleet} drivers={roster.drivers} storage={roster.storage} onSave={roster.upsert} />
      ) : null}
      {page === "settlement" ? <SettlementPanel fleet={fleet} drivers={roster.drivers} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {actionError ? <ErrorBox message={actionError} /> : null}

      {page === "orders" ? <>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="今日總單量" value={orders.length} hint={`待派車 ${count("pending")} 筆`} icon={<ClipboardList className="size-5" />} />
        <StatCard label="進行中訂單" value={active.length} hint={`載客中 ${count("picked_up")} 筆`} icon={<Car className="size-5" />} />
        <StatCard label="已完成" value={completed.length} hint={`取消 ${count("cancelled")} 筆`} icon={<CircleCheck className="size-5" />} />
        <StatCard
          label="今日完成營收"
          value={formatCurrency(revenue)}
          hint={completed.length ? `平均每趟 ${formatCurrency(revenue / completed.length)}` : "尚無完成行程"}
          icon={<CircleDollarSign className="size-5" />}
        />
      </section>

      <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
        <section className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(["all", "pending", "accepted", "picked_up", "completed", "cancelled"] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-full px-3 py-1.5 text-sm ring-1 ${
                  filter === key ? "bg-zinc-900 text-white ring-zinc-900" : "bg-white text-zinc-600 ring-zinc-200"
                }`}
              >
                {key === "all" ? `全部 ${orders.length}` : `${STATUS_LABELS[key]} ${count(key)}`}
              </button>
            ))}
          </div>

          {loading ? (
            <Loading />
          ) : visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center text-sm text-zinc-500">
              今天還沒有符合條件的訂單
            </div>
          ) : (
            <ul className="space-y-2">
              {visible.map((order) => (
                <AdminOrderRow
                  key={String(order.id)}
                  order={order}
                  fleet={fleet}
                  drivers={roster.drivers}
                  fresh={freshIds.has(String(order.id))}
                  waitedMin={minutesSince(order.createdAt, now)}
                  busy={busyId === String(order.id)}
                  canWrite={Boolean(schema?.has.status)}
                  onAssign={(name) => {
                    const driver = roster.drivers.find((item) => item.name === name);
                    void patch(order, { status: "accepted", driverName: driver ? packDriver(driver) : name });
                  }}
                  onCancel={() => patch(order, { status: "cancelled" })}
                />
              ))}
            </ul>
          )}
        </section>

        <DriverBoard fleet={fleet} drivers={roster.drivers} active={active} completed={completed} />
      </div>
      </> : null}
      </div>
    </div>
  );
}

function AdminOrderRow({
  order,
  fleet,
  drivers,
  fresh,
  waitedMin,
  busy,
  canWrite,
  onAssign,
  onCancel,
}: {
  order: Order;
  fleet: Fleet;
  drivers: DriverProfile[];
  fresh: boolean;
  waitedMin: number;
  busy: boolean;
  canWrite: boolean;
  onAssign: (driver: string) => void;
  onCancel: () => void;
}) {
  const [driver, setDriver] = useState("");
  const late = order.status === "pending" && waitedMin >= 5;
  const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;
  const shownFare = order.status === "completed" && order.fare != null ? order.fare : (quote?.fare ?? order.estimatedFare);

  return (
    <li className={`rounded-2xl bg-white p-4 shadow-sm ring-2 ${fresh ? "ring-amber-400" : late ? "ring-rose-200" : "ring-transparent"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-zinc-500">
            {formatTime(order.createdAt)} · #{String(order.id).slice(0, 8)} · {order.source}
            {order.lineDisplayName ? ` · ${order.lineDisplayName}` : ""}
            {order.status === "pending" ? (
              <span className={`ml-2 inline-flex items-center gap-1 ${late ? "font-semibold text-rose-600" : ""}`}>
                <Clock className="size-3.5" /> 等待 {waitedMin} 分鐘
              </span>
            ) : null}
          </p>
          <p className="mt-1 font-semibold">
            {order.pickup} → {order.dropoff}
          </p>
          <p className="mt-0.5 text-sm text-zinc-600">
            {order.driverName ? `司機 ${driverSummary(order.driverName)}` : "尚未派車"}
          </p>
        </div>
        <div className="text-right">
          <StatusBadge status={order.status} />
          <p className="mt-1 text-sm font-semibold">{order.status === "completed" ? `實收 ${formatCurrency(shownFare)}` : null}</p>
        </div>
      </div>
      <div className="mt-2">
        <MeterFare quote={quote} rateLabel={fareRate(fleet.fare, new Date(order.createdAt)).rateLabel} amount={quote?.fare ?? order.estimatedFare} />
        {quote ? null : (
          <ul className="mt-1 space-y-0.5 text-xs text-zinc-500">
            {describeFareRule(fleet.fare).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </div>

      {order.status === "pending" || order.status === "accepted" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {order.status === "pending" ? (
            <>
              <select value={driver} onChange={(e) => setDriver(e.target.value)} className="input h-10 w-auto min-w-40 flex-1 text-sm">
                <option value="">選擇司機手動派單</option>
                {drivers.filter(isActiveDriver).map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name} · {d.plate || "未填車牌"}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!driver || busy || !canWrite}
                onClick={() => onAssign(driver)}
                className="btn h-10 bg-amber-400 text-zinc-950"
              >
                {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
                派單
              </button>
            </>
          ) : null}
          <button type="button" disabled={busy || !canWrite} onClick={onCancel} className="btn h-10 bg-white text-rose-600 ring-1 ring-rose-200">
            <X className="size-4" /> 取消訂單
          </button>
        </div>
      ) : null}
    </li>
  );
}

function DriverBoard({ fleet, drivers, active, completed }: { fleet: Fleet; drivers: DriverProfile[]; active: Order[]; completed: Order[] }) {
  const lookup = { ...fleet, drivers };
  return (
    <aside className="h-fit rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold">司機狀態</h2>
      <ul className="mt-3 space-y-2">
        {drivers.map((driver) => {
          const job = active.find((order) => matchDriver(lookup, order.driverName)?.name === driver.name);
          const trips = completed.filter((order) => matchDriver(lookup, order.driverName)?.name === driver.name);
          const income = trips.reduce((sum, order) => sum + (order.fare ?? 0), 0);
          return (
            <li key={driver.name} className="rounded-xl bg-zinc-50 p-3 text-sm">
              <div className="flex items-center justify-between">
                <b>{driver.name}</b>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                    !isActiveDriver(driver) ? "bg-zinc-200 text-zinc-600" : job ? "bg-sky-100 text-sky-800" : "bg-emerald-100 text-emerald-800"
                  }`}
                >
                  {!isActiveDriver(driver) ? "已停用" : job ? STATUS_LABELS[job.status] : "空車"}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                {driver.plate} · {planLabel(driver.plan)} · 今日 {trips.length} 趟 {formatCurrency(income)}
              </p>
              {job ? <p className="mt-1 truncate text-xs text-zinc-600">{job.pickup} → {job.dropoff}</p> : null}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
