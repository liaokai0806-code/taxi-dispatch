"use client";

import { useEffect, useState } from "react";
import { PlacePicker } from "@/components/place-picker";
import { StatusBadge } from "@/components/ui";
import { driverSummary, type Fleet } from "@/lib/fleets";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { fetchOrders, loadSchema, type Order, type OrderStatus } from "@/lib/orders";
import {
  loadAddresses,
  loadProfile,
  readHistoryIds,
  saveAddresses,
  saveProfile,
  type PassengerProfile,
  type SavedAddress,
} from "@/lib/passenger";
import { displayPlaceName, LANG_SWITCH, usePassengerLang } from "@/lib/passenger-i18n";
import type { GeoPlace } from "@/lib/geo";

function statusLabel(status: OrderStatus, t: (key: string) => string) {
  if (status === "pending") return t("pendingBadge");
  if (status === "accepted") return t("acceptedBadge");
  if (status === "picked_up") return t("pickedBadge");
  if (status === "completed") return t("doneBadge");
  return t("cancelledBadge");
}

export function PassengerHistory({
  fleet,
  passengerKey,
  lineUserId,
  phone,
  onRepeat,
}: {
  fleet: Fleet;
  passengerKey: string;
  lineUserId: string;
  phone: string;
  onRepeat: (order: Order) => void;
}) {
  const { lang, t } = usePassengerLang();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const schema = await loadSchema();
        const rows = await fetchOrders(fleet, schema, { limit: 200 });
        const ids = new Set(readHistoryIds(fleet.code));
        const mine = rows.filter(
          (order) =>
            ids.has(String(order.id)) ||
            (order.passengerKey && order.passengerKey === passengerKey) ||
            (lineUserId && order.lineUserId === lineUserId) ||
            (phone && order.phone === phone),
        );
        if (active) setOrders(mine);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [fleet, passengerKey, lineUserId, phone]);

  if (error) return <p className="rounded-2xl bg-white p-4 text-sm text-rose-600">{error}</p>;
  if (!orders) return <p className="rounded-2xl bg-white p-6 text-center text-sm text-zinc-500">{t("historyLoading")}</p>;
  if (!orders.length) return <p className="rounded-2xl bg-white p-6 text-center text-sm text-zinc-500">{t("historyEmpty")}</p>;

  return (
    <ul className="space-y-3">
      {orders.map((order) => (
        <li key={String(order.id)} className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs text-zinc-500">{formatDateTime(order.createdAt)}</p>
            <StatusBadge status={order.status} label={statusLabel(order.status, t)} />
          </div>
          <p className="mt-2 font-semibold">
            {displayPlaceName(order.pickup, lang, fleet.landmarks)}
            {order.dropoff ? ` → ${displayPlaceName(order.dropoff, lang, fleet.landmarks)}` : ""}
          </p>
          <p className="mt-1 text-sm text-zinc-600">{order.driverName ? driverSummary(order.driverName) : t("noDriver")}</p>
          <p className="mt-1 text-sm font-semibold">{t("estimate", { fare: formatCurrency(order.estimatedFare) })}</p>
          <button
            type="button"
            onClick={() => onRepeat(order)}
            className="mt-3 h-12 w-full whitespace-nowrap rounded-2xl bg-amber-400 text-base font-bold text-zinc-950"
          >
            {t("repeat")}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function PassengerSettings({
  fleet,
  passengerKey,
  profile,
  onProfile,
}: {
  fleet: Fleet;
  passengerKey: string;
  profile: PassengerProfile;
  onProfile: (profile: PassengerProfile) => void;
}) {
  const { lang, setLang, t } = usePassengerLang();
  const [draft, setDraft] = useState(profile);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => setDraft(profile), [profile]);

  async function persistProfile() {
    await saveProfile(fleet.code, passengerKey, draft);
    onProfile(draft);
    setMessage(t("settingsSaved"));
  }

  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="font-semibold">{t("settings")}</h2>
      <p className="text-sm font-medium text-zinc-600">{t("language")}</p>
      <div className="grid grid-cols-4 gap-1">
        {LANG_SWITCH.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setLang(item.id)}
            className={`h-11 whitespace-nowrap rounded-xl text-sm font-semibold ${lang === item.id ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <input className="input h-12" placeholder={t("displayName")} value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} />
      <input className="input h-12" placeholder={t("phoneOptional")} value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
      <input className="input h-12" placeholder={t("defaultNote")} value={draft.defaultNote} onChange={(e) => setDraft({ ...draft, defaultNote: e.target.value })} />
      <button type="button" onClick={() => void persistProfile().catch((err: Error) => setMessage(err.message))} className="h-12 w-full whitespace-nowrap rounded-2xl bg-zinc-900 font-semibold text-white">
        {t("saveSettings")}
      </button>
      {message ? <p className="text-center text-sm text-zinc-600">{message}</p> : null}
    </section>
  );
}

export function PassengerAddresses({
  fleet,
  passengerKey,
  addresses,
  onAddresses,
}: {
  fleet: Fleet;
  passengerKey: string;
  addresses: SavedAddress[];
  onAddresses: (addresses: SavedAddress[]) => void;
}) {
  const { lang, t } = usePassengerLang();
  const [label, setLabel] = useState("");
  const [place, setPlace] = useState<GeoPlace>({ address: "", lat: null, lng: null });
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function persistAddresses(next: SavedAddress[]) {
    await saveAddresses(fleet.code, passengerKey, next);
    onAddresses(next);
  }

  async function saveAddress() {
    if (!label.trim() || !place.address.trim()) {
      setMessage(t("needLabelAddress"));
      return;
    }
    const nextItem: SavedAddress = {
      id: editing ?? crypto.randomUUID(),
      label: label.trim(),
      address: place.address.trim(),
      lat: place.lat,
      lng: place.lng,
    };
    const next = editing ? addresses.map((item) => (item.id === editing ? nextItem : item)) : [...addresses, nextItem];
    await persistAddresses(next);
    setLabel("");
    setPlace({ address: "", lat: null, lng: null });
    setEditing(null);
    setMessage(t("addressSaved"));
  }

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">{t("savedAddresses")}</h2>
        <p className="text-sm text-zinc-500">{t("addressHelp")}</p>
        <ul className="space-y-2">
          {addresses.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 p-3 text-sm">
              <span>
                <b>{item.label}</b>
                <span className="mt-0.5 block text-zinc-500">{displayPlaceName(item.address, lang, fleet.landmarks)}</span>
                {item.lat != null && item.lng != null ? (
                  <span className="mt-0.5 block text-xs text-zinc-400">
                    {item.lat.toFixed(5)}, {item.lng.toFixed(5)}
                  </span>
                ) : null}
              </span>
              <span className="flex shrink-0 gap-2 text-xs">
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    setEditing(item.id);
                    setLabel(item.label);
                    setPlace({ address: item.address, lat: item.lat ?? null, lng: item.lng ?? null });
                  }}
                >
                  {t("edit")}
                </button>
                <button type="button" className="text-rose-600 underline" onClick={() => void persistAddresses(addresses.filter((row) => row.id !== item.id))}>
                  {t("delete")}
                </button>
              </span>
            </li>
          ))}
        </ul>
        <input className="input h-12" placeholder={t("labelPlaceholder")} value={label} onChange={(e) => setLabel(e.target.value)} />
        <input
          className="input h-12"
          placeholder={t("addressOrMark")}
          value={displayPlaceName(place.address, lang, fleet.landmarks)}
          onChange={(e) => setPlace({ address: e.target.value, lat: null, lng: null })}
        />
        <button type="button" onClick={() => setPicking(true)} className="h-12 w-full whitespace-nowrap rounded-2xl bg-sky-50 font-semibold text-sky-900">
          {t("pickOnMap")}
        </button>
        {place.address && (place.lat == null || place.lng == null) ? (
          <p className="text-sm text-amber-800">{t("noCoord")}</p>
        ) : null}
        <button type="button" onClick={() => void saveAddress().catch((err: Error) => setMessage(err.message))} className="h-12 w-full whitespace-nowrap rounded-2xl bg-amber-400 font-bold text-zinc-950">
          {editing ? t("updateAddress") : t("saveAddress")}
        </button>
      </section>
      {message ? <p className="text-center text-sm text-zinc-600">{message}</p> : null}
      {picking ? (
        <PlacePicker
          title={editing ? t("updateAddress") : t("saveAddress")}
          landmarks={fleet.landmarks}
          initial={place}
          lang={lang}
          t={t}
          onClose={() => setPicking(false)}
          onConfirm={(next) => {
            setPlace(next);
            setPicking(false);
            setMessage(null);
          }}
        />
      ) : null}
    </div>
  );
}

export async function hydratePassenger(fleet: string, key: string) {
  const [profile, addresses] = await Promise.all([loadProfile(fleet, key), loadAddresses(fleet, key)]);
  return { profile, addresses };
}
