"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  Bookmark,
  CarTaxiFront,
  Check,
  CircleHelp,
  Copy,
  Crosshair,
  Landmark as LandmarkIcon,
  LoaderCircle,
  Map,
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
import { DEFAULT_FLEET_CODE, lineHref, matchDriver, placePoint, type Fleet, type Landmark } from "@/lib/fleets";
import { formatCurrency, formatTime } from "@/lib/format";
import { hasPoint, reversePlace, searchPlaces, type GeoPlace } from "@/lib/geo";
import {
  carTypeShortLabel,
  displayPlaceName,
  encodeTripCoords,
  findLandmarkByAnyName,
  LANG_SWITCH,
  needLabel,
  passengerLangTag,
  paymentZh,
  usePassengerLang,
  type PassengerLang,
} from "@/lib/passenger-i18n";
import { createOrder, fleetCanUseData, updateOrder, type Order, type OrderStatus, type OrdersSchema } from "@/lib/orders";
import { useFleet } from "@/lib/use-fleet";
import { useLineUser } from "@/lib/use-line";
import { passengerKey, rememberOrder, type PassengerProfile, type SavedAddress } from "@/lib/passenger";
import { useSchema, useTrackedOrder } from "@/lib/use-orders";

const DEFAULT_KM = 3;
const lastOrderKey = (fleet: Fleet) => `taxi:last-order:${fleet.code}`;
const pickupPointKey = (id: string | number) => `taxi:pickup-point:${id}`;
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
const PAYMENTS: { id: PaymentType; key: string }[] = [
  { id: "cash", key: "cash" },
  { id: "senior_card", key: "senior" },
  { id: "card", key: "card" },
];
const CANCEL_REASON_KEYS = [
  { zh: "行程變更", key: "reasonChange" },
  { zh: "等太久", key: "reasonWait" },
  { zh: "輸入錯誤", key: "reasonWrong" },
] as const;

type TFn = (key: string, vars?: Record<string, string | number>) => string;

function statusLabel(status: OrderStatus, t: TFn) {
  if (status === "pending") return t("pendingBadge");
  if (status === "accepted") return t("acceptedBadge");
  if (status === "picked_up") return t("pickedBadge");
  if (status === "completed") return t("doneBadge");
  return t("cancelledBadge");
}

async function toDriverAddress(place: GeoPlace, fleet: Fleet) {
  const mark = findLandmarkByAnyName(place.address, fleet.landmarks);
  if (mark) return mark.name;
  if (hasPoint(place)) {
    const near = fleet.landmarks.find((item) => pointDistanceKm(place, item) <= 0.08);
    if (near) return near.name;
    try {
      const hit = await reversePlace(place.lat, place.lng, "zh-TW");
      return hit.address;
    } catch {
      return place.address.trim();
    }
  }
  try {
    const hits = await searchPlaces(place.address, "zh-TW");
    if (hits[0]) return hits[0].address;
  } catch {
    // keep the typed address if Chinese lookup fails
  }
  return place.address.trim();
}

function mergeOrderNote(parts: string[], note: string) {
  return [...parts, note.trim()].filter(Boolean).join("｜");
}

function QtyStepper({
  label,
  value,
  min,
  max,
  onChange,
  t,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  t: TFn;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="whitespace-nowrap text-sm font-medium text-zinc-700">{label}</span>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} className="grid size-8 place-items-center rounded-full bg-zinc-100" aria-label={t("decrease", { label })}>
          <Minus className="size-4" />
        </button>
        <span className="w-8 text-center text-sm font-bold">{value}</span>
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} className="grid size-8 place-items-center rounded-full bg-zinc-100" aria-label={t("increase", { label })}>
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

