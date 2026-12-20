"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/ui";
import { driverSummary, type Fleet } from "@/lib/fleets";
import { formatCurrency, formatDateTime } from "@/lib/format";
import { fetchOrders, loadSchema, type Order } from "@/lib/orders";
import {
  loadAddresses,
  loadProfile,
  readHistoryIds,
  saveAddresses,
  saveProfile,
  type PassengerProfile,
  type SavedAddress,
} from "@/lib/passenger";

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
  if (!orders) return <p className="rounded-2xl bg-white p-6 text-center text-sm text-zinc-500">正在讀取叫車紀錄…</p>;
  if (!orders.length) return <p className="rounded-2xl bg-white p-6 text-center text-sm text-zinc-500">還沒有叫車紀錄</p>;

  return (
    <ul className="space-y-3">
      {orders.map((order) => (
        <li key={String(order.id)} className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs text-zinc-500">{formatDateTime(order.createdAt)}</p>
            <StatusBadge status={order.status} />
          </div>
          <p className="mt-2 font-semibold">
            {order.pickup}
            {order.dropoff ? ` → ${order.dropoff}` : ""}
          </p>
          <p className="mt-1 text-sm text-zinc-600">{order.driverName ? driverSummary(order.driverName) : "尚未派車"}</p>
          <p className="mt-1 text-sm font-semibold">預估 {formatCurrency(order.estimatedFare)}</p>
          <button
            type="button"
            onClick={() => onRepeat(order)}
            className="mt-3 h-12 w-full rounded-2xl bg-amber-400 text-base font-bold text-zinc-950"
          >
            再叫一次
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
  addresses,
  onProfile,
  onAddresses,
}: {
  fleet: Fleet;
  passengerKey: string;
  profile: PassengerProfile;
  addresses: SavedAddress[];
  onProfile: (profile: PassengerProfile) => void;
  onAddresses: (addresses: SavedAddress[]) => void;
}) {
  const [draft, setDraft] = useState(profile);
  const [label, setLabel] = useState("");
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => setDraft(profile), [profile]);

  async function persistProfile() {
    await saveProfile(fleet.code, passengerKey, draft);
    onProfile(draft);
    setMessage("設定已儲存");
  }

  async function persistAddresses(next: SavedAddress[]) {
    await saveAddresses(fleet.code, passengerKey, next);
    onAddresses(next);
  }

  async function saveAddress() {
    if (!label.trim() || !address.trim()) {
      setMessage("請填標籤和地址");
      return;
    }
    const next = editing
      ? addresses.map((item) => (item.id === editing ? { ...item, label: label.trim(), address: address.trim() } : item))
      : [...addresses, { id: crypto.randomUUID(), label: label.trim(), address: address.trim() }];
    await persistAddresses(next);
    setLabel("");
    setAddress("");
    setEditing(null);
    setMessage("常用地址已儲存");
  }

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">個人設定</h2>
        <input className="input h-12" placeholder="預設稱呼" value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} />
        <input className="input h-12" placeholder="聯絡電話（選填）" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
        <input className="input h-12" placeholder="預設乘車備註" value={draft.defaultNote} onChange={(e) => setDraft({ ...draft, defaultNote: e.target.value })} />
        <button type="button" onClick={() => void persistProfile().catch((err: Error) => setMessage(err.message))} className="h-12 w-full rounded-2xl bg-zinc-900 font-semibold text-white">
          儲存設定
        </button>
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">常用地址</h2>
        <ul className="space-y-2">
          {addresses.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 p-3 text-sm">
              <span>
                <b>{item.label}</b>
                <span className="mt-0.5 block text-zinc-500">{item.address}</span>
              </span>
              <span className="flex shrink-0 gap-2 text-xs">
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    setEditing(item.id);
                    setLabel(item.label);
                    setAddress(item.address);
                  }}
                >
                  編輯
                </button>
                <button type="button" className="text-rose-600 underline" onClick={() => void persistAddresses(addresses.filter((row) => row.id !== item.id))}>
                  刪除
                </button>
              </span>
            </li>
          ))}
        </ul>
        <input className="input h-12" placeholder="標籤，例如：住家" value={label} onChange={(e) => setLabel(e.target.value)} />
        <input className="input h-12" placeholder="地址或地標" value={address} onChange={(e) => setAddress(e.target.value)} />
        <button type="button" onClick={() => void saveAddress().catch((err: Error) => setMessage(err.message))} className="h-12 w-full rounded-2xl bg-amber-400 font-bold text-zinc-950">
          {editing ? "更新地址" : "新增地址"}
        </button>
      </section>
      {message ? <p className="text-center text-sm text-zinc-600">{message}</p> : null}
    </div>
  );
}

export async function hydratePassenger(fleet: string, key: string) {
  const [profile, addresses] = await Promise.all([loadProfile(fleet, key), loadAddresses(fleet, key)]);
  return { profile, addresses };
}
