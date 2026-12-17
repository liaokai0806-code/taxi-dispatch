"use client";

import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  CarTaxiFront,
  Check,
  Calculator,
  LoaderCircle,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Phone,
  Plus,
  User,
} from "lucide-react";
import { ErrorBox, Loading, StatusBadge } from "@/components/ui";
import { estimateFare, landmarkDistanceKm } from "@/lib/fare";
import { DEFAULT_FLEET_CODE, matchDriver, withFleet, type Fleet } from "@/lib/fleets";
import { formatCurrency, formatTime, taipeiHour } from "@/lib/format";
import { createOrder, fleetCanUseData, type Order, type OrderStatus } from "@/lib/orders";
import { useFleet } from "@/lib/use-fleet";
import { useSchema, useTrackedOrder } from "@/lib/use-orders";

const DEFAULT_KM = 3;
const lastOrderKey = (fleet: Fleet) => `taxi:last-order:${fleet.code}`;

function readStorage(key: string) {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(key) ?? "";
}

export function BookingApp({ defaultFleetCode = DEFAULT_FLEET_CODE }: { defaultFleetCode?: string }) {
  const { fleet, unknownCode, params } = useFleet(defaultFleetCode);
  return <BookingView key={fleet.code} fleet={fleet} unknownCode={unknownCode} fromLine={params.get("src") === "line"} />;
}

