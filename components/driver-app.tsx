"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Flag, Hand, LoaderCircle, MapPin, Navigation, RefreshCw, UserCheck } from "lucide-react";
import { MeterFare } from "@/components/meter-fare";
import { RoleHeader } from "@/components/role-header";
import { ErrorBox, Loading, RealtimeIndicator, SchemaNotice, StatusBadge } from "@/components/ui";
import { isActiveDriver, mapsEmbedUrl, mapsNavUrl, placePoint, matchDriver, packDriver, type DriverProfile, type Fleet, type Landmark } from "@/lib/fleets";
import { fareRate, quoteTrip } from "@/src/lib/fare";
import { formatTime, minutesSince, taipeiDayRange } from "@/lib/format";
import { updateDriverLocation, updateOrder, type Order, type OrdersSchema } from "@/lib/orders";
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
  const [queueOn, setQueueOn] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [etaOrder, setEtaOrder] = useState<Order | null>(null);
  const [seconds, setSeconds] = useState(20);
  const [locateHint, setLocateHint] = useState<string | null>(null);

  const pending = orders.filter((order) => order.status === "pending");
  const isMine = (order: Order) => !schema?.has.driver_info || matchDriver({ ...fleet, drivers }, order.driverName)?.name === me?.name;
  const mine = orders
    .filter((order) => (order.status === "accepted" || order.status === "picked_up") && isMine(order))
    .sort((a, b) => Number(a.isQueued) - Number(b.isQueued) || (b.acceptedAt ?? b.createdAt).localeCompare(a.acceptedAt ?? a.createdAt));
  const carrying = mine.some((order) => order.status === "picked_up" && !order.isQueued);
  const hasCurrent = mine.some((order) => !order.isQueued);
  const hasQueued = mine.some((order) => order.isQueued);
  const assignedIds = mine.filter((order) => order.status === "accepted").map((order) => String(order.id)).join(",");
  const offer =
    me && !etaOrder
      ? pending.find((order) => !skipped.includes(String(order.id)) && (!hasCurrent || (carrying && queueOn && !hasQueued))) ?? null
      : null;
  const todayFrom = taipeiDayRange(new Date(now)).from;
  const done = orders.filter((order) => order.status === "completed" && isMine(order) && order.createdAt >= todayFrom);

  const freshPendingCount = pending.filter((order) => freshIds.has(String(order.id))).length;
  useEffect(() => {
    if (freshPendingCount > 0) playChime();
  }, [freshPendingCount]);

  useEffect(() => {
    setQueueOn(window.localStorage.getItem(`taxi:queue:${fleet.code}`) === "1");
  }, [fleet.code]);

  useEffect(() => {
    if (!schema || !assignedIds) {
      setLocateHint(null);
      return;
    }
    if (!schema.has.driver_lat || !schema.has.driver_lng || !schema.has.driver_location_updated_at) {
      setLocateHint("資料庫尚未有司機位置欄位，乘客暫時看不到你的即時位置。");
      return;
    }
    if (!navigator.geolocation) {
      setLocateHint("這支手機無法定位，乘客暫時看不到你的即時位置。");
      return;
    }

    const ids = assignedIds.split(",");
    let lastSent = 0;
    const publish = (lat: number, lng: number) => {
      const now = Date.now();
      if (now - lastSent < 4500) return;
      lastSent = now;
      void Promise.all(ids.map((id) => updateDriverLocation(id, schema, lat, lng))).catch(() => {
        setLocateHint("位置已取得，但寫入訂單失敗。請確認資料庫已擴充司機位置欄位。");
      });
    };
    const onError = (error: GeolocationPositionError) => {
      if (error.code === error.PERMISSION_DENIED) setLocateHint("定位被拒絕。請允許位置權限，乘客才能看到你的即時位置。");
      else setLocateHint("目前無法取得定位，乘客暫時看不到你的即時位置。");
    };

    setLocateHint("正在回報即時位置給乘客…");
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setLocateHint("正在回報即時位置給乘客…");
        publish(position.coords.latitude, position.coords.longitude);
      },
      onError,
      { enableHighAccuracy: true, maximumAge: 4000, timeout: 10000 },
    );
    const timer = window.setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        (position) => publish(position.coords.latitude, position.coords.longitude),
        onError,
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 8000 },
      );
    }, 5000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(timer);
    };
  }, [assignedIds, schema, schema?.has.driver_lat, schema?.has.driver_lng, schema?.has.driver_location_updated_at]);

  const offerId = offer ? String(offer.id) : "";
  const [timerFor, setTimerFor] = useState("");
  if (offerId !== timerFor) {
    setTimerFor(offerId);
    setSeconds(20);
  }

  useEffect(() => {
    if (!offerId) return;
    const timer = window.setInterval(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearInterval(timer);
  }, [offerId]);

  useEffect(() => {
    if (offerId && seconds <= 0) setSkipped((prev) => (prev.includes(offerId) ? prev : [...prev, offerId]));
  }, [offerId, seconds]);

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
        <button
          type="button"
          onClick={() => {
            const next = !queueOn;
            setQueueOn(next);
            window.localStorage.setItem(`taxi:queue:${fleet.code}`, next ? "1" : "0");
          }}
          className={`flex h-14 w-full items-center justify-between rounded-2xl px-4 text-base font-semibold shadow-sm ${
            queueOn ? "bg-emerald-600 text-white" : "bg-white text-zinc-800"
          }`}
        >
          <span>允許載客中接下一單</span>
          <span>{queueOn ? "ON" : "OFF"}</span>
        </button>
        <SchemaNotice schema={schema} need={["status", "driver_info", "payment_type", "subsidy_amount", "driver_lat", "driver_lng", "driver_location_updated_at", "arrived_at"]} />
        {error ? <ErrorBox message={error} /> : null}
        {actionError ? <ErrorBox message={actionError} /> : null}
        {locateHint ? <p className="rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-950">{locateHint}</p> : null}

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
                onAccept={() => setEtaOrder(order)}
                onArrived={() => act(order, (s) => updateOrder(order, s, { arrivedAt: new Date().toISOString() }))}
                onPickup={() => act(order, (s) => updateOrder(order, s, { status: "picked_up" }))}
                onComplete={() => {
                  const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;
                  const queued = mine.find((item) => item.isQueued);
                  void act(
                    order,
                    async (s) => {
                      const updated = await updateOrder(order, s, {
                        status: "completed",
                        fare: quote?.fare ?? order.estimatedFare ?? order.fare ?? undefined,
                      });
                      if (queued) {
                        const next = await updateOrder(queued, s, { isQueued: false });
                        setOrders((prev) => prev.map((item) => (item.id === next.id ? next : item)));
                      }
                      return updated;
                    },
                    queued ? "mine" : "done",
                  );
                }}
              />
            ))}
          </ul>
        )}
      </div>

      {offer ? (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-zinc-950/40 p-3">
          <div className="mx-auto max-w-xl rounded-3xl bg-white p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-amber-700">新任務</p>
              <p className="text-sm font-bold text-rose-600">{Math.max(0, seconds)} 秒</p>
            </div>
            <p className="mt-2 text-lg font-bold">{offer.pickup}</p>
            <p className="text-lg font-bold">{offer.dropoff || "未填下車點"}</p>
            <p className="mt-2 text-sm text-zinc-600">
              {offer.distanceKm != null ? `${offer.distanceKm.toFixed(1)} 公里 · ` : ""}
              預估 {offer.estimatedFare ?? "—"} 元
            </p>
            {offer.note ? <p className="mt-1 text-sm text-zinc-600">備註：{offer.note}</p> : null}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setSkipped((prev) => [...prev, String(offer.id)])} className="h-14 rounded-2xl bg-zinc-100 text-base font-semibold">
                略過／拒絕
              </button>
              <button type="button" onClick={() => setEtaOrder(offer)} className="h-14 rounded-2xl bg-amber-400 text-base font-bold text-zinc-950">
                接受
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {etaOrder ? (
        <div className="fixed inset-0 z-40 flex items-end bg-zinc-950/50 p-3">
          <div className="mx-auto w-full max-w-xl rounded-3xl bg-white p-4">
            <p className="text-base font-semibold">預計幾分鐘後到達上車點？</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {[3, 5, 10, 15].map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  disabled={busyId != null}
                  onClick={() => {
                    const order = etaOrder;
                    const queued = carrying;
                    setEtaOrder(null);
                    void act(
                      order,
                      (s) =>
                        updateOrder(order, s, {
                          status: "accepted",
                          driverName: me ? packDriver(me) : null,
                          etaMinutes: minutes,
                          isQueued: queued,
                        }),
                      "mine",
                    );
                  }}
                  className="h-14 rounded-2xl bg-zinc-900 text-lg font-bold text-white"
                >
                  {minutes} 分鐘
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setEtaOrder(null)} className="mt-2 h-12 w-full text-sm text-zinc-500">
              返回
            </button>
          </div>
        </div>
      ) : null}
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
  onArrived,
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
  onArrived: () => void;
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
      {order.isQueued ? <p className="mt-2 text-sm font-semibold text-amber-700">下一趟待執行行程</p> : null}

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
            {order.arrivedAt ? (
              <p className="rounded-xl bg-emerald-50 px-3 py-2 text-center text-sm font-semibold text-emerald-800">已通知乘客：你已抵達上車點</p>
            ) : (
              <button type="button" disabled={busy || !canWrite || !schema?.has.arrived_at} onClick={onArrived} className="btn h-12 w-full bg-amber-400 text-base text-zinc-950">
                {busy ? <LoaderCircle className="size-5 animate-spin" /> : <MapPin className="size-5" />}
                我已抵達上車點
              </button>
            )}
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
