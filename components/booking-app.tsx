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
import { MeterFare } from "@/components/meter-fare";
import { hydratePassenger, PassengerAddresses, PassengerHistory, PassengerSettings } from "@/components/passenger-panel";
import { PlacePicker } from "@/components/place-picker";
import { RoleSwitch } from "@/components/role-switch";
import { ErrorBox, Loading, StatusBadge } from "@/components/ui";
import { fareRate, pointDistanceKm, quoteTrip } from "@/src/lib/fare";
import { DEFAULT_FLEET_CODE, lineHref, matchDriver, type Fleet } from "@/lib/fleets";
import { formatCurrency, formatTime } from "@/lib/format";
import { hasPoint, reversePlace, type GeoPlace } from "@/lib/geo";
import { createOrder, fleetCanUseData, type Order, type OrderStatus } from "@/lib/orders";
import { useFleet } from "@/lib/use-fleet";
import { useLineUser } from "@/lib/use-line";
import { passengerKey, rememberOrder, type PassengerProfile, type SavedAddress } from "@/lib/passenger";
import { useSchema, useTrackedOrder } from "@/lib/use-orders";

const DEFAULT_KM = 3;
const lastOrderKey = (fleet: Fleet) => `taxi:last-order:${fleet.code}`;
const emptyPlace: GeoPlace = { address: "", lat: null, lng: null };
const SERVICE_TAGS = ["大件行李", "寵物友善", "無障礙", "嬰兒推車", "安靜不聊天", "需要收據"] as const;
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
  { id: "senior_card", label: "敬老愛心卡" },
  { id: "card", label: "刷卡／行動支付" },
];

