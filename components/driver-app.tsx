"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Flag, Hand, LoaderCircle, MapPin, Navigation, RefreshCw, UserCheck } from "lucide-react";
import { MeterFare } from "@/components/meter-fare";
import { RoleHeader } from "@/components/role-header";
import { ErrorBox, Loading, RealtimeIndicator, SchemaNotice, StatusBadge } from "@/components/ui";
import { isActiveDriver, mapsEmbedUrl, mapsNavUrl, placePoint, matchDriver, packDriver, type DriverProfile, type Fleet, type Landmark } from "@/lib/fleets";
import { fareRate, quoteTrip } from "@/src/lib/fare";
import { formatTime, minutesSince, taipeiDayRange } from "@/lib/format";
import { updateOrder, type Order, type OrdersSchema } from "@/lib/orders";
import { useDrivers } from "@/lib/use-drivers";
import { useFleet } from "@/lib/use-fleet";
import { useLiveOrders, useNow } from "@/lib/use-orders";

type Tab = "pending" | "mine" | "done";

const driverKey = (fleet: Fleet) => `taxi:driver:${fleet.code}`;

function useStoredDriver(fleet: Fleet) {
  const key = driverKey(fleet);
  return useSyncExternalStore(
    () => () => {},
    () => window.localStorage.getItem(key) ?? "",
    () => "",
  );
}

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
  const { drivers } = useDrivers(fleet);
  const now = useNow();
  const storedDriver = useStoredDriver(fleet);
  const [overrideDriver, setOverrideDriver] = useState<string | undefined>(undefined);
  const driverName = overrideDriver ?? storedDriver;
  const found = drivers.find((driver) => driver.name === driverName) ?? null;
  const me = found && isActiveDriver(found) ? found : null;
  const [tab, setTab] = useState<Tab>("pending");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const pending = orders.filter((order) => order.status === "pending");
  const isMine = (order: Order) => !schema?.has.driver_info || matchDriver({ ...fleet, drivers }, order.driverName)?.name === me?.name;
  const mine = orders
    .filter((order) => (order.status === "accepted" || order.status === "picked_up") && isMine(order))
    .sort((a, b) => (b.acceptedAt ?? b.createdAt).localeCompare(a.acceptedAt ?? a.createdAt));
  const todayFrom = taipeiDayRange(new Date(now)).from;
  const done = orders.filter((order) => order.status === "completed" && isMine(order) && order.createdAt >= todayFrom);

  const freshPendingCount = pending.filter((order) => freshIds.has(String(order.id))).length;
  useEffect(() => {
    if (freshPendingCount > 0) playChime();
  }, [freshPendingCount]);

  function chooseDriver(driver: DriverProfile) {
    window.localStorage.setItem(driverKey(fleet), driver.name);
    setOverrideDriver(driver.name);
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
    <div className="min-h-screen bg-[#f4f1ea] pb-8">
      <RoleHeader fleet={fleet} title="司機接單" actions={<RealtimeIndicator state={realtime} />} />
      <div className="mx-auto max-w-xl space-y-4 px-4 py-5">
        {unknownCode ? <ErrorBox message={`找不到車行代碼「${unknownCode}」，已改為 ${fleet.name}。`} /> : null}
        <DriverPicker drivers={drivers.filter(isActiveDriver)} me={me} onChoose={chooseDriver} />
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
                schema={schema}
                me={me}
                fleet={fleet}
                landmarks={fleet.landmarks}
                fresh={freshIds.has(String(order.id))}
                waitedMin={minutesSince(order.createdAt, now)}
                busy={busyId === String(order.id)}
                onAccept={() =>
                  act(order, (s) => updateOrder(order, s, { status: "accepted", driverName: me ? packDriver(me) : null }), "mine")
                }
                onPickup={() => act(order, (s) => updateOrder(order, s, { status: "picked_up" }))}
                onComplete={() => {
                  const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;
                  act(
                    order,
                    (s) => updateOrder(order, s, { status: "completed", fare: quote?.fare ?? order.estimatedFare ?? order.fare ?? undefined }),
                    "done",
                  );
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function DriverPicker({ drivers, me, onChoose }: { drivers: DriverProfile[]; me: DriverProfile | null; onChoose: (d: DriverProfile) => void }) {
  const [open, setOpen] = useState(false);
  if (me && !open) {
    return (
      <div className="flex items-center justify-between rounded-2xl bg-white p-3 shadow-sm">
        <div className="flex items-center gap-2 text-sm">
          <UserCheck className="size-5 text-emerald-600" />
          <span>
            目前登入：<b>{me.name}</b> · {me.plate || "未填車牌"}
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
        {drivers.map((driver) => (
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
              {driver.plate || "未填車牌"} · {driver.vehicle || "未填車型"}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function DriverOrderCard({
  order,
  schema,
  me,
  fleet,
  landmarks,
  fresh,
  waitedMin,
  busy,
  onAccept,
  onPickup,
  onComplete,
}: {
  order: Order;
  schema: OrdersSchema | null;
  me: DriverProfile | null;
  fleet: Fleet;
  landmarks: Landmark[];
  fresh: boolean;
  waitedMin: number;
  busy: boolean;
  onAccept: () => void;
  onPickup: () => void;
  onComplete: () => void;
}) {
  const canWrite = Boolean(schema?.has.status);
  const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;
  const goingToDropoff = order.status === "picked_up";
  const destination = goingToDropoff ? order.dropoff : order.pickup;
  const point = destination ? placePoint(destination, landmarks) : null;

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
        {order.dropoff ? (
          <p className="flex items-start gap-2 text-base font-semibold">
            <Flag className="mt-0.5 size-5 shrink-0 text-rose-600" />
            {order.dropoff}
          </p>
        ) : null}
      </div>

      <div className="mt-3 rounded-xl bg-zinc-50 p-3">
        <MeterFare quote={quote} rateLabel={fareRate(fleet.fare, new Date(order.createdAt)).rateLabel} amount={quote?.fare ?? order.estimatedFare} />
      </div>
      {order.lineDisplayName ? <p className="mt-2 text-sm text-zinc-600">乘客 {order.lineDisplayName}（LINE）</p> : null}
      {order.note ? <p className="mt-2 rounded-lg bg-zinc-50 p-2 text-sm text-zinc-600">備註：{order.note}</p> : null}

      {order.status === "accepted" || order.status === "picked_up" ? (
        <RoutePanel title={goingToDropoff ? "前往下車點" : "前往上車點"} place={destination} point={point} landmarks={landmarks} />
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
            {me ? "接單" : "請先選擇司機身分"}
          </button>
        ) : order.status === "accepted" ? (
          <div className="space-y-2">
            <a href={mapsNavUrl(order.pickup, landmarks)} target="_blank" rel="noreferrer" className="btn h-14 w-full bg-zinc-900 text-base text-white">
              <Navigation className="size-5" />
              開啟 Google Maps 導航
            </a>
            <button type="button" disabled={busy || !canWrite} onClick={onPickup} className="btn h-12 w-full bg-sky-500 text-base text-white">
              {busy ? <LoaderCircle className="size-5 animate-spin" /> : <UserCheck className="size-5" />}
              已上車
            </button>
          </div>
        ) : order.status === "picked_up" ? (
          <div className="space-y-2">
            {order.dropoff ? (
              <a href={mapsNavUrl(order.dropoff, landmarks)} target="_blank" rel="noreferrer" className="btn h-14 w-full bg-zinc-900 text-base text-white">
                <Navigation className="size-5" />
                導航前往下車點
              </a>
            ) : (
              <p className="rounded-xl bg-zinc-50 p-3 text-sm text-zinc-500">這趟沒有填下車地點。</p>
            )}
            <button type="button" disabled={busy || !canWrite} onClick={onComplete} className="btn h-12 w-full bg-emerald-600 text-base text-white">
              {busy ? <LoaderCircle className="size-5 animate-spin" /> : null}
              完成行程
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function RoutePanel({
  title,
  place,
  point,
  landmarks,
}: {
  title: string;
  place: string;
  point: Landmark | null;
  landmarks: Landmark[];
}) {
  if (!place) return null;
  return (
    <div className="mt-4 overflow-hidden rounded-2xl bg-zinc-50 ring-1 ring-zinc-200">
      <div className="p-3">
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-1 text-sm text-zinc-700">{place}</p>
        <p className="mt-1 text-xs text-zinc-500">
          {point ? `座標 ${point.lat.toFixed(4)}, ${point.lng.toFixed(4)} · ` : ""}
          由你的目前位置開車前往
        </p>
      </div>
      <iframe title={title} src={mapsEmbedUrl(place, landmarks)} className="h-56 w-full border-0" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
    </div>
  );
}
