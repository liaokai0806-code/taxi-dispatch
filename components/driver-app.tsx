"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Flag, Hand, MapPin, Navigation, RefreshCw, UserCheck } from "lucide-react";
import { RoleHeader } from "@/components/role-header";
import { ErrorBox, Loading, RealtimeIndicator, SchemaNotice, StatusBadge } from "@/components/ui";
import { isActiveDriver, mapsNavUrl, matchDriver, packDriver, type DriverProfile, type Fleet } from "@/lib/fleets";
import { foreignPassengerLabel, parseTripCoords, visibleDriverNote } from "@/lib/passenger-i18n";
import { quoteTrip } from "@/src/lib/fare";
import { formatCurrency, taipeiDayRange } from "@/lib/format";
import { PAYMENT_LABELS, updateDriverLocation, updateOrder, type Order, type OrdersSchema } from "@/lib/orders";
import { useDrivers } from "@/lib/use-drivers";
import { useFleet } from "@/lib/use-fleet";
import { useLiveOrders } from "@/lib/use-orders";

type Tab = "pending" | "mine" | "done";

const driverKey = (fleet: Fleet) => `taxi:driver:${fleet.code}`;
const SERVICE_TAGS = ["行李", "大件行李", "寵物友善", "無障礙", "嬰兒推車", "安靜不聊天", "需要收據", "休旅車", "優先叫車"] as const;
const TAP_LOCK_MS = 900;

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

function noteTags(note: string) {
  const tags = SERVICE_TAGS.filter((tag) => note.includes(tag));
  if (note.includes("行李:") && !tags.includes("行李")) tags.unshift("行李");
  return tags;
}