function mergeOrderNote(tags: string[], note: string) {
  return [...tags, note.trim()].filter(Boolean).join("；");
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
  const [paymentType, setPaymentType] = useState<PaymentType>("cash");
  const [rideWhen, setRideWhen] = useState<"now" | "later">("now");
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleValue);
  const [priority, setPriority] = useState(false);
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

    if (!pickup.address.trim()) return setFormError("請填寫上車地點。");
    if (dropoff.address.trim() && pickup.address.trim() === dropoff.address.trim()) return setFormError("上車與下車地點不能相同。");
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
          [...(rideWhen === "later" ? [`預約用車 ${formatScheduleLabel(scheduleAt)}`] : []), ...(priority ? ["【優先叫車】"] : []), ...needs],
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
      setCreated(order);
      setOverrideId(String(order.id));
      setPickup(emptyPlace);
      setDropoff(emptyPlace);
      setNote(profile.defaultNote);
      setNeeds([]);
      setPaymentType("cash");
      setRideWhen("now");
      setPriority(false);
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
    <div className="min-h-screen bg-[#f4f1ea] pb-56">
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
              setPickup(resolvePlace(order.pickup, fleet, addresses));
              setDropoff(resolvePlace(order.dropoff === "未填下車地點" ? "" : order.dropoff, fleet, addresses));
              setManualKm(null);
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
            <div className="grid grid-cols-2 gap-2 rounded-3xl bg-white p-2 shadow-sm">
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
                  className={`h-12 rounded-2xl text-base font-bold ${rideWhen === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {rideWhen === "later" ? (
              <section className="space-y-2 rounded-3xl bg-white p-4 shadow-sm">
                <p className="text-sm font-medium text-zinc-600">預約上車時間</p>
                <input type="datetime-local" className="input" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
                <p className="text-sm text-zinc-500">預設為 1 小時後，可再調整。預約時間會寫進行程備註。</p>
              </section>
            ) : null}
            <section className="space-y-4 rounded-3xl bg-white p-4 shadow-sm">
              <PlaceField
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
              <section className="rounded-3xl bg-zinc-900 p-4 text-white shadow-sm">
                <p className="text-sm text-amber-200">約 {distanceKm.toFixed(1)} 公里</p>
                <div className="mt-2">
                  <MeterFare
                    tone="dark"
                    quote={estimate}
                    amount={quotedFare}
                    note={
                      manualKm != null
                        ? "依你調整的里程試算"
                        : autoKm != null
                          ? "依上下車座標自動估算"
                          : "尚未取得完整座標，先以 3 公里試算，可用 ＋／－ 調整"
                    }
                  />
                  <div className="mt-3 flex items-center justify-center gap-3">
                    <button type="button" onClick={() => adjustKm(-0.5)} className="grid size-11 place-items-center rounded-full bg-white/10" aria-label="減少里程">
                      <Minus className="size-4" />
                    </button>
                    <span className="w-20 text-center text-sm">{distanceKm.toFixed(1)} 公里</span>
                    <button type="button" onClick={() => adjustKm(0.5)} className="grid size-11 place-items-center rounded-full bg-white/10" aria-label="增加里程">
                      <Plus className="size-4" />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPriority((current) => !current)}
                  className={`mt-3 flex h-14 w-full items-center justify-between rounded-2xl px-4 text-base font-bold ${priority ? "bg-amber-400 text-zinc-950" : "bg-white/10 text-white"}`}
                >
                  <span>優先叫車（+NT$ 50）</span>
                  <span>{priority ? "已加價" : "未勾選"}</span>
                </button>
                {priority ? <p className="mt-2 text-sm text-amber-200">已把 50 元加入預估總金額，備註會標示【優先叫車】。</p> : null}
              </section>
            ) : (
              <p className="rounded-2xl bg-white px-4 py-3 text-sm text-zinc-500 shadow-sm">選好上車點與下車點後，會自動算出距離與預估車資。</p>
            )}

            <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm">
              <p className="text-sm font-medium text-zinc-600">服務需求（可複選）</p>
              <div className="flex flex-wrap gap-2">
                {SERVICE_TAGS.map((tag) => {
                  const on = needs.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setNeeds((current) => (on ? current.filter((item) => item !== tag) : [...current, tag]))}
                      className={`h-11 rounded-full px-4 text-sm font-semibold ${on ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm">
              <p className="text-sm font-medium text-zinc-600">支付方式</p>
              <div className="grid gap-2">
                {PAYMENTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPaymentType(item.id)}
                    className={`h-12 rounded-2xl text-base font-semibold ${paymentType === item.id ? "bg-amber-400 text-zinc-950" : "bg-zinc-100 text-zinc-700"}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-3xl bg-white p-4 shadow-sm">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="備註（選填，例如：有行李）" className="input" />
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
              className={`h-12 rounded-xl text-sm font-semibold ${tab === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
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
}) {
  const dot = tone === "pickup" ? "text-emerald-600" : "text-rose-600";
  return (
    <div>
      <Field icon={<MapPin className={`size-5 ${dot}`} />} label={label}>
        <div className="flex gap-2">
          <input value={place.address} onChange={(e) => onChange(e.target.value)} placeholder="輸入地址，或用地圖／地標選擇" className="input" />
          {onLocate ? (
            <button
              type="button"
              onClick={onLocate}
              disabled={locating}
              className="flex h-12 shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {locating ? <LoaderCircle className="size-4 animate-spin" /> : <Crosshair className="size-4" />}
              定位
            </button>
          ) : null}
        </div>
      </Field>
      {locateHint ? <p className="mt-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-950">{locateHint}</p> : null}
      <button type="button" onClick={onOpenMap} className="mt-2 h-11 w-full rounded-xl bg-sky-50 text-sm font-semibold text-sky-900">
        地圖搜尋或點選{label}
      </button>
      {place.address && !hasPoint(place) ? (
        <p className="mt-2 text-xs text-amber-800">這個地址還沒有座標。可改用地圖選點，或稍後用公里數微調。</p>
      ) : null}
      {place.lat != null && place.lng != null ? (
        <p className="mt-2 text-xs text-zinc-400">
          座標 {place.lat.toFixed(5)}, {place.lng.toFixed(5)}
        </p>
      ) : null}
      {addresses.length ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {addresses.map((item) => (
            <button key={`${tone}-${item.id}`} type="button" onClick={() => onPickSaved(item)} className="rounded-full bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {landmarks.map((mark) => (
          <button
            key={mark}
            type="button"
            onClick={() => onPickLandmark(mark)}
            className={`shrink-0 rounded-full px-3 py-2 text-sm ring-1 transition ${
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

function TrackingCard({ order, fleet, onNew }: { order: Order; fleet: Fleet; onNew: () => void }) {
  const currentIndex = STEPS.findIndex((step) => step.status === order.status);
  const driver = matchDriver(fleet, order.driverName);
  const done = order.status === "completed" || order.status === "cancelled";
  const showDriver = driver && order.status !== "pending" && order.status !== "cancelled";
  const line = lineHref(driver?.lineId);
  const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;
  const [copied, setCopied] = useState(false);
  const contactHref = driver?.phone ? `tel:${driver.phone}` : line;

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

      {showDriver ? (
        <div className="space-y-3 rounded-3xl bg-zinc-950 p-5 text-white">
          <p className="text-sm text-amber-200">司機資訊</p>
          <p className="text-3xl font-bold leading-tight">{driver.name}</p>
          <p className="text-2xl font-bold tracking-wide text-amber-300">{driver.plate || "車牌未填"}</p>
          <p className="text-sm text-zinc-300">車輛 {driver.vehicle || "未填車型／顏色"}</p>
          {order.status === "accepted" ? (
            <p className="rounded-2xl bg-amber-400 px-4 py-3 text-lg font-bold text-zinc-950">
              {order.etaMinutes ? `預計 ${order.etaMinutes} 分鐘後到達` : "已接單，抵達時間待司機回報"}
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
          <MeterFare quote={quote} rateLabel={fareRate(fleet.fare, new Date(order.createdAt)).rateLabel} amount={order.estimatedFare ?? quote?.fare ?? null} />
        </div>
      )}

      {!done ? <p className="text-center text-xs text-zinc-400">狀態會自動更新，不用重新整理</p> : null}

      <button type="button" onClick={onNew} className="h-12 w-full rounded-2xl bg-zinc-900 font-semibold text-white">
        {done ? "再叫一台車" : "叫另一台車"}
      </button>
    </section>
  );
}
