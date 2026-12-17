"use client";

import { useEffect, useState } from "react";
import { Banknote, Flag, Hand, HeartHandshake, LoaderCircle, MapPin, Phone, RefreshCw, UserCheck } from "lucide-react";
import { OpsShell } from "@/components/ops-shell";
import { ErrorBox, Loading, RealtimeIndicator, SchemaNotice, StatusBadge } from "@/components/ui";
import { driverLabel, matchDriver, type DriverProfile, type Fleet } from "@/lib/fleets";
import { formatCurrency, formatTime, minutesSince, taipeiDayRange } from "@/lib/format";
import { PAYMENT_LABELS, updateOrder, type Order, type OrdersSchema, type PaymentType } from "@/lib/orders";
import { useFleet } from "@/lib/use-fleet";
import { useLiveOrders, useNow } from "@/lib/use-orders";

type Tab = "pending" | "mine" | "done";

const driverKey = (fleet: Fleet) => `taxi:driver:${fleet.code}`;

function playChime() {
  try {
    const ctx = new AudioContext();
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.3);
    });
  } catch {
    // browsers may block audio until the page has been interacted with
  }
}

export function DriverApp() {
  const { fleet, unknownCode } = useFleet();
  return <DriverView key={fleet.code} fleet={fleet} unknownCode={unknownCode} />;
}