function navPoint(order: Order, which: "pickup" | "dropoff") {
  const coords = parseTripCoords(order.note);
  return which === "pickup" ? coords.pickup : coords.dropoff;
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
  const storedDriver = useStoredDriver(fleet);
  const [overrideDriver, setOverrideDriver] = useState<string | undefined>(undefined);
  const driverName = overrideDriver ?? storedDriver;
  const found = drivers.find((driver) => driver.name === driverName) ?? null;
  const me = found && isActiveDriver(found) ? found : null;
  const [tab, setTab] = useState<Tab>("pending");
  const [actionError, setActionError] = useState<string | null>(null);
  const [queueOn, setQueueOn] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [etaOrder, setEtaOrder] = useState<Order | null>(null);
  const [seconds, setSeconds] = useState(20);
  const [locateHint, setLocateHint] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const ordersRef = useRef(orders);
  const lastTap = useRef(0);
  const chain = useRef(Promise.resolve());
  ordersRef.current = orders;

  const pending = orders.filter((order) => order.status === "pending");
  const isMine = (order: Order) => !schema?.has.driver_info || matchDriver({ ...fleet, drivers }, order.driverName)?.name === me?.name;
  const mine = orders
    .filter((order) => (order.status === "accepted" || order.status === "picked_up") && isMine(order))
    .sort((a, b) => Number(a.isQueued) - Number(b.isQueued) || (b.acceptedAt ?? b.createdAt).localeCompare(a.acceptedAt ?? a.createdAt));
  const current = mine.find((order) => !order.isQueued) ?? mine[0] ?? null;
  const queued = mine.find((order) => order.isQueued && order.id !== current?.id) ?? null;
  const carrying = mine.some((order) => order.status === "picked_up" && !order.isQueued);
  const hasCurrent = mine.some((order) => !order.isQueued);
  const hasQueued = mine.some((order) => order.isQueued);
  const assignedIds = mine.filter((order) => order.status === "accepted").map((order) => String(order.id)).join(",");
  const offer =
    me && !etaOrder
      ? pending.find((order) => !skipped.includes(String(order.id)) && (!hasCurrent || (carrying && queueOn && !hasQueued))) ?? null
      : null;
  const todayFrom = taipeiDayRange(new Date()).from;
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
      setLocateHint("尚未開啟即時位置回報");
      return;
    }
    if (!navigator.geolocation) {
      setLocateHint("這支手機無法定位");
      return;
    }

    const ids = assignedIds.split(",");
    let lastSent = 0;
    const publish = (lat: number, lng: number) => {
      const now = Date.now();
      if (now - lastSent < 4500) return;
      lastSent = now;
      void Promise.all(ids.map((id) => updateDriverLocation(id, schema, lat, lng))).catch(() => {
        setLocateHint("位置寫入失敗");
      });
    };
    const onError = (geoError: GeolocationPositionError) => {
      setLocateHint(geoError.code === geoError.PERMISSION_DENIED ? "請允許定位" : "目前無法定位");
    };

    setLocateHint("定位回報中");
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setLocateHint("定位回報中");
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

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 1600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function chooseDriver(driver: DriverProfile) {
    window.localStorage.setItem(driverKey(fleet), driver.name);
    setOverrideDriver(driver.name);
  }

  function tapLocked() {
    const now = Date.now();
    if (now - lastTap.current < TAP_LOCK_MS) return true;
    lastTap.current = now;
    return false;
  }

  function patchLocal(id: string | number, patch: Partial<Order>) {
    setOrders((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function runSynced(work: () => Promise<void>) {
    chain.current = chain.current.then(work).catch(() => {});
  }

  function latestOrder(order: Order) {
    return ordersRef.current.find((item) => item.id === order.id) ?? order;
  }

  function acceptOrder(order: Order, minutes: number) {
    if (!schema || !me || tapLocked()) return;
    const queuedTrip = carrying;
    setEtaOrder(null);
    setActionError(null);
    patchLocal(order.id, {
      status: "accepted",
      rawStatus: "assigned",
      driverName: packDriver(me),
      etaMinutes: minutes,
      isQueued: queuedTrip,
    });
    setTab("mine");
    setToast("已接單");
    runSynced(async () => {
      try {
        const updated = await updateOrder(order, schema, {
          status: "accepted",
          driverName: packDriver(me),
          etaMinutes: minutes,
          isQueued: queuedTrip,
        });
        setOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
        void reload();
      }
    });
  }

  function markArrived(order: Order) {
    if (!schema || tapLocked()) return;
    setActionError(null);
    patchLocal(order.id, { arrivedAt: new Date().toISOString() });
    setToast("已通知乘客抵達");
    runSynced(async () => {
      try {
        const updated = await updateOrder(latestOrder(order), schema, {
          arrivedAt: new Date().toISOString(),
        });
        setOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
        void reload();
      }
    });
  }

  function markPickedUp(order: Order) {
    if (!schema || tapLocked()) return;
    setActionError(null);
    patchLocal(order.id, { status: "picked_up", rawStatus: "picked_up" });
    setToast("乘客已上車");
    runSynced(async () => {
      try {
        const source = latestOrder(order);
        const updated = await updateOrder(
          { ...source, rawStatus: source.status === "picked_up" ? order.rawStatus : source.rawStatus },
          schema,
          { status: "picked_up" },
        );
        setOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
        void reload();
      }
    });
  }

  function completeTrip(order: Order) {
    if (!schema || tapLocked()) return;
    const nextQueued = mine.find((item) => item.isQueued);
    setActionError(null);
    patchLocal(order.id, { status: "completed", rawStatus: "dropped_off" });
    if (nextQueued) patchLocal(nextQueued.id, { isQueued: false });
    setTab(nextQueued ? "mine" : "done");
    setToast(nextQueued ? "完成，開始下一單" : "行程完成");
    runSynced(async () => {
      try {
        const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;
        const source = latestOrder(order);
        const updated = await updateOrder(
          { ...source, rawStatus: source.status === "completed" ? order.rawStatus : source.rawStatus },
          schema,
          {
            status: "completed",
            fare: quote?.fare ?? order.estimatedFare ?? order.fare ?? undefined,
          },
        );
        setOrders((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        if (nextQueued) {
          const next = await updateOrder(nextQueued, schema, { isQueued: false });
          setOrders((prev) => prev.map((item) => (item.id === next.id ? next : item)));
        }
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
        void reload();
      }
    });
  }

  const canWrite = Boolean(schema?.has.status);
  const showTaskBar = tab === "mine" && current && (current.status === "accepted" || current.status === "picked_up");

  return (
    <div className={`min-h-screen bg-[#f4f1ea] ${showTaskBar ? "pb-52" : "pb-8"}`}>
      <RoleHeader fleet={fleet} title="司機接單" actions={<RealtimeIndicator state={realtime} />} />
      <div className="mx-auto max-w-xl space-y-3 px-4 py-4">
        {unknownCode ? <ErrorBox message={`找不到車行代碼「${unknownCode}」，已改為 ${fleet.name}。`} /> : null}
        <DriverPicker drivers={drivers.filter(isActiveDriver)} me={me} onChoose={chooseDriver} />
        <button
          type="button"
          onClick={() => {
            const next = !queueOn;
            setQueueOn(next);
            window.localStorage.setItem(`taxi:queue:${fleet.code}`, next ? "1" : "0");
          }}
          className={`flex h-12 w-full items-center justify-between rounded-2xl px-4 text-sm font-semibold shadow-sm ${
            queueOn ? "bg-emerald-600 text-white" : "bg-white text-zinc-800"
          }`}
        >
          <span>載客中預接下一單</span>
          <span>{queueOn ? "ON" : "OFF"}</span>
        </button>
        <SchemaNotice schema={schema} need={["status", "driver_info", "payment_type", "subsidy_amount", "driver_lat", "driver_lng", "driver_location_updated_at", "arrived_at"]} />
        {error ? <ErrorBox message={error} /> : null}
        {actionError ? <ErrorBox message={actionError} /> : null}
        {locateHint && current?.status === "accepted" ? <p className="text-center text-xs text-zinc-500">{locateHint}</p> : null}

        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white p-1 shadow-sm">
          {(
            [
              ["pending", `待接 ${pending.length}`],
              ["mine", `任務 ${mine.length}`],
              ["done", `完成 ${done.length}`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-xl py-2 text-sm font-semibold ${tab === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <Loading label="正在載入訂單…" />
        ) : tab === "mine" ? (
          current ? (
            <div className="space-y-3">
              <ActiveTripCard order={current} />
              {queued ? <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">下一單：{queued.pickup} → {queued.dropoff}</p> : null}
            </div>
          ) : (
            <EmptyState label="目前沒有進行中任務" onReload={() => void reload()} />
          )
        ) : tab === "pending" ? (
          pending.length === 0 ? (
            <EmptyState label="目前沒有待接訂單" onReload={() => void reload()} />
          ) : (
            <ul className="space-y-3">
              {pending.map((order) => (
                <li key={String(order.id)} className="rounded-2xl bg-white p-4 shadow-sm">
                  <TripSummary order={order} />
                  <button
                    type="button"
                    disabled={!canWrite || !me}
                    onClick={() => setEtaOrder(order)}
                    className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-amber-400 text-lg font-bold text-zinc-950 disabled:opacity-50"
                  >
                    <Hand className="size-5" />
                    {me ? "接單" : "請先選擇司機"}
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : done.length === 0 ? (
          <EmptyState label="今天還沒有完成行程" onReload={() => void reload()} />
        ) : (
          <ul className="space-y-3">
            {done.map((order) => (
              <li key={String(order.id)} className="rounded-2xl bg-white p-4 shadow-sm">
                <TripSummary order={order} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {showTaskBar && current ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200 bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
          <div className="mx-auto flex max-w-xl flex-col gap-2">
            {current.status === "accepted" ? (
              <>
                <a href={mapsNavUrl(current.pickup, fleet.landmarks, navPoint(current, "pickup"))} target="_blank" rel="noreferrer" className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-zinc-900 text-lg font-bold text-white">
                  <Navigation className="size-5" />
                  開啟 Google Maps 導航
                </a>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!canWrite || !schema?.has.arrived_at || Boolean(current.arrivedAt)}
                    onClick={() => markArrived(current)}
                    className="h-14 rounded-2xl bg-amber-400 text-base font-bold text-zinc-950 disabled:opacity-50"
                  >
                    {current.arrivedAt ? "已抵達" : "我已抵達"}
                  </button>
                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() => markPickedUp(current)}
                    className="h-14 rounded-2xl bg-sky-500 text-base font-bold text-white disabled:opacity-50"
                  >
                    乘客已上車
                  </button>
                </div>
              </>
            ) : (
              <>
                {current.dropoff ? (
                  <a href={mapsNavUrl(current.dropoff, fleet.landmarks, navPoint(current, "dropoff"))} target="_blank" rel="noreferrer" className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-zinc-900 text-lg font-bold text-white">
                    <Navigation className="size-5" />
                    開啟 Google Maps 導航（目的地）
                  </a>
                ) : null}
                <button
                  type="button"
                  disabled={!canWrite}
                  onClick={() => completeTrip(current)}
                  className="h-14 rounded-2xl bg-emerald-600 text-lg font-bold text-white disabled:opacity-50"
                >
                  完成行程
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {offer ? (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-zinc-950/40 p-3">
          <div className="mx-auto max-w-xl rounded-3xl bg-white p-4 shadow-xl">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-amber-700">新任務</p>
              <p className="text-sm font-bold text-rose-600">{Math.max(0, seconds)} 秒</p>
            </div>
            <p className="mt-2 text-2xl font-bold">{offer.pickup}</p>
            <p className="text-2xl font-bold">{offer.dropoff || "未填下車點"}</p>
            <p className="mt-2 text-lg font-bold text-amber-700">預估 {formatCurrency(offer.estimatedFare)}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (tapLocked()) return;
                  setSkipped((prev) => [...prev, String(offer.id)]);
                  setToast("已略過");
                }}
                className="h-14 rounded-2xl bg-zinc-100 text-base font-semibold"
              >
                略過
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
            <p className="text-base font-semibold">預計幾分鐘後到達？</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {[3, 5, 10, 15].map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => acceptOrder(etaOrder, minutes)}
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

      {toast ? (
        <div className="fixed inset-x-0 top-4 z-50 flex justify-center px-4">
          <p className="rounded-full bg-zinc-950 px-4 py-2 text-sm font-semibold text-white shadow-lg">{toast}</p>
        </div>
      ) : null}
    </div>
  );
}

function DriverPicker({ drivers, me, onChoose }: { drivers: DriverProfile[]; me: DriverProfile | null; onChoose: (d: DriverProfile) => void }) {
  const [open, setOpen] = useState(false);
  if (me && !open) {
    return (
      <div className="flex items-center justify-between rounded-2xl bg-white px-3 py-2 shadow-sm">
        <div className="flex items-center gap-2 text-sm">
          <UserCheck className="size-5 text-emerald-600" />
          <span>
            <b>{me.name}</b> · {me.plate || "未填車牌"}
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
            <span className="block text-xs text-zinc-500">{driver.plate || "未填車牌"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function TripSummary({ order }: { order: Order }) {
  const tags = noteTags(order.note);
  const foreign = foreignPassengerLabel(order.note);
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-zinc-500">#{String(order.id).slice(0, 8)}</p>
        <StatusBadge status={order.status} />
      </div>
      {foreign ? (
        <p className="mt-2 inline-flex rounded-full bg-sky-100 px-2.5 py-1 text-xs font-bold text-sky-900">{foreign}</p>
      ) : null}
      <p className="mt-2 flex items-start gap-2 text-xl font-bold">
        <MapPin className="mt-1 size-5 shrink-0 text-emerald-600" />
        {order.pickup}
      </p>
      <p className="mt-1 flex items-start gap-2 text-xl font-bold">
        <Flag className="mt-1 size-5 shrink-0 text-rose-600" />
        {order.dropoff || "未填下車點"}
      </p>
      {tags.length ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span key={tag} className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-semibold text-zinc-700">
              {tag}
            </span>
          ))}
        </div>
      ) : null}
      <p className="mt-2 text-sm font-semibold text-zinc-700">
        {PAYMENT_LABELS[order.paymentType]} · 預估 {formatCurrency(order.estimatedFare)}
      </p>
      {visibleDriverNote(order.note) ? <p className="mt-2 text-sm text-zinc-500">{visibleDriverNote(order.note)}</p> : null}
    </div>
  );
}

function ActiveTripCard({ order }: { order: Order }) {
  return (
    <section className="rounded-3xl bg-white p-4 shadow-sm">
      {order.isQueued ? <p className="mb-2 text-sm font-semibold text-amber-700">下一趟</p> : null}
      <TripSummary order={order} />
    </section>
  );
}

function EmptyState({ label, onReload }: { label: string; onReload: () => void }) {
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-8 text-center text-sm text-zinc-500">
      {label}
      <button type="button" onClick={onReload} className="mx-auto mt-3 flex items-center gap-1 text-zinc-700 underline">
        <RefreshCw className="size-4" /> 重新整理
      </button>
    </div>
  );
}