function BookingView({ fleet, unknownCode, fromLine }: { fleet: Fleet; unknownCode: string | null; fromLine: boolean }) {
  const { schema, error: schemaError } = useSchema();

  const [name, setName] = useState(() => readStorage("taxi:name"));
  const [phone, setPhone] = useState(() => readStorage("taxi:phone"));
  const [pickup, setPickup] = useState("");
  const [dropoff, setDropoff] = useState("");
  const [note, setNote] = useState("");
  const [manualKm, setManualKm] = useState<number | null>(null);
  const [hour] = useState(() => taipeiHour(new Date()));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<Order | null>(null);
  const [trackingId, setTrackingId] = useState<string | null>(() => readStorage(lastOrderKey(fleet)) || null);
  const { order: tracked, loading: trackingLoading } = useTrackedOrder(trackingId);
  const current = tracked ?? (created && String(created.id) === trackingId ? created : null);

  const bookingClosed = schema != null && !fleetCanUseData(fleet, schema);
  const pickupMark = fleet.landmarks.find((mark) => mark.name === pickup.trim());
  const dropoffMark = fleet.landmarks.find((mark) => mark.name === dropoff.trim());
  const autoKm = pickupMark && dropoffMark && pickupMark !== dropoffMark ? landmarkDistanceKm(pickupMark, dropoffMark) : null;
  const distanceKm = manualKm ?? autoKm ?? DEFAULT_KM;
  const estimate = estimateFare(distanceKm, fleet.fare, hour);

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
    const cleanPhone = phone.replace(/[\s-]/g, "");

    if (!name.trim()) return setFormError("請填寫乘客姓名。");
    if (!/^0\d{8,9}$/.test(cleanPhone)) return setFormError("請填寫正確的電話，例如 0912345678 或 038123456。");
    if (!pickup.trim() || !dropoff.trim()) return setFormError("請填寫上車與下車地點。");
    if (pickup.trim() === dropoff.trim()) return setFormError("上車與下車地點不能相同。");
    if (!schema) return setFormError(schemaError ?? "正在連線資料庫，請稍候再送出。");

    setSubmitting(true);
    try {
      const order = await createOrder(fleet, schema, {
        customerName: name.trim(),
        phone: cleanPhone,
        pickup: pickup.trim(),
        dropoff: dropoff.trim(),
        estimatedFare: estimate.fare,
        distanceKm,
        note: note.trim(),
        source: fromLine ? "LINE 叫車" : "線上叫車",
      });
      window.localStorage.setItem("taxi:name", name.trim());
      window.localStorage.setItem("taxi:phone", cleanPhone);
      window.localStorage.setItem(lastOrderKey(fleet), String(order.id));
      setCreated(order);
      setTrackingId(String(order.id));
      setPickup("");
      setDropoff("");
      setNote("");
      setManualKm(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  function startNewBooking() {
    window.localStorage.removeItem(lastOrderKey(fleet));
    setTrackingId(null);
    setCreated(null);
  }

  return (
    <div className="min-h-screen bg-[#f4f1ea] pb-32">
      <header className="bg-[#1c1915] px-4 pt-5 pb-8 text-white">
        <div className="mx-auto flex max-w-md items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl" style={{ backgroundColor: fleet.brandColor }}>
            <CarTaxiFront className="size-6 text-zinc-950" />
          </span>
          <div className="flex-1">
            <h1 className="text-xl font-bold">{fleet.name}</h1>
            <p className="text-sm text-zinc-300">{fleet.tagline}</p>
          </div>
          <Link href={withFleet("/driver", fleet.code)} className="rounded-full px-3 py-1.5 text-xs text-zinc-300 ring-1 ring-white/20">
            車行後台
          </Link>
        </div>
      </header>

      <main className="mx-auto -mt-5 max-w-md space-y-4 px-4">
        {unknownCode ? (
          <ErrorBox message={`找不到車行代碼「${unknownCode}」，已改為 ${fleet.name}。`} />
        ) : null}
        {fromLine ? (
          <div className="flex items-center gap-2 rounded-2xl bg-[#06c755] px-4 py-3 text-sm font-medium text-white shadow">
            <MessageCircle className="size-5" />
            從 LINE 快速叫車，送出後司機會直接接單
          </div>
        ) : null}
        {schemaError ? <ErrorBox message={schemaError} /> : null}
        {bookingClosed ? <ErrorBox message={`${fleet.name}尚未開通線上叫車，請改用電話叫車。`} /> : null}

        {current ? (
          <TrackingCard order={current} fleet={fleet} onNew={startNewBooking} />
        ) : trackingLoading ? (
          <div className="rounded-3xl bg-white shadow-sm">
            <Loading label="正在讀取你的訂單…" />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm">
              <Field icon={<User className="size-5" />} label="乘客姓名">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="王小明" autoComplete="name" className="input" />
              </Field>
              <Field icon={<Phone className="size-5" />} label="聯絡電話">
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0912345678"
                  inputMode="tel"
                  autoComplete="tel"
                  className="input"
                />
              </Field>
            </section>

            <section className="space-y-4 rounded-3xl bg-white p-4 shadow-sm">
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
              {schema?.has.note ? (
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="備註（例如：有行李、需要後車廂）" className="input" />
              ) : null}
            </section>

            <section className="rounded-3xl bg-zinc-900 p-4 text-white shadow-sm">
              <div className="flex items-center gap-2 text-sm text-zinc-300">
                <Calculator className="size-4" /> 預估車資
              </div>
              <div className="mt-2 flex items-end justify-between gap-3">
                <p className="text-3xl font-bold text-amber-300">{formatCurrency(estimate.fare)}</p>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => adjustKm(-0.5)} className="grid size-9 place-items-center rounded-full bg-white/10" aria-label="減少里程">
                    <Minus className="size-4" />
                  </button>
                  <span className="w-16 text-center text-sm">{distanceKm.toFixed(1)} 公里</span>
                  <button type="button" onClick={() => adjustKm(0.5)} className="grid size-9 place-items-center rounded-full bg-white/10" aria-label="增加里程">
                    <Plus className="size-4" />
                  </button>
                </div>
              </div>
              <p className="mt-2 text-xs leading-5 text-zinc-400">
                {manualKm != null ? "依你調整的里程試算" : autoKm != null ? "依兩個地標的距離估算" : "尚未選擇兩個地標，先以 3 公里試算，可用 ＋／－ 調整"}
                。起跳 {fleet.fare.baseFare} 元（{fleet.fare.baseKm} 公里），每 {fleet.fare.stepMeters} 公尺 {fleet.fare.stepFare} 元
                {estimate.night ? `，夜間加成 ${Math.round(fleet.fare.nightSurchargeRate * 100)}%` : ""}。實際車資以跳表為準。
              </p>
            </section>

            {formError ? <ErrorBox message={formError} /> : null}

            <div className="fixed inset-x-0 bottom-0 z-10 border-t border-zinc-200 bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
              <button
                type="submit"
                disabled={submitting || bookingClosed}
                className="mx-auto flex h-14 w-full max-w-md items-center justify-center gap-2 rounded-2xl bg-amber-400 text-lg font-bold text-zinc-950 shadow-lg shadow-amber-500/30 active:scale-[0.99] disabled:opacity-60"
              >
                {submitting ? <LoaderCircle className="size-5 animate-spin" /> : <Navigation className="size-5" />}
                {submitting ? "送出中…" : `立即叫車 · 約 ${formatCurrency(estimate.fare)}`}
              </button>
            </div>
          </form>
        )}
      </main>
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

  return (
    <section className="space-y-4 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-zinc-500">訂單 #{String(order.id).slice(0, 8)} · {formatTime(order.createdAt)}</p>
          <h2 className="mt-1 text-lg font-bold">{order.pickup} → {order.dropoff}</h2>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {order.status === "cancelled" ? (
        <p className="rounded-2xl bg-zinc-100 p-3 text-sm text-zinc-600">這張訂單已取消，如仍需用車請重新叫車。</p>
      ) : (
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

      {order.driverName ? (
        <div className="rounded-2xl bg-sky-50 p-3 text-sm text-sky-900">
          司機 <b>{driver ? driver.name : order.driverName}</b>
          {driver ? ` · 車牌 ${driver.plate}` : ""}
        </div>
      ) : null}

      <div className="flex justify-between rounded-2xl bg-zinc-50 p-3 text-sm">
        <span className="text-zinc-500">{order.status === "completed" && order.fare != null ? "實收車資" : "預估車資"}</span>
        <span className="font-semibold">{formatCurrency(order.status === "completed" && order.fare != null ? order.fare : order.estimatedFare)}</span>
      </div>

      {!done ? <p className="text-center text-xs text-zinc-400">狀態會自動更新，不用重新整理</p> : null}

      <button type="button" onClick={onNew} className="h-12 w-full rounded-2xl bg-zinc-900 font-semibold text-white">
        {done ? "再叫一台車" : "叫另一台車"}
      </button>
    </section>
  );
}
