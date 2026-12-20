"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import {
  CarTaxiFront,
  Check,
  LoaderCircle,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Phone,
  Plus,
} from "lucide-react";
import { MeterFare } from "@/components/meter-fare";
import { hydratePassenger, PassengerHistory, PassengerSettings } from "@/components/passenger-panel";
import { RoleSwitch } from "@/components/role-switch";
import { ErrorBox, Loading, StatusBadge } from "@/components/ui";
import { fareRate, landmarkDistanceKm, quoteTrip } from "@/src/lib/fare";
import { DEFAULT_FLEET_CODE, lineHref, matchDriver, type Fleet } from "@/lib/fleets";
import { formatCurrency, formatTime } from "@/lib/format";
import { createOrder, fleetCanUseData, type Order, type OrderStatus } from "@/lib/orders";
import { useFleet } from "@/lib/use-fleet";
import { useLineUser } from "@/lib/use-line";
import { passengerKey, rememberOrder, type PassengerProfile, type SavedAddress } from "@/lib/passenger";
import { useSchema, useTrackedOrder } from "@/lib/use-orders";

const DEFAULT_KM = 3;
const lastOrderKey = (fleet: Fleet) => `taxi:last-order:${fleet.code}`;

function useStoredOrderId(fleet: Fleet) {
  const key = lastOrderKey(fleet);
  return useSyncExternalStore(
    () => () => {},
    () => window.localStorage.getItem(key) || null,
    () => null,
  );
}

export function BookingApp({ defaultFleetCode = DEFAULT_FLEET_CODE }: { defaultFleetCode?: string }) {
  const { fleet, unknownCode, params } = useFleet(defaultFleetCode);
  return <BookingView key={fleet.code} fleet={fleet} unknownCode={unknownCode} fromLine={params.get("src") === "line"} />;
}

