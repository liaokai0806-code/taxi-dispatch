"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { LoaderCircle, MapPin, Search } from "lucide-react";
import type { Landmark } from "@/lib/fleets";
import { reversePlace, searchPlaces, type GeoHit, type GeoPlace } from "@/lib/geo";

const PlaceMap = dynamic(() => import("@/components/place-map").then((mod) => mod.PlaceMap), {
  ssr: false,
  loading: () => <div className="grid h-56 place-items-center rounded-2xl bg-zinc-100 text-sm text-zinc-500">正在載入地圖…</div>,
});

export function PlacePicker({
  title,
  landmarks,
  initial,
  onClose,
  onConfirm,
}: {
  title: string;
  landmarks: Landmark[];
  initial?: GeoPlace | null;
  onClose: () => void;
  onConfirm: (place: GeoPlace) => void;
}) {
  const [query, setQuery] = useState(initial?.address ?? "");
  const [place, setPlace] = useState<GeoPlace>(initial ?? { address: "", lat: null, lng: null });
  const [hits, setHits] = useState<GeoHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  async function runSearch() {
    setBusy(true);
    setHint(null);
    try {
      const results = await searchPlaces(query);
      setHits(results);
      if (!results.length) setHint("找不到這個地址。可以改手動輸入，或直接在地圖上點選。");
    } catch (err) {
      setHits([]);
      setHint(err instanceof Error ? `${err.message}。仍可手動輸入地址。` : "地址搜尋失敗，仍可手動輸入。");
    } finally {
      setBusy(false);
    }
  }

  async function pickPoint(lat: number, lng: number) {
    setPlace({ address: place.address || query, lat, lng });
    setBusy(true);
    setHint(null);
    try {
      const hit = await reversePlace(lat, lng);
      setPlace(hit);
      setQuery(hit.address);
    } catch (err) {
      const fallback = query.trim() || `地圖選點 ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      setPlace({ address: fallback, lat, lng });
      setHint(err instanceof Error ? `${err.message}。已保留座標，地址可再手動修改。` : "地址轉換失敗，已保留座標，可手動修改地址。");
    } finally {
      setBusy(false);
    }
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setHint("這支手機無法定位。請改搜尋、點地圖，或手動輸入地址。");
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void pickPoint(position.coords.latitude, position.coords.longitude);
      },
      () => {
        setBusy(false);
        setHint("定位失敗。請改搜尋、點地圖，或手動輸入地址。");
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  function confirm() {
    const address = (place.address || query).trim();
    if (!address) {
      setHint("請先搜尋、點地圖，或手動輸入地址。");
      return;
    }
    onConfirm({ address, lat: place.lat, lng: place.lng });
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end bg-zinc-950/50 p-3">
      <div className="mx-auto max-h-[92vh] w-full max-w-md space-y-3 overflow-y-auto rounded-3xl bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="h-10 px-2 text-sm text-zinc-500">
            關閉
          </button>
        </div>

        <div className="flex gap-2">
          <input
            className="input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPlace((current) => ({ ...current, address: e.target.value }));
            }}
            placeholder="搜尋地址或地標"
          />
          <button type="button" onClick={() => void runSearch()} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-zinc-900 text-white" aria-label="搜尋地址">
            {busy ? <LoaderCircle className="size-5 animate-spin" /> : <Search className="size-5" />}
          </button>
        </div>

        {hits.length ? (
          <ul className="space-y-2">
            {hits.map((hit) => (
              <li key={`${hit.lat}-${hit.lng}-${hit.address}`}>
                <button
                  type="button"
                  onClick={() => {
                    setPlace(hit);
                    setQuery(hit.address);
                    setHits([]);
                  }}
                  className="w-full rounded-2xl bg-zinc-50 px-3 py-3 text-left text-sm"
                >
                  {hit.address}
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <PlaceMap lat={place.lat} lng={place.lng} onPick={(lat, lng) => void pickPoint(lat, lng)} />
        <p className="text-xs text-zinc-500">點地圖即可回填地址與經緯度。也可搜尋或改手動輸入。</p>

        <div className="flex flex-wrap gap-2">
          {landmarks.map((mark) => (
            <button
              key={mark.name}
              type="button"
              onClick={() => {
                setPlace({ address: mark.name, lat: mark.lat, lng: mark.lng });
                setQuery(mark.name);
                setHint(null);
              }}
              className={`rounded-full px-3 py-2 text-sm ${place.address === mark.name ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
            >
              {mark.name}
            </button>
          ))}
        </div>

        <button type="button" onClick={locateMe} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-sky-50 font-semibold text-sky-900">
          <MapPin className="size-4" />
          使用目前位置
        </button>

        {place.lat != null && place.lng != null ? (
          <p className="text-xs text-zinc-500">
            座標 {place.lat.toFixed(5)}, {place.lng.toFixed(5)}
          </p>
        ) : (
          <p className="text-xs text-amber-800">尚未取得座標。可繼續手動輸入地址，稍後再用公里數微調車資。</p>
        )}
        {hint ? <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-950">{hint}</p> : null}

        <button type="button" onClick={confirm} className="h-12 w-full rounded-2xl bg-amber-400 text-base font-bold text-zinc-950">
          使用這個地點
        </button>
      </div>
    </div>
  );
}
