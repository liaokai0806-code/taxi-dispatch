"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import {
  CarTaxiFront,
  Check,
  Copy,
  Crosshair,
  LoaderCircle,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Phone,
  Plus,
} from "lucide-react";
import type { PaymentType } from "@/lib/orders";
import { DriverTrackMap } from "@/components/driver-track-map";
import { hydratePassenger, PassengerAddresses, PassengerHistory, PassengerSettings } from "@/components/passenger-panel";
import { PlacePicker } from "@/components/place-picker";
import { RoleSwitch } from "@/components/role-switch";
import { ErrorBox, Loading, StatusBadge } from "@/components/ui";
import { pointDistanceKm, quoteTrip, type FareQuote } from "@/src/lib/fare";
import { DEFAULT_FLEET_CODE, lineHref, matchDriver, placePoint, type Fleet } from "@/lib/fleets";
import { formatCurrency, formatTime } from "@/lib/format";
import { hasPoint, reversePlace, searchPlaces, type GeoPlace } from "@/lib/geo";
import { createOrder, fleetCanUseData, updateOrder, type Order, type OrderStatus, type OrdersSchema } from "@/lib/orders";
import { useFleet } from "@/lib/use-fleet";
import { useLineUser } from "@/lib/use-line";
import { passengerKey, rememberOrder, type PassengerProfile, type SavedAddress } from "@/lib/passenger";
import { useSchema, useTrackedOrder } from "@/lib/use-orders";

const DEFAULT_KM = 3;
const lastOrderKey = (fleet: Fleet) => `taxi:last-order:${fleet.code}`;
const pickupPointKey = (id: string | number) => `taxi:pickup-point:${id}`;
const CANCEL_REASONS = ["行程變更", "等太久", "輸入錯誤"] as const;
const emptyPlace: GeoPlace = { address: "", lat: null, lng: null };
const SERVICE_TAGS = ["行李", "寵物友善", "無障礙", "嬰兒推車", "安靜不聊天", "需要收據"] as const;
const CAR_TYPES = ["一般轎車", "休旅車", "無障礙"] as const;
const PRIORITY_FEE = 50;

function localDateTimeValue(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultScheduleValue() {
  return localDateTimeValue(new Date(Date.now() + 60 * 60 * 1000));
}

function formatScheduleLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (item: number) => String(item).padStart(2, "0");
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
const PAYMENTS: { id: PaymentType; label: string }[] = [
  { id: "cash", label: "現金" },
  { id: "senior_card", label: "敬老愛心" },
  { id: "card", label: "刷卡支付" },
];

function mergeOrderNote(parts: string[], note: string) {
  return [...parts, note.trim()].filter(Boolean).join("｜");
}

function QtyStepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="whitespace-nowrap text-sm font-medium text-zinc-700">{label}</span>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} className="grid size-8 place-items-center rounded-full bg-zinc-100" aria-label={`減少${label}`}>
          <Minus className="size-4" />
        </button>
        <span className="w-8 text-center text-sm font-bold">{value}</span>
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} className="grid size-8 place-items-center rounded-full bg-zinc-100" aria-label={`增加${label}`}>
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

function useStoredOrderId(fleet: Fleet) {
  const key = lastOrderKey(fleet);
  return useSyncExternalStore(
    () => () => {},
    () => window.localStorage.getItem(key) || null,
    () => null,
  );
}

function resolvePlace(text: string, fleet: Fleet, addresses: SavedAddress[]): GeoPlace {
  const address = text.trim();
  if (!address) return emptyPlace;
  const mark = fleet.landmarks.find((item) => item.name === address);
  if (mark) return { address: mark.name, lat: mark.lat, lng: mark.lng };
  const saved = addresses.find((item) => item.address === address || item.label === address);
  if (saved) return { address: saved.address, lat: saved.lat ?? null, lng: saved.lng ?? null };
  return { address, lat: null, lng: null };
}

export function BookingApp({ defaultFleetCode = DEFAULT_FLEET_CODE }: { defaultFleetCode?: string }) {
  const { fleet, unknownCode, params } = useFleet(defaultFleetCode);
  return <BookingView key={fleet.code} fleet={fleet} unknownCode={unknownCode} fromLine={params.get("src") === "line"} />;
}