function BookingView({ fleet, unknownCode, fromLine }: { fleet: Fleet; unknownCode: string | null; fromLine: boolean }) {
  const { schema, error: schemaError } = useSchema();
  const line = useLineUser();
  const viaLine = fromLine || line.inClient || Boolean(line.profile);

  const [pickup, setPickup] = useState("");
  const [dropoff, setDropoff] = useState("");
  const [note, setNote] = useState("");
  const [tab, setTab] = useState<"book" | "history" | "settings">("book");
  const [profile, setProfile] = useState<PassengerProfile>({ displayName: "", phone: "", defaultNote: "" });
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [pKey, setPKey] = useState("");
  const [manualKm, setManualKm] = useState<number | null>(null);
  const [pricedAt] = useState(() => new Date());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<Order | null>(null);
  const storedOrderId = useStoredOrderId(fleet);
  const [overrideId, setOverrideId] = useState<string | null | undefined>(undefined);
  const trackingId = overrideId === undefined ? storedOrderId : overrideId;
  const { order: tracked, loading: trackingLoading } = useTrackedOrder(trackingId);
  const current = tracked ?? (created && String(created.id) === trackingId ? created : null);

  const bookingClosed = schema != null && !fleetCanUseData(fleet, schema);
  const pickupMark = fleet.landmarks.find((mark) => mark.name === pickup.trim());
  const dropoffMark = fleet.landmarks.find((mark) => mark.name === dropoff.trim());
  const autoKm = pickupMark && dropoffMark && pickupMark !== dropoffMark ? landmarkDistanceKm(pickupMark, dropoffMark) : null;
  const distanceKm = manualKm ?? autoKm ?? DEFAULT_KM;
  const estimate = quoteTrip(fleet.fare, distanceKm, pricedAt);

  useEffect(() => {
    if (!line.ready) return;
    const key = passengerKey(line.profile?.userId, profile.phone);
    setPKey(key);
    void hydratePassenger(fleet.code, key).then(({ profile: next, addresses: list }) => {
      setProfile(next);
      setAddresses(list);
      setNote((current) => current || next.defaultNote);
    });
  }, [fleet.code, line.ready, line.profile?.userId, profile.phone]);

  function adjustKm(delta: number) {
    setManualKm(Math.min(80, Math.max(1, Math.round((distanceKm + delta) * 10) / 10)));
  }

  function pickLandmark(target: "pickup" | "dropoff", value: string) {
    if (target === "pickup") setPickup(value);
    else setDropoff(value);
    setManualKm(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    if (!pickup.trim()) return setFormError("請填寫上車地點。");
    if (dropoff.trim() && pickup.trim() === dropoff.trim()) return setFormError("上車與下車地點不能相同。");
    if (!schema) return setFormError(schemaError ?? "正在連線資料庫，請稍候再送出。");

    setSubmitting(true);
    try {
      const order = await createOrder(fleet, schema, {
        pickup: pickup.trim(),
        dropoff: dropoff.trim(),
        estimatedFare: estimate.fare,
        distanceKm,
        note: note.trim(),
        source: viaLine ? "LINE 叫車" : "線上叫車",
        customerName: profile.displayName || line.profile?.displayName,
        lineUserId: line.profile?.userId,
        lineDisplayName: line.profile?.displayName,
        passengerKey: pKey,
        phone: profile.phone,
        fareType: estimate.lunarNewYear ? "lunar" : estimate.rate,
      });
      rememberOrder(fleet.code, String(order.id));
      window.localStorage.setItem(lastOrderKey(fleet), String(order.id));
      setCreated(order);
      setOverrideId(String(order.id));
      setPickup("");
      setDropoff("");
      setNote(profile.defaultNote);
      setManualKm(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  function startNewBooking() {
    window.localStorage.removeItem(lastOrderKey(fleet));
    setOverrideId(null);
    setCreated(null);
    setNote(profile.defaultNote);
  }

  return (
    <div className="min-h-screen bg-[#f4f1ea] pb-44">
      <header className="bg-[#1c1915] px-4 pt-5 pb-8 text-white">
        <div className="mx-auto flex max-w-md items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl" style={{ backgroundColor: fleet.brandColor }}>
            <CarTaxiFront className="size-6 text-zinc-950" />
          </span>
          <div className="flex-1">
            <h1 className="text-xl font-bold">{fleet.name}</h1>
            <p className="text-sm text-zinc-300">{fleet.tagline}</p>
          </div>
        </div>
        <div className="mx-auto mt-4 max-w-md">
          <RoleSwitch />
        </div>
      </header>

      <main className="mx-auto -mt-5 max-w-md space-y-4 px-4">
        {unknownCode ? (
          <ErrorBox message={`找不到車行代碼「${unknownCode}」，已改為 ${fleet.name}。`} />
        ) : null}
        {line.profile ? (
          <div className="flex items-center gap-2 rounded-2xl bg-[#06c755] px-4 py-3 text-sm font-medium text-white shadow">
            <MessageCircle className="size-5" />
            LINE 已登入：{line.profile.displayName}，不用填電話
          </div>
        ) : viaLine ? (
          <div className="flex items-center gap-2 rounded-2xl bg-[#06c755] px-4 py-3 text-sm font-medium text-white shadow">
            <MessageCircle className="size-5" />
            從 LINE 快速叫車，不用填電話
          </div>
        ) : null}
        {line.error ? <ErrorBox message={`${line.error}。仍可直接叫車。`} /> : null}
        {schemaError ? <ErrorBox message={schemaError} /> : null}
        {bookingClosed ? <ErrorBox message={`${fleet.name}尚未開通線上叫車，請改用電話叫車。`} /> : null}

        {tab === "history" ? (
          <PassengerHistory
            fleet={fleet}
            passengerKey={pKey}
            lineUserId={line.profile?.userId ?? ""}
            phone={profile.phone}
            onRepeat={(order) => {
              startNewBooking();
              setPickup(order.pickup);
              setDropoff(order.dropoff === "未填下車地點" ? "" : order.dropoff);
              setTab("book");
            }}
          />
        ) : tab === "settings" ? (
          <PassengerSettings
            fleet={fleet}
            passengerKey={pKey}
            profile={profile}
            addresses={addresses}
            onProfile={(next) => {
              setProfile(next);
              setNote((current) => current || next.defaultNote);
            }}
            onAddresses={setAddresses}
          />
        ) : current ? (
          <TrackingCard order={current} fleet={fleet} onNew={startNewBooking} />
        ) : !line.ready ? (
          <div className="rounded-3xl bg-white shadow-sm">
            <Loading label="正在連接 LINE…" />
          </div>
        ) : trackingLoading ? (
          <div className="rounded-3xl bg-white shadow-sm">
            <Loading label="正在讀取你的訂單…" />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <section className="space-y-4 rounded-3xl bg-white p-4 shadow-sm">
              {addresses.length ? (
                <div className="flex flex-wrap gap-2">
                  {addresses.map((item) => (
                    <button key={`up-${item.id}`} type="button" onClick={() => pickLandmark("pickup", item.address)} className="rounded-full bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                      上車 {item.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <LocationField
                label="上車地點"
                tone="pickup"
                value={pickup}
                onChange={(value) => {
                  setPickup(value);
                  setManualKm(null);
                }}
                landmarks={fleet.landmarks.map((mark) => mark.name)}
                onPick={(value) => pickLandmark("pickup", value)}
              />
              {addresses.length ? (
                <div className="flex flex-wrap gap-2">
                  {addresses.map((item) => (
                    <button key={`down-${item.id}`} type="button" onClick={() => pickLandmark("dropoff", item.address)} className="rounded-full bg-rose-50 px-3 py-2 text-sm text-rose-900">
                      下車 {item.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <LocationField
                label="下車地點"
                tone="dropoff"
                value={dropoff}
                onChange={(value) => {
                  setDropoff(value);
                  setManualKm(null);
                }}
                landmarks={fleet.landmarks.map((mark) => mark.name)}
                onPick={(value) => pickLandmark("dropoff", value)}
              />
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="備註（選填，例如：有行李）" className="input" />
            </section>

            <section className="rounded-3xl bg-zinc-900 p-4 text-white shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <MeterFare
                  tone="dark"
                  quote={estimate}
                  amount={estimate.fare}
                  note={manualKm != null ? "依你調整的里程試算" : autoKm != null ? "依兩個地標的距離估算" : "尚未選擇兩個地標，先以 3 公里試算，可用 ＋／－ 調整"}
                />
                <div className="flex items-center gap-2 pt-1">
                  <button type="button" onClick={() => adjustKm(-0.5)} className="grid size-9 place-items-center rounded-full bg-white/10" aria-label="減少里程">
                    <Minus className="size-4" />
                  </button>
                  <span className="w-16 text-center text-sm">{distanceKm.toFixed(1)} 公里</span>
                  <button type="button" onClick={() => adjustKm(0.5)} className="grid size-9 place-items-center rounded-full bg-white/10" aria-label="增加里程">
                    <Plus className="size-4" />
                  </button>
                </div>
              </div>
            </section>

            {formError ? <ErrorBox message={formError} /> : null}

            <div className="fixed inset-x-0 bottom-[4.5rem] z-10 border-t border-zinc-200 bg-white/95 px-4 pt-3 pb-3 backdrop-blur">
              <button
                type="submit"
                disabled={submitting || bookingClosed}
                className="mx-auto flex h-14 w-full max-w-md items-center justify-center gap-2 rounded-2xl bg-amber-400 text-lg font-bold text-zinc-950 shadow-lg shadow-amber-500/30 active:scale-[0.99] disabled:opacity-60"
              >
                {submitting ? <LoaderCircle className="size-5 animate-spin" /> : <Navigation className="size-5" />}
                {submitting ? "送出中…" : "立即叫車"}
              </button>
            </div>
          </form>
        )}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200 bg-white px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto grid max-w-md grid-cols-3 gap-1">
          {(
            [
              ["book", "我要叫車"],
              ["history", "叫車紀錄"],
              ["settings", "設定"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`h-12 rounded-xl text-sm font-semibold ${tab === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

function Field({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-zinc-600">
        <span className="text-zinc-400">{icon}</span>
        {label}
      </span>
      {children}
    </label>
  );
}

function LocationField({
  label,
  tone,
  value,
  onChange,
  landmarks,
  onPick,
}: {
  label: string;
  tone: "pickup" | "dropoff";
  value: string;
  onChange: (value: string) => void;
  landmarks: string[];
  onPick: (value: string) => void;
}) {
  const dot = tone === "pickup" ? "text-emerald-600" : "text-rose-600";
  return (
    <div>
      <Field icon={<MapPin className={`size-5 ${dot}`} />} label={label}>
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder="輸入地址或點選下方地標" className="input" />
      </Field>
      <div className="mt-2 flex flex-wrap gap-2">
        {landmarks.map((mark) => (
          <button
            key={mark}
            type="button"
            onClick={() => onPick(mark)}
            className={`shrink-0 rounded-full px-3 py-2 text-sm ring-1 transition ${
              value === mark ? "bg-zinc-900 text-white ring-zinc-900" : "bg-zinc-50 text-zinc-700 ring-zinc-200 active:bg-zinc-100"
            }`}
          >
            {mark}
          </button>
        ))}
      </div>
    </div>
  );
}

function orderStatusHint(status: OrderStatus) {
  if (status === "pending") return "叫車已送出，正在等待司機接單。";
  if (status === "accepted") return "司機已接單。請用下方電話或 LINE 聯絡司機。";
  if (status === "picked_up") return "已上車，行程進行中。";
  if (status === "completed") return "行程已完成。";
  return "這張訂單已取消，如仍需用車請重新叫車。";
}

const STEPS: { status: OrderStatus; label: string }[] = [
  { status: "pending", label: "已送出，等待司機接單" },
  { status: "accepted", label: "司機已接單，正在前往" },
  { status: "picked_up", label: "已上車，行程進行中" },
  { status: "completed", label: "行程完成" },
];

function TrackingCard({ order, fleet, onNew }: { order: Order; fleet: Fleet; onNew: () => void }) {
  const currentIndex = STEPS.findIndex((step) => step.status === order.status);
  const driver = matchDriver(fleet, order.driverName);
  const done = order.status === "completed" || order.status === "cancelled";
  const showDriver = driver && order.status !== "pending" && order.status !== "cancelled";
  const line = lineHref(driver?.lineId);
  const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;

  return (
    <section className="space-y-4 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-zinc-500">訂單 #{String(order.id).slice(0, 8)} · {formatTime(order.createdAt)}</p>
          <h2 className="mt-1 text-lg font-bold">{order.pickup}{order.dropoff ? ` → ${order.dropoff}` : ""}</h2>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {order.lineDisplayName ? <p className="text-sm text-zinc-600">乘客 {order.lineDisplayName}（LINE）</p> : null}
      <p className={`rounded-2xl p-3 text-sm ${order.status === "accepted" ? "bg-sky-50 font-medium text-sky-950" : "bg-amber-50 text-amber-950"}`}>
        {orderStatusHint(order.status)}
      </p>
      {order.status === "cancelled" ? null : (
        <ol className="space-y-3">
          {STEPS.map((step, index) => {
            const reached = index <= currentIndex;
            return (
              <li key={step.status} className="flex items-center gap-3">
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${
                    reached ? "bg-emerald-500 text-white" : "bg-zinc-100 text-zinc-400"
                  } ${index === currentIndex && !done ? "ring-4 ring-emerald-100" : ""}`}
                >
                  {reached ? <Check className="size-4" /> : index + 1}
                </span>
                <span className={reached ? "font-medium text-zinc-900" : "text-zinc-400"}>{step.label}</span>
              </li>
            );
          })}
        </ol>
      )}

      {order.status === "accepted" && order.etaMinutes ? (
        <p className="rounded-2xl bg-amber-50 p-3 text-sm font-semibold text-amber-950">司機預計 {order.etaMinutes} 分鐘後到達</p>
      ) : null}

      {showDriver ? (
        <div className="space-y-3 rounded-2xl bg-sky-50 p-4 text-sm text-sky-950">
          <p className="text-base font-semibold">{driver.name}</p>
          <p>車牌 {driver.plate || "未填"}</p>
          <p>車輛 {driver.vehicle || "未填車型／顏色"}</p>
          {driver.phone ? (
            <a href={`tel:${driver.phone}`} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-sky-600 font-semibold text-white">
              <Phone className="size-4" />
              撥打 {driver.phone}
            </a>
          ) : (
            <p className="text-sky-800">司機尚未留下電話</p>
          )}
          {line ? (
            <a href={line} target="_blank" rel="noreferrer" className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#06c755] font-semibold text-white">
              <MessageCircle className="size-4" />
              用 LINE 聯絡
            </a>
          ) : null}
        </div>
      ) : null}

      {order.status === "completed" && order.fare != null ? (
        <div className="flex justify-between rounded-2xl bg-zinc-50 p-3 text-sm">
          <span className="text-zinc-500">實收車資</span>
          <span className="font-semibold">{formatCurrency(order.fare)}</span>
        </div>
      ) : (
        <div className="rounded-2xl bg-zinc-50 p-3">
          <MeterFare quote={quote} rateLabel={fareRate(fleet.fare, new Date(order.createdAt)).rateLabel} amount={quote?.fare ?? order.estimatedFare} />
        </div>
      )}

      {!done ? <p className="text-center text-xs text-zinc-400">狀態會自動更新，不用重新整理</p> : null}

      <button type="button" onClick={onNew} className="h-12 w-full rounded-2xl bg-zinc-900 font-semibold text-white">
        {done ? "再叫一台車" : "叫另一台車"}
      </button>
    </section>
  );
}