function LanguageSwitcher({ lang, onChange, compact }: { lang: PassengerLang; onChange: (lang: PassengerLang) => void; compact?: boolean }) {
  return (
    <div className="grid grid-cols-4 gap-1 rounded-2xl bg-white/10 p-1">
      {LANG_SWITCH.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={() => onChange(item.id)}
          className={`whitespace-nowrap rounded-xl text-xs font-semibold ${compact ? "h-8" : "h-10"} ${lang === item.id ? "bg-amber-400 text-zinc-950" : "text-white"}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function Sheet({ title, onClose, closeLabel, children }: { title: string; onClose: () => void; closeLabel: string; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-zinc-950/50 p-3">
      <div className="mx-auto w-full max-w-md space-y-3 rounded-3xl bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="whitespace-nowrap text-base font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="h-9 whitespace-nowrap px-2 text-sm text-zinc-500">
            {closeLabel}
          </button>
        </div>
        {children}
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
  const mark = findLandmarkByAnyName(address, fleet.landmarks);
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
  const { lang, setLang, t } = usePassengerLang();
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
  const [savedFor, setSavedFor] = useState<"pickup" | "dropoff" | null>(null);
  const [landmarkFor, setLandmarkFor] = useState<"pickup" | "dropoff" | null>(null);
  const [fareOpen, setFareOpen] = useState(false);
  const [luggageOpen, setLuggageOpen] = useState(false);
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
  const bookingLocked = tab === "book" && !current && !tripEnded && line.ready && !trackingLoading;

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
      setLocateHint(t("locateUnsupported"));
      return;
    }
    setLocating(true);
    setLocateHint(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        void reversePlace(lat, lng, lang)
          .then((hit) => {
            applyPlace("pickup", hit);
            setPicker("pickup");
          })
          .catch(() => {
            applyPlace("pickup", { address: pickup.address.trim() || t("currentLocation", { lat: lat.toFixed(5), lng: lng.toFixed(5) }), lat, lng });
            setLocateHint(t("locateReverseFail"));
            setPicker("pickup");
          })
          .finally(() => setLocating(false));
      },
      (error) => {
        setLocating(false);
        if (error.code === error.PERMISSION_DENIED) {
          setLocateHint(t("locateDenied"));
        } else if (error.code === error.TIMEOUT) {
          setLocateHint(t("locateTimeout"));
        } else {
          setLocateHint(t("locateFail"));
        }
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    if (!pickup.address.trim() || !dropoff.address.trim()) return setFormError(t("errPlaces"));
    if (pickup.address.trim() === dropoff.address.trim()) return setFormError(t("errSame"));
    if (rideWhen === "later") {
      const when = new Date(scheduleAt);
      if (Number.isNaN(when.getTime()) || when.getTime() < Date.now() - 60 * 1000) return setFormError(t("errSchedule"));
    }
    if (!schema) return setFormError(schemaError ?? t("errSchema"));

    setSubmitting(true);
    try {
      const pickupZh = await toDriverAddress(pickup, fleet);
      const dropoffZh = await toDriverAddress(dropoff, fleet);
      const langTag = passengerLangTag(lang);
      const order = await createOrder(fleet, schema, {
        pickup: pickupZh,
        dropoff: dropoffZh,
        estimatedFare: quotedFare,
        distanceKm,
        note: mergeOrderNote(
          [
            ...(langTag ? [langTag] : []),
            ...(rideWhen === "later" ? [`預約用車 ${formatScheduleLabel(scheduleAt)}`] : []),
            ...(priority ? ["【優先叫車】"] : []),
            `${carType} ${carCount}台`,
            `支付:${paymentZh(paymentType)}`,
            ...(needs.includes("行李") ? [`行李: 大${largeBags} 小${smallBags}`] : []),
            ...needs.filter((tag) => tag !== "行李"),
            encodeTripCoords(hasPoint(pickup) ? pickup : null, hasPoint(dropoff) ? dropoff : null),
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
    <div className={bookingLocked ? "flex h-[100dvh] flex-col overflow-hidden bg-[#f4f1ea]" : "min-h-screen bg-[#f4f1ea] pb-56"}>
      <header className={`shrink-0 bg-[#1c1915] text-white ${bookingLocked ? "px-3 pt-1.5 pb-1.5" : tab === "book" && !current ? "px-4 pt-2 pb-2" : "px-4 pt-5 pb-8"}`}>
        <div className="mx-auto flex max-w-md items-center gap-2">
          <span className={`grid place-items-center rounded-2xl ${bookingLocked || (tab === "book" && !current) ? "size-8" : "size-10"}`} style={{ backgroundColor: fleet.brandColor }}>
            <CarTaxiFront className={`${bookingLocked || (tab === "book" && !current) ? "size-4" : "size-5"} text-zinc-950`} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-bold whitespace-nowrap">{fleet.name}</h1>
            {bookingLocked || (tab === "book" && !current) ? null : <p className="text-sm text-zinc-300">{fleet.tagline}</p>}
          </div>
        </div>
        <div className={`mx-auto max-w-md ${bookingLocked ? "mt-1.5 space-y-1" : tab === "book" && !current ? "mt-2 space-y-2" : "mt-3 space-y-2"}`}>
          <LanguageSwitcher lang={lang} onChange={setLang} compact={bookingLocked} />
          <RoleSwitch compact={bookingLocked} />
        </div>
      </header>

      <main className={bookingLocked ? "mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col overflow-hidden px-3 py-1.5" : `mx-auto max-w-md space-y-3 px-4 ${tab === "book" && !current ? "mt-2" : "-mt-5"}`}>
        {unknownCode ? (
          <ErrorBox message={t("fleetMissing", { code: unknownCode, name: fleet.name })} />
        ) : null}
        {line.profile ? (
          <div className={`flex items-center gap-2 rounded-2xl bg-[#06c755] font-medium text-white shadow ${bookingLocked ? "px-3 py-1.5 text-xs" : "px-4 py-3 text-sm"}`}>
            <MessageCircle className={bookingLocked ? "size-4" : "size-5"} />
            <span className="truncate whitespace-nowrap">{t("lineLoggedIn", { name: line.profile.displayName })}</span>
          </div>
        ) : viaLine ? (
          <div className={`flex items-center gap-2 rounded-2xl bg-[#06c755] font-medium text-white shadow ${bookingLocked ? "px-3 py-1.5 text-xs" : "px-4 py-3 text-sm"}`}>
            <MessageCircle className={bookingLocked ? "size-4" : "size-5"} />
            <span className="truncate whitespace-nowrap">{t("lineQuick")}</span>
          </div>
        ) : null}
        {line.error ? <ErrorBox message={line.error} /> : null}
        {schemaError ? <ErrorBox message={schemaError} /> : null}
        {bookingClosed ? <ErrorBox message={t("bookingClosed", { name: fleet.name })} /> : null}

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
              {t("boarded")}
            </p>
            <button type="button" onClick={startNewBooking} className="h-12 w-full rounded-2xl bg-zinc-900 font-semibold text-white">
              {t("backToBook")}
            </button>
          </section>
        ) : current ? (
          <TrackingCard order={current} fleet={fleet} schema={schema} addresses={addresses} onNew={startNewBooking} lang={lang} t={t} />
        ) : !line.ready ? (
          <div className="rounded-3xl bg-white shadow-sm">
            <Loading label={t("connectingLine")} />
          </div>
        ) : trackingLoading ? (
          <div className="rounded-3xl bg-white shadow-sm">
            <Loading label={t("loadingOrder")} />
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              if (step === 1) {
                event.preventDefault();
                if (!bothChosen) {
                  setFormError(t("errPlaces"));
                  return;
                }
                setFormError(null);
                setStep(2);
                return;
              }
              void handleSubmit(event);
            }}
            className={bookingLocked ? "flex min-h-0 flex-1 flex-col" : "space-y-2"}
          >
            <div className={bookingLocked ? "min-h-0 flex-1 space-y-1.5 overflow-hidden" : "space-y-2"}>
            {step === 1 ? (
              <>
                <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-white p-1 shadow-sm">
                  {(
                    [
                      ["now", t("rideNow")],
                      ["later", t("rideLater")],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setRideWhen(key);
                        if (key === "later") setScheduleAt((current) => current || defaultScheduleValue());
                      }}
                      className={`h-9 whitespace-nowrap rounded-xl text-sm font-bold ${rideWhen === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {rideWhen === "later" ? (
                  <input type="datetime-local" className="input h-9" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} aria-label={t("scheduleTime")} />
                ) : null}
                <section className="space-y-1.5 rounded-2xl bg-white p-2 shadow-sm">
                  <PlaceField
                    compact
                    label={t("pickup")}
                    tone="pickup"
                    place={pickup}
                    addresses={addresses}
                    landmarks={fleet.landmarks}
                    lang={lang}
                    t={t}
                    onChange={(address) => {
                      setPickup(resolvePlace(address, fleet, addresses));
                      setManualKm(null);
                    }}
                    onPickSaved={(item) => applyPlace("pickup", { address: item.address, lat: item.lat ?? null, lng: item.lng ?? null })}
                    onPickLandmark={(name) => applyPlace("pickup", resolvePlace(name, fleet, addresses))}
                    onOpenMap={() => setPicker("pickup")}
                    onOpenSaved={() => setSavedFor("pickup")}
                    onOpenLandmarks={() => setLandmarkFor("pickup")}
                    onLocate={locatePickup}
                    locating={locating}
                    locateHint={locateHint}
                  />
                  <PlaceField
                    compact
                    label={t("dropoff")}
                    tone="dropoff"
                    place={dropoff}
                    addresses={addresses}
                    landmarks={fleet.landmarks}
                    lang={lang}
                    t={t}
                    onChange={(address) => {
                      setDropoff(resolvePlace(address, fleet, addresses));
                      setManualKm(null);
                    }}
                    onPickSaved={(item) => applyPlace("dropoff", { address: item.address, lat: item.lat ?? null, lng: item.lng ?? null })}
                    onPickLandmark={(name) => applyPlace("dropoff", resolvePlace(name, fleet, addresses))}
                    onOpenMap={() => setPicker("dropoff")}
                    onOpenSaved={() => setSavedFor("dropoff")}
                    onOpenLandmarks={() => setLandmarkFor("dropoff")}
                  />
                </section>

                {bothChosen ? (
                  <section className="rounded-2xl bg-zinc-900 px-3 py-2 text-white shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="whitespace-nowrap text-sm font-bold text-amber-300">
                        {t("aboutKm", { km: distanceKm.toFixed(1) })} ｜ {t("estimate", { fare: formatCurrency(estimate.fare) })}
                      </p>
                      <button type="button" onClick={() => setFareOpen(true)} className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10" aria-label={t("fareDetail")}>
                        <CircleHelp className="size-4" />
                      </button>
                    </div>
                    <div className="mt-1 flex items-center justify-end gap-1">
                      <button type="button" onClick={() => adjustKm(-0.5)} className="grid size-8 place-items-center rounded-full bg-white/10" aria-label={t("decreaseKm")}>
                        <Minus className="size-4" />
                      </button>
                      <span className="w-10 text-center text-sm whitespace-nowrap">{distanceKm.toFixed(1)}</span>
                      <button type="button" onClick={() => adjustKm(0.5)} className="grid size-8 place-items-center rounded-full bg-white/10" aria-label={t("increaseKm")}>
                        <Plus className="size-4" />
                      </button>
                    </div>
                  </section>
                ) : (
                  <p className="truncate whitespace-nowrap rounded-2xl bg-white px-3 py-2 text-sm text-zinc-500 shadow-sm">{t("fareHint")}</p>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setStep(1)} className="flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-xl bg-white px-2 text-sm font-semibold text-zinc-800 shadow-sm">
                    <ArrowLeft className="size-4" />
                    {t("back")}
                  </button>
                  <p className="min-w-0 flex-1 truncate whitespace-nowrap rounded-xl bg-zinc-900 px-2 py-2 text-xs font-semibold text-white">
                    {displayPlaceName(pickup.address, lang, fleet.landmarks)} → {displayPlaceName(dropoff.address, lang, fleet.landmarks)}｜{formatCurrency(quotedFare)}
                  </p>
                </div>
                <section className="rounded-2xl bg-white p-2 shadow-sm">
                  <div className="flex items-center gap-1.5">
                    {CAR_TYPES.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setCarType(item)}
                        className={`h-9 min-w-0 flex-1 whitespace-nowrap rounded-full px-1 text-xs font-semibold ${carType === item ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
                      >
                        {carTypeShortLabel(item, lang)}
                      </button>
                    ))}
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button type="button" onClick={() => setCarCount((count) => Math.max(1, count - 1))} className="grid size-8 place-items-center rounded-full bg-zinc-100" aria-label={t("decrease", { label: t("carCount") })}>
                        <Minus className="size-4" />
                      </button>
                      <span className="w-5 text-center text-sm font-bold">{carCount}</span>
                      <button type="button" onClick={() => setCarCount((count) => Math.min(5, count + 1))} className="grid size-8 place-items-center rounded-full bg-zinc-100" aria-label={t("increase", { label: t("carCount") })}>
                        <Plus className="size-4" />
                      </button>
                    </div>
                  </div>
                </section>
                <section className="rounded-2xl bg-white p-2 shadow-sm">
                  <div className="flex gap-1.5 overflow-x-auto">
                    {SERVICE_TAGS.map((tag) => {
                      const on = needs.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            if (tag === "行李") {
                              if (!on) {
                                setNeeds((current) => [...current, tag]);
                                setLargeBags((count) => count || 1);
                                setLuggageOpen(true);
                              } else {
                                setLuggageOpen(true);
                              }
                              return;
                            }
                            setNeeds((current) => (on ? current.filter((item) => item !== tag) : [...current, tag]));
                          }}
                          className={`h-8 shrink-0 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ${on ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
                        >
                          {tag === "行李" && on ? `${needLabel(tag, lang)} ${largeBags}/${smallBags}` : needLabel(tag, lang)}
                        </button>
                      );
                    })}
                  </div>
                </section>
                <div className="grid grid-cols-3 gap-1.5">
                  {PAYMENTS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPaymentType(item.id)}
                      className={`h-10 whitespace-nowrap rounded-xl px-1 text-xs font-semibold ${paymentType === item.id ? "bg-amber-400 text-zinc-950" : "bg-white text-zinc-700 shadow-sm"}`}
                    >
                      {t(item.key)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setPriority((current) => !current)}
                  className={`flex h-10 w-full items-center justify-between rounded-2xl px-3 text-sm font-bold ${priority ? "bg-amber-400 text-zinc-950" : "bg-white text-zinc-800 shadow-sm"}`}
                >
                  <span className="whitespace-nowrap">{t("priority")}</span>
                  <span className="whitespace-nowrap">{priority ? t("priorityOn") : t("priorityOff")}</span>
                </button>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} className="input h-10" />
              </>
            )}
            </div>

            {formError ? <p className="truncate whitespace-nowrap px-1 text-xs text-rose-600">{formError}</p> : null}

            <div className={bookingLocked ? "shrink-0 pt-1.5" : "fixed inset-x-0 bottom-[4.5rem] z-10 border-t border-zinc-200 bg-white/95 px-4 pt-2 pb-2 backdrop-blur"}>
              <button
                type="submit"
                disabled={submitting || bookingClosed || (step === 1 && !bothChosen)}
                className="mx-auto flex h-12 w-full max-w-md items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-amber-400 px-2 text-sm font-bold text-zinc-950 shadow-lg shadow-amber-500/30 active:scale-[0.99] disabled:opacity-60"
              >
                {submitting ? <LoaderCircle className="size-5 animate-spin" /> : <Navigation className="size-5" />}
                {step === 1 ? (bothChosen ? t("nextStep") : t("needPlaces")) : submitting ? t("submitting") : t("confirmRide", { fare: formatCurrency(quotedFare) })}
              </button>
            </div>
          </form>
        )}
      </main>
      <nav className={bookingLocked ? "shrink-0 border-t border-zinc-200 bg-white px-2 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))]" : "fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200 bg-white px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"}>
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
          {(
            [
              ["book", t("tabBook"), t("tabBook")],
              ["addresses", t("tabAddress"), t("tabAddress")],
              ["history", t("tabHistory"), t("tabHistory")],
              ["settings", t("tabSettings"), t("tabSettings")],
            ] as const
          ).map(([key, label, name]) => (
            <button
              key={key}
              type="button"
              aria-label={name}
              onClick={() => setTab(key)}
              className={`${bookingLocked ? "h-10" : "h-12"} whitespace-nowrap rounded-xl text-sm font-semibold ${tab === key ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>
      {picker ? (
        <PlacePicker
          title={picker === "pickup" ? t("pickPickup") : t("pickDropoff")}
          landmarks={fleet.landmarks}
          initial={picker === "pickup" ? pickup : dropoff}
          lang={lang}
          t={t}
          onClose={() => setPicker(null)}
          onConfirm={(place) => {
            applyPlace(picker, place);
            setPicker(null);
          }}
        />
      ) : null}
      {savedFor ? (
        <Sheet title={t("savedBtn")} closeLabel={t("close")} onClose={() => setSavedFor(null)}>
          {addresses.length ? (
            <div className="space-y-2">
              {addresses.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    applyPlace(savedFor, { address: item.address, lat: item.lat ?? null, lng: item.lng ?? null });
                    setSavedFor(null);
                  }}
                  className="w-full rounded-2xl bg-zinc-50 px-3 py-3 text-left"
                >
                  <b className="whitespace-nowrap">{item.label}</b>
                  <span className="mt-0.5 block truncate text-sm text-zinc-500">{displayPlaceName(item.address, lang, fleet.landmarks)}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="whitespace-nowrap text-sm text-zinc-500">{t("noSaved")}</p>
          )}
        </Sheet>
      ) : null}
      {landmarkFor ? (
        <Sheet title={t("landmarkBtn")} closeLabel={t("close")} onClose={() => setLandmarkFor(null)}>
          <div className="flex flex-wrap gap-2">
            {fleet.landmarks.map((mark) => (
              <button
                key={mark.name}
                type="button"
                onClick={() => {
                  applyPlace(landmarkFor, resolvePlace(mark.name, fleet, addresses));
                  setLandmarkFor(null);
                }}
                className="whitespace-nowrap rounded-full bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-800"
              >
                {displayPlaceName(mark.name, lang, fleet.landmarks)}
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}
      {fareOpen ? (
        <Sheet title={t("fareDetail")} closeLabel={t("close")} onClose={() => setFareOpen(false)}>
          <CompactMeterFare quote={estimate} amount={quotedFare} t={t} />
        </Sheet>
      ) : null}
      {luggageOpen ? (
        <Sheet title={t("luggageTitle")} closeLabel={t("close")} onClose={() => setLuggageOpen(false)}>
          <QtyStepper label={t("luggageLarge")} value={largeBags} min={0} max={9} onChange={setLargeBags} t={t} />
          <QtyStepper label={t("luggageSmall")} value={smallBags} min={0} max={9} onChange={setSmallBags} t={t} />
          <button
            type="button"
            onClick={() => {
              if (largeBags === 0 && smallBags === 0) setNeeds((current) => current.filter((item) => item !== "行李"));
              setLuggageOpen(false);
            }}
            className="h-11 w-full whitespace-nowrap rounded-2xl bg-amber-400 font-bold text-zinc-950"
          >
            {t("done")}
          </button>
          <button
            type="button"
            onClick={() => {
              setNeeds((current) => current.filter((item) => item !== "行李"));
              setLuggageOpen(false);
            }}
            className="h-10 w-full whitespace-nowrap rounded-2xl bg-zinc-100 text-sm font-semibold text-zinc-700"
          >
            {t("close")}
          </button>
        </Sheet>
      ) : null}
    </div>
  );
}

function PlaceField({
  label,
  tone,
  place,
  landmarks,
  lang,
  t,
  onChange,
  onOpenMap,
  onOpenSaved,
  onOpenLandmarks,
  onLocate,
  locating,
  locateHint,
}: {
  label: string;
  tone: "pickup" | "dropoff";
  place: GeoPlace;
  addresses: SavedAddress[];
  landmarks: Landmark[];
  lang: PassengerLang;
  t: TFn;
  onChange: (value: string) => void;
  onPickSaved: (item: SavedAddress) => void;
  onPickLandmark: (value: string) => void;
  onOpenMap: () => void;
  onOpenSaved: () => void;
  onOpenLandmarks: () => void;
  onLocate?: () => void;
  locating?: boolean;
  locateHint?: string | null;
  compact?: boolean;
}) {
  const dot = tone === "pickup" ? "text-emerald-600" : "text-rose-600";
  return (
    <div>
      <div className="mb-1 flex items-center gap-1 text-xs font-medium text-zinc-600">
        <MapPin className={`size-4 ${dot}`} />
        <span className="whitespace-nowrap">{label}</span>
      </div>
      <div className="flex items-center gap-1">
        <input
          value={displayPlaceName(place.address, lang, landmarks)}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t("addressPlaceholder")}
          className="input h-10 min-w-0 flex-1 px-2 text-sm"
        />
        {onLocate ? (
          <button
            type="button"
            onClick={onLocate}
            disabled={locating}
            aria-label={t("gpsLocate")}
            title={t("gpsLocate")}
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-600 text-white disabled:opacity-60"
          >
            {locating ? <LoaderCircle className="size-4 animate-spin" /> : <Crosshair className="size-4" />}
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenSaved}
            aria-label={t("savedBtn")}
            title={t("savedBtn")}
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-950"
          >
            <Bookmark className="size-4" />
          </button>
        )}
        <button
          type="button"
          onClick={onOpenLandmarks}
          aria-label={t("landmarkBtn")}
          title={t("landmarkBtn")}
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-zinc-100 text-zinc-800"
        >
          <LandmarkIcon className="size-4" />
        </button>
        <button
          type="button"
          onClick={onOpenMap}
          aria-label={t("mapBtn")}
          title={t("mapBtn")}
          className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-900"
        >
          <Map className="size-4" />
        </button>
      </div>
      {locateHint ? <p className="mt-1 truncate whitespace-nowrap text-[11px] text-amber-800">{locateHint}</p> : null}
    </div>
  );
}

function orderStatusHint(status: OrderStatus, t: TFn) {
  if (status === "pending") return t("searching");
  if (status === "accepted") return t("acceptedHint");
  if (status === "picked_up") return t("stepPicked");
  if (status === "completed") return t("stepDone");
  return t("cancelledHint");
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

const STEPS: { status: OrderStatus; key: string }[] = [
  { status: "pending", key: "stepSearch" },
  { status: "accepted", key: "stepAccepted" },
  { status: "picked_up", key: "stepPicked" },
  { status: "completed", key: "stepDone" },
];

function CompactMeterFare({ quote, amount, t }: { quote: FareQuote | null; amount: number | null; t: TFn }) {
  const included = quote ? (quote.includedMeters >= 1000 ? "1km" : `${(quote.includedMeters / 1000).toFixed(1)}km`) : "";
  return (
    <div>
      <p className="whitespace-nowrap text-sm font-semibold text-zinc-800">{quote?.rate === "night" ? t("meterNight") : t("meterDay")}</p>
      <p className="mt-1 whitespace-nowrap text-lg font-bold text-zinc-950">{t("meterFare", { fare: formatCurrency(amount) })}</p>
      {quote ? (
        <div className="mt-1 space-y-0.5 text-sm text-zinc-600">
          <p className="whitespace-nowrap">{t("baseFare", { fare: quote.baseFare, included })}</p>
          <p className="whitespace-nowrap">
            {quote.distanceJumps === 0 ? t("extraZero") : t("extraFare", { jumps: quote.distanceJumps, fare: quote.distanceJumps * 5 })}
          </p>
          {quote.holidaySurcharge > 0 ? <p className="whitespace-nowrap">+{quote.holidaySurcharge}</p> : null}
        </div>
      ) : null}
      <p className="mt-1 whitespace-nowrap text-xs text-zinc-500">{t("fareNote")}</p>
    </div>
  );
}

function tripShareText(order: Order, driverName: string, plate: string, lang: PassengerLang, fleet: Fleet, t: TFn) {
  return [
    fleet.name,
    `${t("pickup")}：${displayPlaceName(order.pickup, lang, fleet.landmarks)}`,
    order.dropoff ? `${t("dropoff")}：${displayPlaceName(order.dropoff, lang, fleet.landmarks)}` : "",
    driverName ? `${t("driverInfo")}：${driverName}` : t("noDriver"),
    plate ? plate : "",
    order.etaMinutes ? t("etaMinutes", { min: order.etaMinutes }) : "",
    order.note ? order.note : "",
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
  lang,
  t,
}: {
  order: Order;
  fleet: Fleet;
  schema: OrdersSchema | null;
  addresses: SavedAddress[];
  onNew: () => void;
  lang: PassengerLang;
  t: TFn;
}) {
  const currentIndex = STEPS.findIndex((step) => step.status === order.status);
  const driver = matchDriver(fleet, order.driverName);
  const done = order.status === "completed" || order.status === "cancelled";
  const showDriver = driver && order.status !== "pending" && order.status !== "cancelled";
  const line = lineHref(driver?.lineId);
  const quote = order.distanceKm != null ? quoteTrip(fleet.fare, order.distanceKm, new Date(order.createdAt)) : null;
  const [copied, setCopied] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<(typeof CANCEL_REASON_KEYS)[number]["zh"]>("行程變更");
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
    void searchPlaces(order.pickup, "zh-TW")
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
      setCancelError(t("errCancelWait"));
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
    const text = tripShareText(order, driver?.name ?? "", driver?.plate ?? "", lang, fleet, t);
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
          <p className="whitespace-nowrap text-sm text-zinc-500">{t("orderNo", { id: String(order.id).slice(0, 8), time: formatTime(order.createdAt) })}</p>
          <h2 className="mt-1 truncate text-lg font-bold">{displayPlaceName(order.pickup, lang, fleet.landmarks)}{order.dropoff ? ` → ${displayPlaceName(order.dropoff, lang, fleet.landmarks)}` : ""}</h2>
        </div>
        <StatusBadge status={order.status} label={statusLabel(order.status, t)} />
      </div>

      {order.lineDisplayName ? <p className="text-sm text-zinc-600">{t("passengerLine", { name: order.lineDisplayName })}</p> : null}
      {order.status === "pending" ? (
        <p className="flex items-center justify-center gap-2 rounded-2xl bg-amber-50 px-3 py-3 text-sm font-semibold text-amber-950">
          <LoaderCircle className="size-4 animate-spin" />
          <span className="size-2 animate-pulse rounded-full bg-amber-500" />
          <span className="whitespace-nowrap">{t("searching")}</span>
        </p>
      ) : (
        <p className={`rounded-2xl p-3 text-sm ${order.status === "accepted" ? "bg-sky-50 font-medium text-sky-950" : "bg-amber-50 text-amber-950"}`}>
          {orderStatusHint(order.status, t)}
        </p>
      )}
      {order.status === "cancelled" && order.cancelReason ? (
        <p className="text-sm text-zinc-500">{t("cancelReasonLabel", { reason: order.cancelReason })}</p>
      ) : null}

      {order.status === "accepted" && order.arrivedAt ? (
        <p className="rounded-2xl bg-emerald-500 px-4 py-3 text-center text-base font-bold text-white">{t("arrivedBanner")}</p>
      ) : null}

      {showLiveMap ? (
        <div className="space-y-2">
          <DriverTrackMap
            pickupLat={pickupPoint?.lat ?? null}
            pickupLng={pickupPoint?.lng ?? null}
            driverLat={order.driverLat}
            driverLng={order.driverLng}
          />
          <p className="text-xs text-zinc-500">{t("mapLegend")}</p>
          {order.status === "accepted" && !order.arrivedAt ? (
            <p className="rounded-2xl bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-950">
              {driverKm != null ? t("driverDistance", { km: driverKm.toFixed(1), min: liveEta ?? 1 }) : t("driverLocMissing")}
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
                <span className={`whitespace-nowrap text-sm ${reached ? "font-medium text-zinc-900" : "text-zinc-400"}`}>{t(step.key)}</span>
              </li>
            );
          })}
        </ol>
      )}

      {showDriver ? (
        <div className="space-y-3 rounded-3xl bg-zinc-950 p-5 text-white">
          <p className="text-sm text-amber-200">{t("driverInfo")}</p>
          <p className="text-3xl font-bold leading-tight">{driver.name}</p>
          <p className="text-2xl font-bold tracking-wide text-amber-300">{driver.plate || t("noPlate")}</p>
          <p className="text-sm text-zinc-300">{t("vehicle", { name: driver.vehicle || t("vehicleUnknown") })}</p>
          {order.status === "accepted" ? (
            <p className="rounded-2xl bg-amber-400 px-4 py-3 text-lg font-bold text-zinc-950">
              {order.arrivedAt ? t("etaArrived") : liveEta ? t("etaMinutes", { min: liveEta }) : t("etaWait")}
            </p>
          ) : null}
          {contactHref ? (
            <a href={contactHref} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-sky-500 text-lg font-bold text-white">
              <Phone className="size-5" />
              {t("callDriver")}
            </a>
          ) : (
            <p className="rounded-2xl bg-white/10 px-4 py-3 text-sm">{t("noContact")}</p>
          )}
          {line && driver.phone ? (
            <a href={line} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-[#06c755] font-semibold text-white">
              <MessageCircle className="size-4" />
              {t("lineContact")}
            </a>
          ) : null}
          <button type="button" onClick={() => void copyTrip()} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-lg font-bold text-zinc-950">
            <Copy className="size-5" />
            {copied ? t("copied") : t("copyTrip")}
          </button>
        </div>
      ) : null}

      {order.status === "completed" && order.fare != null ? (
        <div className="flex justify-between rounded-2xl bg-zinc-50 p-3 text-sm">
          <span className="text-zinc-500">{t("actualFare")}</span>
          <span className="font-semibold">{formatCurrency(order.fare)}</span>
        </div>
      ) : (
        <div className="rounded-2xl bg-zinc-50 p-3">
          <CompactMeterFare quote={quote} amount={order.estimatedFare ?? quote?.fare ?? null} t={t} />
        </div>
      )}

      {!done ? <p className="text-center text-xs text-zinc-400">{t("autoUpdate")}</p> : null}

      {canCancel ? (
        cancelOpen ? (
          <div className="space-y-2 rounded-2xl bg-zinc-50 p-3">
            <p className="text-sm font-semibold">{t("cancelReason")}</p>
            <div className="grid grid-cols-3 gap-1.5">
              {CANCEL_REASON_KEYS.map((reason) => (
                <button
                  key={reason.zh}
                  type="button"
                  onClick={() => setCancelReason(reason.zh)}
                  className={`h-11 whitespace-nowrap rounded-xl text-sm font-semibold ${cancelReason === reason.zh ? "bg-zinc-900 text-white" : "bg-white text-zinc-700 ring-1 ring-zinc-200"}`}
                >
                  {t(reason.key)}
                </button>
              ))}
            </div>
            {cancelError ? <ErrorBox message={cancelError} /> : null}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setCancelOpen(false)} className="h-12 rounded-2xl bg-white font-semibold text-zinc-700 ring-1 ring-zinc-200">
                {t("back")}
              </button>
              <button type="button" disabled={cancelBusy} onClick={() => void confirmCancel()} className="h-12 rounded-2xl bg-rose-600 font-semibold text-white disabled:opacity-60">
                {cancelBusy ? t("cancelling") : t("confirmCancel")}
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setCancelOpen(true)} className="h-12 w-full whitespace-nowrap rounded-2xl bg-white font-semibold text-rose-700 ring-1 ring-rose-200">
            {t("cancelRide")}
          </button>
        )
      ) : null}

      {order.status === "pending" ? null : (
        <button type="button" onClick={onNew} className="h-12 w-full whitespace-nowrap rounded-2xl bg-zinc-900 font-semibold text-white">
          {done ? t("bookAgain") : t("bookAnother")}
        </button>
      )}
    </section>
  );
}