function BookingView({ fleet, unknownCode, fromLine }: { fleet: Fleet; unknownCode: string | null; fromLine: boolean }) {
  const { schema, error: schemaError } = useSchema();
  const line = useLineUser();
  const viaLine = fromLine || line.inClient || Boolean(line.profile);

  const [pickup, setPickup] = useState<GeoPlace>(emptyPlace);
  const [dropoff, setDropoff] = useState<GeoPlace>(emptyPlace);
  const [note, setNote] = useState("");
  const [needs, setNeeds] = useState<string[]>([]);
  const [carType, setCarType] = useState<(typeof CAR_TYPES)[number]>("一般轎車");
  const [carCount, setCarCount] = useState(1);
  const [largeBags, setLargeBags] = useState(1);
  const [smallBags, setSmallBags] = useState(0);
  const [paymentType, setPaymentType] = useState<PaymentType>("cash");
  const [rideWhen, setRideWhen] = useState<"now" | "later">("now");
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleValue);
  const [priority, setPriority] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [locating, setLocating] = useState(false);
  const [locateHint, setLocateHint] = useState<string | null>(null);
  const [tab, setTab] = useState<"book" | "addresses" | "history" | "settings">("book");
  const [picker, setPicker] = useState<"pickup" | "dropoff" | null>(null);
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
  const tripEnded = Boolean(current && (current.status === "picked_up" || current.status === "completed"));

  const bookingClosed = schema != null && !fleetCanUseData(fleet, schema);
  const bothChosen = Boolean(pickup.address.trim() && dropoff.address.trim());
  const autoKm = hasPoint(pickup) && hasPoint(dropoff) && pickup.address !== dropoff.address ? pointDistanceKm(pickup, dropoff) : null;
  const distanceKm = manualKm ?? autoKm ?? DEFAULT_KM;
  const estimate = quoteTrip(fleet.fare, distanceKm, pricedAt);
  const quotedFare = estimate.fare + (priority ? PRIORITY_FEE : 0);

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

  function applyPlace(target: "pickup" | "dropoff", place: GeoPlace) {
    if (target === "pickup") setPickup(place);
    else setDropoff(place);
    setManualKm(null);
    if (target === "pickup") setLocateHint(null);
  }

  function locatePickup() {
    if (!navigator.geolocation) {
      setLocateHint("這支手機無法定位。仍可手動輸入、搜尋，或點選花蓮快捷地標。");
      return;
    }
    setLocating(true);
    setLocateHint(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        void reversePlace(lat, lng)
          .then((hit) => {
            applyPlace("pickup", hit);
            setPicker("pickup");
          })
          .catch(() => {
            applyPlace("pickup", { address: pickup.address.trim() || `目前位置 ${lat.toFixed(5)}, ${lng.toFixed(5)}`, lat, lng });
            setLocateHint("已取得座標，但地址反查失敗。仍可手動輸入、搜尋，或點選花蓮快捷地標。");
            setPicker("pickup");
          })
          .finally(() => setLocating(false));
      },
      (error) => {
        setLocating(false);
        if (error.code === error.PERMISSION_DENIED) {
          setLocateHint("定位被拒絕。仍可手動輸入、搜尋，或點選花蓮快捷地標。");
        } else if (error.code === error.TIMEOUT) {
          setLocateHint("定位逾時。仍可手動輸入、搜尋，或點選花蓮快捷地標。");
        } else {
          setLocateHint("目前無法取得定位。仍可手動輸入、搜尋，或點選花蓮快捷地標。");
        }
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    if (!pickup.address.trim() || !dropoff.address.trim()) return setFormError("請先選好上車點與下車點。");
    if (pickup.address.trim() === dropoff.address.trim()) return setFormError("上車與下車地點不能相同。");
    if (rideWhen === "later") {
      const when = new Date(scheduleAt);
      if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60 * 1000) return setFormError("請選擇現在之後的預約時間。");
    }
    if (!schema) return setFormError(schemaError ?? "正在連線資料庫，請稍候再送出。");

    setSubmitting(true);
    try {
      const order = await createOrder(fleet, schema, {
        pickup: pickup.address.trim(),
        dropoff: dropoff.address.trim(),
        estimatedFare: quotedFare,
        distanceKm,
        note: mergeOrderNote(
          [
            ...(rideWhen === "later" ? [`預約用車 ${formatScheduleLabel(scheduleAt)}`] : []),
            ...(priority ? ["【優先叫車】"] : []),
            `${carType} ${carCount}台`,
            ...(needs.includes("行李") ? [`行李: 大${largeBags} 小${smallBags}`] : []),
            ...needs.filter((tag) => tag !== "行李"),
          ],
          note,
        ),
        paymentType,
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
      if (hasPoint(pickup)) {
        window.localStorage.setItem(pickupPointKey(order.id), JSON.stringify({ lat: pickup.lat, lng: pickup.lng }));
      }
      setCreated(order);
      setOverrideId(String(order.id));
      setPickup(emptyPlace);
      setDropoff(emptyPlace);
      setNote(profile.defaultNote);
      setNeeds([]);
      setCarType("一般轎車");
      setCarCount(1);
      setLargeBags(1);
      setSmallBags(0);
      setPaymentType("cash");
      setRideWhen("now");
      setPriority(false);
      setStep(1);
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
    setPickup(emptyPlace);
    setDropoff(emptyPlace);
    setNote(profile.defaultNote);
    setNeeds([]);
    setCarType("一般轎車");
    setCarCount(1);
    setLargeBags(1);
    setSmallBags(0);
    setPaymentType("cash");
    setRideWhen("now");
    setPriority(false);
    setManualKm(null);
    setStep(1);
    setTab("book");
  }

  useEffect(() => {
    if (!tripEnded) return;
    const timer = window.setTimeout(() => startNewBooking(), 3000);
    return () => window.clearTimeout(timer);
    // Reset only when the tracked trip first becomes picked up or completed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripEnded, current?.id]);

  return (
    <div className={`min-h-screen bg-[#f4f1ea] ${tab === "book" && !current ? "pb-56" : "pb-56"}`}>
      <header className={`bg-[#1c1915] px-4 text-white ${tab === "book" && !current ? "pt-2 pb-2" : "pt-5 pb-8"}`}>
        <div className="mx-auto flex max-w-md items-center gap-3">
          <span className={`grid place-items-center rounded-2xl ${tab === "book" && !current ? "size-8" : "size-10"}`} style={{ backgroundColor: fleet.brandColor }}>
            <CarTaxiFront className={`${tab === "book" && !current ? "size-4" : "size-5"} text-zinc-950`} />
          </span>
          <div className="flex-1">
            <h1 className="text-lg font-bold">{fleet.name}</h1>
            {tab === "book" && !current ? null : <p className="text-sm text-zinc-300">{fleet.tagline}</p>}
          </div>
        </div>
        <div className={`mx-auto max-w-md ${tab === "book" && !current ? "mt-2" : "mt-3"}`}>
          <RoleSwitch />
        </div>
      </header>

      <main className={`mx-auto max-w-md space-y-3 px-4 ${tab === "book" && !current ? "mt-2" : "-mt-5"}`}>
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
              setPickup(resolvePlace(order.pickup, fleet, addresses));
              setDropoff(resolvePlace(order.dropoff === "未填下車地點" ? "" : order.dropoff, fleet, addresses));
              setManualKm(null);
              setStep(1);
              setTab("book");
            }}
          />
        ) : tab === "addresses" ? (
          <PassengerAddresses fleet={fleet} passengerKey={pKey} addresses={addresses} onAddresses={setAddresses} />
        ) : tab === "settings" ? (
          <PassengerSettings
            fleet={fleet}
            passengerKey={pKey}
            profile={profile}
            onProfile={(next) => {
              setProfile(next);
              setNote((current) => current || next.defaultNote);
            }}
          />
        ) : tripEnded ? (
          <section className="space-y-3 rounded-3xl bg-white p-5 shadow-sm">
            <p className="rounded-2xl bg-emerald-500 px-4 py-4 text-center text-base font-bold text-white">
              您已上車，祝您旅途愉快！（訂單已存入叫車紀錄）
            </p>
            <button type="button" onClick={startNewBooking} className="h-12 w-full rounded-2xl bg-zinc-900 font-semibold text-white">
              立即返回叫車
            </button>
          </section>
        ) : current ? (
          <TrackingCard order={current} fleet={fleet} schema={schema} addresses={addresses} onNew={startNewBooking} />
        ) : !line.ready ? (
          <div className="rounded-3xl bg-white shadow-sm">
            <Loading label="正在連接 LINE…" />
          </div>
        ) : trackingLoading ? (
          <div className="rounded-3xl bg-white shadow-sm">
            <Loading label="正在讀取你的訂單…" />
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              if (step === 1) {
                event.preventDefault();
                if (!bothChosen) {
                  setFormError("請先選好上車點與下車點。");
                  return;
                }
                setFormError(null);
                setStep(2);
                return;
              }
              void handleSubmit(event);
            }}
            className="space-y-2"
          >
            {step === 1 ? (
              <>
                <div className="grid grid-cols-2 gap-2 rounded-2xl bg-white p-1 shadow-sm">
                  {(
                    [
                      ["now", "立即用車"],
                      ["later", "預約用車"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setRideWhen(key);
                        if (key === "later") setScheduleAt((current) => current || defaultScheduleValue());
                      }}
                      className={`h-10 whitespace-nowrap rounded-xl text-sm font-bold ${rideWhen === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {rideWhen === "later" ? (
                  <input type="datetime-local" className="input h-10" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} aria-label="預約上車時間" />
                ) : null}
                <section className="space-y-2 rounded-2xl bg-white p-2.5 shadow-sm">
                  <PlaceField
                    compact
                    label="上車地點"
                    tone="pickup"
                    place={pickup}
                    addresses={addresses}
                    landmarks={fleet.landmarks.map((mark) => mark.name)}
                    onChange={(address) => {
                      setPickup(resolvePlace(address, fleet, addresses));
                      setManualKm(null);
                    }}
                    onPickSaved={(item) => applyPlace("pickup", { address: item.address, lat: item.lat ?? null, lng: item.lng ?? null })}
                    onPickLandmark={(name) => applyPlace("pickup", resolvePlace(name, fleet, addresses))}
                    onOpenMap={() => setPicker("pickup")}
                    onLocate={locatePickup}
                    locating={locating}
                    locateHint={locateHint}
                  />
                  <PlaceField
                    compact
                    label="下車地點"
                    tone="dropoff"
                    place={dropoff}
                    addresses={addresses}
                    landmarks={fleet.landmarks.map((mark) => mark.name)}
                    onChange={(address) => {
                      setDropoff(resolvePlace(address, fleet, addresses));
                      setManualKm(null);
                    }}
                    onPickSaved={(item) => applyPlace("dropoff", { address: item.address, lat: item.lat ?? null, lng: item.lng ?? null })}
                    onPickLandmark={(name) => applyPlace("dropoff", resolvePlace(name, fleet, addresses))}
                    onOpenMap={() => setPicker("dropoff")}
                  />
                </section>

                {bothChosen ? (
                  <section className="rounded-2xl bg-zinc-900 px-3 py-2 text-white shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs text-amber-200">約 {distanceKm.toFixed(1)} 公里 · {estimate.rateLabel}</p>
                        <p className="text-lg font-bold text-amber-300">預估 {formatCurrency(estimate.fare)}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => adjustKm(-0.5)} className="grid size-9 place-items-center rounded-full bg-white/10" aria-label="減少里程">
                          <Minus className="size-4" />
                        </button>
                        <span className="w-12 text-center text-sm">{distanceKm.toFixed(1)}</span>
                        <button type="button" onClick={() => adjustKm(0.5)} className="grid size-9 place-items-center rounded-full bg-white/10" aria-label="增加里程">
                          <Plus className="size-4" />
                        </button>
                      </div>
                    </div>
                    <p className="whitespace-nowrap text-[11px] text-zinc-400">預估僅供參考，實際以跳表為準。</p>
                  </section>
                ) : (
                  <p className="whitespace-nowrap rounded-2xl bg-white px-3 py-2 text-sm text-zinc-500 shadow-sm">選好上下車點後會自動試算車資</p>
                )}
              </>
            ) : (
              <>
                <button type="button" onClick={() => setStep(1)} className="h-11 w-full whitespace-nowrap rounded-2xl bg-white text-sm font-semibold text-zinc-800 shadow-sm">
                  返回修改地址
                </button>
                <div className="rounded-2xl bg-zinc-900 px-3 py-3 text-white shadow-sm">
                  <p className="truncate text-sm font-semibold">
                    {pickup.address} → {dropoff.address}
                  </p>
                  <p className="mt-1 text-xs text-amber-200">
                    {rideWhen === "later" ? `預約 ${formatScheduleLabel(scheduleAt)} · ` : "立即用車 · "}
                    約 {distanceKm.toFixed(1)} 公里 · 預估 {formatCurrency(quotedFare)}
                  </p>
                </div>
                <section className="rounded-2xl bg-white p-3 shadow-sm">
                  <p className="mb-2 text-sm font-medium text-zinc-600">車型</p>
                  <div className="flex gap-1.5 overflow-x-auto">
                    {CAR_TYPES.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setCarType(item)}
                        className={`h-10 shrink-0 whitespace-nowrap rounded-full px-3 text-sm font-semibold ${carType === item ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2">
                    <QtyStepper label="車輛數" value={carCount} min={1} max={5} onChange={setCarCount} />
                  </div>
                </section>
                <section className="rounded-2xl bg-white p-3 shadow-sm">
                  <p className="mb-2 text-sm font-medium text-zinc-600">服務需求（可複選）</p>
                  <div className="flex flex-wrap gap-1.5">
                    {SERVICE_TAGS.map((tag) => {
                      const on = needs.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            setNeeds((current) => (on ? current.filter((item) => item !== tag) : [...current, tag]));
                            if (tag === "行李" && !on) {
                              setLargeBags((count) => count || 1);
                            }
                          }}
                          className={`h-9 whitespace-nowrap rounded-full px-3 text-sm font-semibold ${on ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                  {needs.includes("行李") ? (
                    <div className="mt-2 space-y-1.5 rounded-xl bg-zinc-50 p-2">
                      <QtyStepper label="大件行李" value={largeBags} min={0} max={9} onChange={setLargeBags} />
                      <QtyStepper label="小件行李" value={smallBags} min={0} max={9} onChange={setSmallBags} />
                    </div>
                  ) : null}
                </section>
                <section className="rounded-2xl bg-white p-3 shadow-sm">
                  <p className="mb-2 text-sm font-medium text-zinc-600">支付方式</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {PAYMENTS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setPaymentType(item.id)}
                        className={`h-11 whitespace-nowrap rounded-xl px-1 text-[11px] font-semibold ${paymentType === item.id ? "bg-amber-400 text-zinc-950" : "bg-zinc-100 text-zinc-700"}`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </section>
                <button
                  type="button"
                  onClick={() => setPriority((current) => !current)}
                  className={`flex h-12 w-full items-center justify-between rounded-2xl px-4 text-sm font-bold ${priority ? "bg-amber-400 text-zinc-950" : "bg-white text-zinc-800 shadow-sm"}`}
                >
                  <span className="whitespace-nowrap">優先叫車（+NT$ 50）</span>
                  <span className="whitespace-nowrap">{priority ? "已加價" : "未勾選"}</span>
                </button>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="備註（選填）" className="input" />
              </>
            )}

            {formError ? <ErrorBox message={formError} /> : null}

            <div className="fixed inset-x-0 bottom-[4.5rem] z-10 border-t border-zinc-200 bg-white/95 px-4 pt-2 pb-2 backdrop-blur">
              <button
                type="submit"
                disabled={submitting || bookingClosed || (step === 1 && !bothChosen)}
                className="mx-auto flex h-14 w-full max-w-md items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-amber-400 px-2 text-sm font-bold text-zinc-950 shadow-lg shadow-amber-500/30 active:scale-[0.99] disabled:opacity-60"
              >
                {submitting ? <LoaderCircle className="size-5 animate-spin" /> : <Navigation className="size-5" />}
                {step === 1 ? (bothChosen ? "下一步：選擇服務與付款" : "請先選好上車點與下車點") : submitting ? "送出中…" : `確認叫車 · ${formatCurrency(quotedFare)}`}
              </button>
            </div>
          </form>
        )}
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200 bg-white px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          {(
            [
              ["book", "叫車", "我要叫車"],
              ["addresses", "地址", "常用地址"],
              ["history", "紀錄", "叫車紀錄"],
              ["settings", "設定", "設定"],
            ] as const
          ).map(([key, label, name]) => (
            <button
              key={key}
              type="button"
              aria-label={name}
              onClick={() => setTab(key)}
              className={`h-12 whitespace-nowrap rounded-xl text-sm font-semibold ${tab === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>
      {picker ? (
        <PlacePicker
          title={picker === "pickup" ? "選擇上車點" : "選擇下車點"}
          landmarks={fleet.landmarks}
          initial={picker === "pickup" ? pickup : dropoff}
          onClose={() => setPicker(null)}
          onConfirm={(place) => {
            applyPlace(picker, place);
            setPicker(null);
          }}
        />
      ) : null}
    </div>
  );
}

function Field({ icon, label, children, compact }: { icon: ReactNode; label: string; children: ReactNode; compact?: boolean }) {
  return (
    <label className="block">
      <span className={`${compact ? "mb-1" : "mb-1.5"} flex items-center gap-1.5 text-sm font-medium text-zinc-600`}>
        <span className="text-zinc-400">{icon}</span>
        {label}
      </span>
      {children}
    </label>
  );
}

function PlaceField({
  label,
  tone,
  place,
  addresses,
  landmarks,
  onChange,
  onPickSaved,
  onPickLandmark,
  onOpenMap,
  onLocate,
  locating,
  locateHint,
  compact,
}: {
  label: string;
  tone: "pickup" | "dropoff";
  place: GeoPlace;
  addresses: SavedAddress[];
  landmarks: string[];
  onChange: (value: string) => void;
  onPickSaved: (item: SavedAddress) => void;
  onPickLandmark: (value: string) => void;
  onOpenMap: () => void;
  onLocate?: () => void;
  locating?: boolean;
  locateHint?: string | null;
  compact?: boolean;
}) {
  const dot = tone === "pickup" ? "text-emerald-600" : "text-rose-600";
  return (
    <div>
      <Field compact={compact} icon={<MapPin className={`size-5 ${dot}`} />} label={label}>
        <div className="flex gap-2">
          <input value={place.address} onChange={(e) => onChange(e.target.value)} placeholder="輸入地址，或用地圖／地標選擇" className={`input ${compact ? "h-10" : ""}`} />
          {onLocate ? (
            <button
              type="button"
              onClick={onLocate}
              disabled={locating}
              className={`flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-60 ${compact ? "h-10" : "h-12"}`}
            >
              {locating ? <LoaderCircle className="size-4 animate-spin" /> : <Crosshair className="size-4" />}
              定位
            </button>
          ) : null}
        </div>
      </Field>
      {locateHint ? <p className="mt-1 rounded-xl bg-amber-50 px-2 py-1 text-xs text-amber-950">{locateHint}</p> : null}
      <button type="button" onClick={onOpenMap} className={`mt-1 w-full whitespace-nowrap rounded-xl bg-sky-50 text-sm font-semibold text-sky-900 ${compact ? "h-8" : "h-11"}`}>
        地圖搜尋或點選{label}
      </button>
      {!compact && place.address && !hasPoint(place) ? (
        <p className="mt-2 text-xs text-amber-800">這個地址還沒有座標。可改用地圖選點，或稍後用公里數微調。</p>
      ) : null}
      {!compact && place.lat != null && place.lng != null ? (
        <p className="mt-2 text-xs text-zinc-400">
          座標 {place.lat.toFixed(5)}, {place.lng.toFixed(5)}
        </p>
      ) : null}
      <div className={`mt-1 flex gap-1.5 ${compact ? "overflow-x-auto pb-0.5" : "flex-wrap"}`}>
        {addresses.map((item) => (
          <button key={`${tone}-${item.id}`} type="button" onClick={() => onPickSaved(item)} className={`shrink-0 rounded-full bg-amber-50 text-amber-950 ${compact ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm"}`}>
            {item.label}
          </button>
        ))}
        {landmarks.map((mark) => (
          <button
            key={mark}
            type="button"
            onClick={() => onPickLandmark(mark)}
            className={`shrink-0 rounded-full ring-1 transition ${compact ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm"} ${
              place.address === mark ? "bg-zinc-900 text-white ring-zinc-900" : "bg-zinc-50 text-zinc-700 ring-zinc-200 active:bg-zinc-100"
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
  if (status === "pending") return "正在搜尋附近司機…";
  if (status === "accepted") return "司機已接單。請用下方電話或 LINE 聯絡司機。";
  if (status === "picked_up") return "已上車，行程進行中。";
  if (status === "completed") return "行程已完成。";
  return "這張訂單已取消，如仍需用車請重新叫車。";
}

function readCachedPickup(id: string | number) {
  try {
    const raw = window.localStorage.getItem(pickupPointKey(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lat?: number; lng?: number };
    if (typeof parsed.lat === "number" && typeof parsed.lng === "number") return { lat: parsed.lat, lng: parsed.lng };
  } catch {
    // ignore broken cache
  }
  return null;
}

function etaMinutesFromKm(km: number) {
  return Math.max(1, Math.round((km / 25) * 60));
}

const STEPS: { status: OrderStatus; label: string }[] = [
  { status: "pending", label: "搜尋司機中" },
  { status: "accepted", label: "司機已接單，前往中" },
  { status: "picked_up", label: "已上車，行程中" },
  { status: "completed", label: "行程完成" },
];

function CompactMeterFare({ quote, amount }: { quote: FareQuote | null; amount: number | null }) {
  const included = quote ? (quote.includedMeters >= 1000 ? "1km 內" : `${(quote.includedMeters / 1000).toFixed(1)}km 內`) : "";
  return (
    <div>
      <p className="whitespace-nowrap text-sm font-semibold text-zinc-800">{quote?.rateLabel ?? "跳表費率"}</p>
      <p className="mt-1 whitespace-nowrap text-lg font-bold text-zinc-950">預估跳表車資 {formatCurrency(amount)}</p>
      {quote ? (
        <div className="mt-1 space-y-0.5 text-sm text-zinc-600">
          <p className="whitespace-nowrap">起程 {quote.baseFare} 元｜{included}</p>
          <p className="whitespace-nowrap">
            {quote.distanceJumps === 0 ? "續程 0 元" : `續程 ${quote.distanceJumps} 跳 × 5 元 = ${quote.distanceJumps * 5} 元`}
          </p>
          {quote.waitingJumps > 0 ? (
            <p className="whitespace-nowrap">延滯 {quote.waitingJumps} 跳 × 5 元 = {quote.waitingJumps * 5} 元</p>
          ) : null}
          {quote.holidaySurcharge > 0 ? <p className="whitespace-nowrap">春節 +{quote.holidaySurcharge} 元</p> : null}
        </div>
      ) : null}
      <p className="mt-1 whitespace-nowrap text-xs text-zinc-500">預估值僅供參考，實際以跳表為準。</p>
    </div>
  );
}

function tripShareText(order: Order, driverName: string, plate: string) {
  return [
    "仟合計程車行程",
    `上車：${order.pickup}`,
    order.dropoff ? `下車：${order.dropoff}` : "",
    driverName ? `司機：${driverName}` : "司機：尚未派車",
    plate ? `車牌：${plate}` : "",
    order.etaMinutes ? `預計抵達：${order.etaMinutes} 分鐘` : "",
    order.note ? `備註：${order.note}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function TrackingCard({
  order,
  fleet,
  schema,
  addresses,
  onNew,
}: {
  order: Order;
  fleet: Fleet;
  schema: OrdersSchema | null;
  addresses: SavedAddress[];
  onNew: () => void;
}) {
  const currentIndex = STEPS.findIndex((step) => step.status === order.status);
  const driver = matchDriver(fleet, order.driverName);
  const done = order.status === "completed" || order.status === "cancelled";
  const showDriver = driver && order.status !== "pending" && order.status !== "cancelled";
  const line = lineHref(driver?.lineId);
  const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;
  const [copied, setCopied] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<(typeof CANCEL_REASONS)[number]>("行程變更");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [pickupPoint, setPickupPoint] = useState<{ lat: number; lng: number } | null>(null);
  const contactHref = driver?.phone ? `tel:${driver.phone}` : line;
  const canCancel = order.status === "pending" || order.status === "accepted";
  const showLiveMap = order.status === "accepted" || order.status === "picked_up";
  const driverPoint = order.driverLat != null && order.driverLng != null ? { lat: order.driverLat, lng: order.driverLng } : null;
  const driverKm = pickupPoint && driverPoint ? pointDistanceKm(driverPoint, pickupPoint) : null;
  const liveEta = driverKm != null ? etaMinutesFromKm(driverKm) : order.etaMinutes;

  useEffect(() => {
    const cached = readCachedPickup(order.id);
    if (cached) {
      setPickupPoint(cached);
      return;
    }
    const landmark = placePoint(order.pickup, fleet.landmarks);
    if (landmark) {
      setPickupPoint({ lat: landmark.lat, lng: landmark.lng });
      return;
    }
    const saved = addresses.find((item) => item.address === order.pickup || item.label === order.pickup);
    if (saved?.lat != null && saved.lng != null) {
      setPickupPoint({ lat: saved.lat, lng: saved.lng });
      return;
    }
    let active = true;
    void searchPlaces(order.pickup)
      .then((hits) => {
        if (active && hits[0]) setPickupPoint({ lat: hits[0].lat, lng: hits[0].lng });
      })
      .catch(() => {
        if (active) setPickupPoint(null);
      });
    return () => {
      active = false;
    };
  }, [order.id, order.pickup, fleet.landmarks, addresses]);

  async function confirmCancel() {
    if (!schema) {
      setCancelError("正在連線資料庫，請稍候再取消。");
      return;
    }
    setCancelBusy(true);
    setCancelError(null);
    try {
      await updateOrder(order, schema, { status: "cancelled", cancelReason });
      setCancelOpen(false);
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : String(err));
    } finally {
      setCancelBusy(false);
    }
  }

  async function copyTrip() {
    const text = tripShareText(order, driver?.name ?? "", driver?.plate ?? "");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
  }

  return (
    <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="whitespace-nowrap text-sm text-zinc-500">訂單 #{String(order.id).slice(0, 8)} · {formatTime(order.createdAt)}</p>
          <h2 className="mt-1 truncate text-lg font-bold">{order.pickup}{order.dropoff ? ` → ${order.dropoff}` : ""}</h2>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {order.lineDisplayName ? <p className="text-sm text-zinc-600">乘客 {order.lineDisplayName}（LINE）</p> : null}
      {order.status === "pending" ? (
        <p className="flex items-center justify-center gap-2 rounded-2xl bg-amber-50 px-3 py-3 text-sm font-semibold text-amber-950">
          <LoaderCircle className="size-4 animate-spin" />
          <span className="size-2 animate-pulse rounded-full bg-amber-500" />
          <span className="whitespace-nowrap">正在搜尋附近司機…</span>
        </p>
      ) : (
        <p className={`rounded-2xl p-3 text-sm ${order.status === "accepted" ? "bg-sky-50 font-medium text-sky-950" : "bg-amber-50 text-amber-950"}`}>
          {orderStatusHint(order.status)}
        </p>
      )}
      {order.status === "cancelled" && order.cancelReason ? (
        <p className="text-sm text-zinc-500">取消原因：{order.cancelReason}</p>
      ) : null}

      {order.status === "accepted" && order.arrivedAt ? (
        <p className="rounded-2xl bg-emerald-500 px-4 py-3 text-center text-base font-bold text-white">司機已抵達上車點，請準備上車</p>
      ) : null}

      {showLiveMap ? (
        <div className="space-y-2">
          <DriverTrackMap
            pickupLat={pickupPoint?.lat ?? null}
            pickupLng={pickupPoint?.lng ?? null}
            driverLat={order.driverLat}
            driverLng={order.driverLng}
          />
          <p className="text-xs text-zinc-500">綠點是上車點，小車是司機目前位置。位置約每 5 秒更新。</p>
          {order.status === "accepted" && !order.arrivedAt ? (
            <p className="rounded-2xl bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-950">
              {driverKm != null
                ? `司機距離您約 ${driverKm.toFixed(1)} 公里 · 預計 ${liveEta} 分鐘後到達`
                : schema && (!schema.has.driver_lat || !schema.has.driver_lng)
                  ? "資料庫尚未擴充司機位置欄位，暫時無法顯示即時距離。"
                  : "正在取得司機位置…"}
            </p>
          ) : null}
        </div>
      ) : null}

      {order.status === "cancelled" ? null : (
        <ol className="space-y-2">
          {STEPS.map((step, index) => {
            const reached = index <= currentIndex;
            return (
              <li key={step.status} className="flex items-center gap-2">
                <span
                  className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold ${
                    reached ? "bg-emerald-500 text-white" : "bg-zinc-100 text-zinc-400"
                  } ${index === currentIndex && !done ? "ring-4 ring-emerald-100" : ""}`}
                >
                  {reached ? <Check className="size-3.5" /> : index + 1}
                </span>
                <span className={`whitespace-nowrap text-sm ${reached ? "font-medium text-zinc-900" : "text-zinc-400"}`}>{step.label}</span>
              </li>
            );
          })}
        </ol>
      )}

      {showDriver ? (
        <div className="space-y-3 rounded-3xl bg-zinc-950 p-5 text-white">
          <p className="text-sm text-amber-200">司機資訊</p>
          <p className="text-3xl font-bold leading-tight">{driver.name}</p>
          <p className="text-2xl font-bold tracking-wide text-amber-300">{driver.plate || "車牌未填"}</p>
          <p className="text-sm text-zinc-300">車輛 {driver.vehicle || "未填車型／顏色"}</p>
          {order.status === "accepted" ? (
            <p className="rounded-2xl bg-amber-400 px-4 py-3 text-lg font-bold text-zinc-950">
              {order.arrivedAt
                ? "司機已抵達上車點"
                : liveEta
                  ? `預計 ${liveEta} 分鐘後到達`
                  : "已接單，抵達時間待司機回報"}
            </p>
          ) : null}
          {contactHref ? (
            <a href={contactHref} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-sky-500 text-lg font-bold text-white">
              <Phone className="size-5" />
              聯絡司機
            </a>
          ) : (
            <p className="rounded-2xl bg-white/10 px-4 py-3 text-sm">司機尚未留下電話或 LINE</p>
          )}
          {line && driver.phone ? (
            <a href={line} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#06c755] font-semibold text-white">
              <MessageCircle className="size-4" />
              用 LINE 聯絡
            </a>
          ) : null}
          <button type="button" onClick={() => void copyTrip()} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-lg font-bold text-zinc-950">
            <Copy className="size-5" />
            {copied ? "已複製，可貼到 LINE" : "複製行程資訊"}
          </button>
        </div>
      ) : null}

      {order.status === "completed" && order.fare != null ? (
        <div className="flex justify-between rounded-2xl bg-zinc-50 p-3 text-sm">
          <span className="text-zinc-500">實收車資</span>
          <span className="font-semibold">{formatCurrency(order.fare)}</span>
        </div>
      ) : (
        <div className="rounded-2xl bg-zinc-50 p-3">
          <CompactMeterFare quote={quote} amount={order.estimatedFare ?? quote?.fare ?? null} />
        </div>
      )}

      {!done ? <p className="text-center text-xs text-zinc-400">狀態會自動更新，不用重新整理</p> : null}

      {canCancel ? (
        cancelOpen ? (
          <div className="space-y-2 rounded-2xl bg-zinc-50 p-3">
            <p className="text-sm font-semibold">請選擇取消原因</p>
            <div className="grid grid-cols-3 gap-1.5">
              {CANCEL_REASONS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setCancelReason(reason)}
                  className={`h-11 whitespace-nowrap rounded-xl text-sm font-semibold ${cancelReason === reason ? "bg-zinc-900 text-white" : "bg-white text-zinc-700 ring-1 ring-zinc-200"}`}
                >
                  {reason}
                </button>
              ))}
            </div>
            {cancelError ? <ErrorBox message={cancelError} /> : null}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setCancelOpen(false)} className="h-12 rounded-2xl bg-white font-semibold text-zinc-700 ring-1 ring-zinc-200">
                返回
              </button>
              <button type="button" disabled={cancelBusy} onClick={() => void confirmCancel()} className="h-12 rounded-2xl bg-rose-600 font-semibold text-white disabled:opacity-60">
                {cancelBusy ? "取消中…" : "確認取消"}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setCancelOpen(true)} className="h-12 w-full whitespace-nowrap rounded-2xl bg-white font-semibold text-rose-700 ring-1 ring-rose-200">
            取消叫車
          </button>
        )
      ) : null}

      {order.status === "pending" ? null : (
        <button type="button" onClick={onNew} className="h-12 w-full whitespace-nowrap rounded-2xl bg-zinc-900 font-semibold text-white">
          {done ? "再叫一台車" : "叫另一台車"}
        </button>
      )}
    </section>
  );
}