function DriverView({ fleet, unknownCode }: { fleet: Fleet; unknownCode: string | null }) {
  const [range] = useState(() => {
    const today = taipeiDayRange(new Date());
    return { from: new Date(new Date(today.from).getTime() - 24 * 60 * 60 * 1000).toISOString() };
  });
  const { orders, setOrders, schema, loading, error, realtime, freshIds, reload } = useLiveOrders(fleet, range);
  const now = useNow();
  const [driverName, setDriverName] = useState(() =>
    typeof window === "undefined" ? "" : (window.localStorage.getItem(driverKey(fleet)) ?? ""),
  );
  const me = fleet.drivers.find((driver) => driver.name === driverName) ?? null;
  const [tab, setTab] = useState<Tab>("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const pending = orders.filter((order) => order.status === "pending");
  const isMine = (order: Order) => !schema?.has.driver_info || matchDriver(fleet, order.driverName)?.name === me?.name;
  const mine = orders.filter((order) => (order.status === "accepted" || order.status === "picked_up") && isMine(order));
  const todayFrom = taipeiDayRange(new Date(now)).from;
  const done = orders.filter((order) => order.status === "completed" && isMine(order) && order.createdAt >= todayFrom);

  const freshPendingCount = pending.filter((order) => freshIds.has(String(order.id))).length;
  useEffect(() => {
    if (freshPendingCount > 0) playChime();
  }, [freshPendingCount]);

  function chooseDriver(driver: DriverProfile) {
    window.localStorage.setItem(driverKey(fleet), driver.name);
    setDriverName(driver.name);
  }

  async function act(order: Order, run: (schema: OrdersSchema) => Promise<Order>, nextTab?: Tab) {
    if (!schema) return;
    setBusyId(String(order.id));
    setActionError(null);
    try {
      const updated = await run(schema);
      setOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (nextTab) setTab(nextTab);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      void reload();
    } finally {
      setBusyId(null);
    }
  }

  const list = tab === "pending" ? pending : tab === "mine" ? mine : done;

  return (
    <OpsShell
      fleet={fleet}
      unknownCode={unknownCode}
      title="司機即時派遣"
      actions={<RealtimeIndicator state={realtime} />}
    >
      <div className="mx-auto max-w-xl space-y-4">
        <DriverPicker fleet={fleet} me={me} onChoose={chooseDriver} />
        <SchemaNotice schema={schema} need={["status", "driver_info", "payment_type", "subsidy_amount"]} />
        {error ? <ErrorBox message={error} /> : null}
        {actionError ? <ErrorBox message={actionError} /> : null}

        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white p-1 shadow-sm">
          {(
            [
              ["pending", `待接單 ${pending.length}`],
              ["mine", `我的任務 ${mine.length}`],
              ["done", `今日完成 ${done.length}`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-xl py-2.5 text-sm font-semibold transition ${
                tab === key ? "bg-zinc-900 text-white" : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <Loading label="正在載入訂單…" />
        ) : list.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center text-sm text-zinc-500">
            {tab === "pending" ? "目前沒有待接訂單，新訂單會自動出現在最上方" : tab === "mine" ? "你目前沒有進行中的任務" : "今天還沒有完成的行程"}
            <button type="button" onClick={() => void reload()} className="mx-auto mt-3 flex items-center gap-1 text-zinc-700 underline">
              <RefreshCw className="size-4" /> 重新整理
            </button>
          </div>
        ) : (
          <ul className="space-y-3">
            {list.map((order) => (
              <DriverOrderCard
                key={String(order.id)}
                order={order}
                fleet={fleet}
                schema={schema}
                me={me}
                fresh={freshIds.has(String(order.id))}
                waitedMin={minutesSince(order.createdAt, now)}
                busy={busyId === String(order.id)}
                onAccept={() =>
                  act(order, (s) => updateOrder(order, s, { status: "accepted", driverName: me ? driverLabel(me) : null }), "mine")
                }
                onPickup={() => act(order, (s) => updateOrder(order, s, { status: "picked_up" }))}
                onSettle={(fare, paymentType, subsidy) =>
                  act(order, (s) => updateOrder(order, s, { status: "completed", fare, paymentType, subsidyAmount: subsidy }), "done")
                }
              />
            ))}
          </ul>
        )}
      </div>
    </OpsShell>
  );
}

function DriverPicker({ fleet, me, onChoose }: { fleet: Fleet; me: DriverProfile | null; onChoose: (d: DriverProfile) => void }) {
  const [open, setOpen] = useState(false);
  if (me && !open) {
    return (
      <div className="flex items-center justify-between rounded-2xl bg-white p-3 shadow-sm">
        <div className="flex items-center gap-2 text-sm">
          <UserCheck className="size-5 text-emerald-600" />
          <span>
            目前登入：<b>{me.name}</b> · {me.plate} · {me.plan === "fulltime" ? "專職" : "兼職"}
          </span>
        </div>
        <button type="button" onClick={() => setOpen(true)} className="text-sm text-zinc-500 underline">
          切換
        </button>
      </div>
    );
  }
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <p className="text-sm font-semibold">請選擇你的司機身分</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {fleet.drivers.map((driver) => (
          <button
            key={driver.name}
            type="button"
            onClick={() => {
              onChoose(driver);
              setOpen(false);
            }}
            className="rounded-xl border border-zinc-200 p-3 text-left text-sm hover:border-amber-400 hover:bg-amber-50"
          >
            <b>{driver.name}</b>
            <span className="block text-xs text-zinc-500">
              {driver.plate} · {driver.plan === "fulltime" ? "專職" : "兼職"}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function DriverOrderCard({
  order,
  fleet,
  schema,
  me,
  fresh,
  waitedMin,
  busy,
  onAccept,
  onPickup,
  onSettle,
}: {
  order: Order;
  fleet: Fleet;
  schema: OrdersSchema | null;
  me: DriverProfile | null;
  fresh: boolean;
  waitedMin: number;
  busy: boolean;
  onAccept: () => void;
  onPickup: () => void;
  onSettle: (fare: number, paymentType: PaymentType, subsidy: number) => void;
}) {
  const [settling, setSettling] = useState(false);
  const [fareText, setFareText] = useState(String(order.estimatedFare ?? fleet.fare.baseFare));
  const [payment, setPayment] = useState<PaymentType>("cash");
  const fare = Math.max(0, Math.round(Number(fareText) || 0));
  const subsidy = payment === "senior_card" ? Math.min(fare, fleet.billing.seniorCardSubsidyCap) : 0;
  const canWrite = Boolean(schema?.has.status);

  return (
    <li
      className={`rounded-2xl bg-white p-4 shadow-sm ring-2 transition ${
        fresh ? "ring-amber-400 animate-[pulse_1.2s_ease-in-out_3]" : "ring-transparent"
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
        <span>
          #{String(order.id).slice(0, 8)} · {formatTime(order.createdAt)} · {waitedMin} 分鐘前
          {order.source.includes("LINE") ? <span className="ml-1 rounded bg-[#06c755] px-1.5 py-0.5 text-white">LINE</span> : null}
        </span>
        <StatusBadge status={order.status} />
      </div>

      <div className="mt-3 space-y-2">
        <p className="flex items-start gap-2 text-base font-semibold">
          <MapPin className="mt-0.5 size-5 shrink-0 text-emerald-600" />
          {order.pickup}
        </p>
        <p className="flex items-start gap-2 text-base font-semibold">
          <Flag className="mt-0.5 size-5 shrink-0 text-rose-600" />
          {order.dropoff}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-zinc-600">
          {order.customerName}
          {order.phone ? (
            <a href={`tel:${order.phone}`} className="ml-2 inline-flex items-center gap-1 text-sky-700">
              <Phone className="size-4" />
              {order.phone}
            </a>
          ) : null}
        </span>
        <span className="font-semibold">
          {order.status === "completed" ? `實收 ${formatCurrency(order.fare)}` : `預估 ${formatCurrency(order.estimatedFare)}`}
        </span>
      </div>
      {order.note ? <p className="mt-2 rounded-lg bg-zinc-50 p-2 text-sm text-zinc-600">備註：{order.note}</p> : null}
      {order.driverName && order.status !== "pending" ? (
        <p className="mt-2 text-xs text-zinc-500">司機：{order.driverName}</p>
      ) : null}

      <div className="mt-4">
        {order.status === "pending" ? (
          <button
            type="button"
            disabled={busy || !canWrite || !me}
            onClick={onAccept}
            className="btn h-12 w-full bg-amber-400 text-base text-zinc-950"
          >
            {busy ? <LoaderCircle className="size-5 animate-spin" /> : <Hand className="size-5" />}
            {me ? "搶單／接單" : "請先選擇司機身分"}
          </button>
        ) : order.status === "accepted" ? (
          <button type="button" disabled={busy || !canWrite} onClick={onPickup} className="btn h-12 w-full bg-sky-500 text-base text-white">
            {busy ? <LoaderCircle className="size-5 animate-spin" /> : <UserCheck className="size-5" />}
            已接到乘客
          </button>
        ) : order.status === "picked_up" && !settling ? (
          <button type="button" disabled={!canWrite} onClick={() => setSettling(true)} className="btn h-12 w-full bg-emerald-600 text-base text-white">
            <Banknote className="size-5" />
            完成行程結算
          </button>
        ) : order.status === "picked_up" ? (
          <div className="space-y-3 rounded-2xl bg-emerald-50 p-3">
            <label className="block text-sm font-medium text-emerald-900">
              跳表車資（元）
              <input value={fareText} onChange={(e) => setFareText(e.target.value)} inputMode="numeric" className="input mt-1" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(["cash", "senior_card"] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setPayment(type)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-semibold ring-1 ${
                    payment === type ? "bg-emerald-600 text-white ring-emerald-600" : "bg-white text-emerald-900 ring-emerald-200"
                  }`}
                >
                  {type === "cash" ? <Banknote className="size-4" /> : <HeartHandshake className="size-4" />}
                  {type === "senior_card" ? fleet.billing.seniorCardLabel : PAYMENT_LABELS[type]}
                </button>
              ))}
            </div>
            {payment === "senior_card" ? (
              <p className="text-sm text-emerald-900">
                補貼 {formatCurrency(subsidy)}（每趟上限 {fleet.billing.seniorCardSubsidyCap} 元），乘客自付 {formatCurrency(fare - subsidy)}
                {!schema?.has.payment_type ? "。資料庫尚無 payment_type 欄位，補貼不會被記錄。" : ""}
              </p>
            ) : (
              <p className="text-sm text-emerald-900">向乘客收取 {formatCurrency(fare)}</p>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setSettling(false)} className="btn flex-1 bg-white text-zinc-700 ring-1 ring-zinc-200">
                返回
              </button>
              <button
                type="button"
                disabled={busy || fare <= 0}
                onClick={() => onSettle(fare, payment, subsidy)}
                className="btn flex-[2] bg-emerald-600 text-white"
              >
                {busy ? <LoaderCircle className="size-4 animate-spin" /> : null}
                確認結算
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </li>
  );
}
