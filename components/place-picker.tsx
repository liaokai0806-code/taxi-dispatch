"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { LoaderCircle, MapPin, Search } from "lucide-react";
import type { Landmark } from "@/lib/fleets";
import { reversePlace, searchPlaces, type GeoHit, type GeoPlace } from "@/lib/geo";
import { findLandmarkByAnyName, landmarkLabel, type PassengerLang } from "@/lib/passenger-i18n";

const PlaceMap = dynamic(() => import("@/components/place-map").then((mod) => mod.PlaceMap), {
  ssr: false,
  loading: () => <div className="grid h-56 place-items-center rounded-2xl bg-zinc-100 text-sm text-zinc-500">…</div>,
});

export function PlacePicker({
  title,
  landmarks,
  initial,
  lang = "zh-TW",
  t,
  onClose,
  onConfirm,
}: {
  title: string;
  landmarks: Landmark[];
  initial?: GeoPlace | null;
  lang?: PassengerLang;
  t?: (key: string, vars?: Record<string, string | number>) => string;
  onClose: () => void;
  onConfirm: (place: GeoPlace) => void;
}) {
  const label = (key: string, vars?: Record<string, string | number>) => (t ? t(key, vars) : key);
  const [query, setQuery] = useState(initial?.address ? displayQuery(initial.address, lang, landmarks) : "");
  const [place, setPlace] = useState<GeoPlace>(initial ?? { address: "", lat: null, lng: null });
  const [hits, setHits] = useState<GeoHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  async function runSearch() {
    setBusy(true);
    setHint(null);
    try {
      const results = await searchPlaces(query, lang);
      setHits(results);
      if (!results.length) setHint(label("searchEmpty"));
    } catch {
      setHits([]);
      setHint(label("searchFail"));
    } finally {
      setBusy(false);
    }
  }

  async function pickPoint(lat: number, lng: number) {
    setPlace({ address: place.address || query, lat, lng });
    setBusy(true);
    setHint(null);
    try {
      const hit = await reversePlace(lat, lng, lang);
      setPlace(hit);
      setQuery(hit.address);
    } catch {
      const fallback = query.trim() || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      setPlace({ address: fallback, lat, lng });
      setHint(label("reverseFail"));
    } finally {
      setBusy(false);
    }
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setHint(label("locatePickerFail"));
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void pickPoint(position.coords.latitude, position.coords.longitude);
      },
      () => {
        setBusy(false);
        setHint(label("locatePickerFail"));
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  function confirm() {
    const address = (place.address || query).trim();
    if (!address) {
      setHint(label("needPick"));
      return;
    }
    const mark = findLandmarkByAnyName(address, landmarks) ?? findLandmarkByAnyName(query, landmarks);
    if (mark) {
      onConfirm({ address: mark.name, lat: mark.lat, lng: mark.lng });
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
            {label("close")}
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
            placeholder={label("searchAddress")}
          />
          <button type="button" onClick={() => void runSearch()} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-zinc-900 text-white" aria-label={label("search")}>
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
        <p className="text-xs text-zinc-500">{label("mapHint")}</p>

        <div className="flex flex-wrap gap-2">
          {landmarks.map((mark) => (
            <button
              key={mark.name}
              type="button"
              onClick={() => {
                setPlace({ address: mark.name, lat: mark.lat, lng: mark.lng });
                setQuery(landmarkLabel(mark.name, lang));
                setHint(null);
              }}
              className={`rounded-full px-3 py-2 text-sm ${place.address === mark.name ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700"}`}
            >
              {landmarkLabel(mark.name, lang)}
            </button>
          ))}
        </div>

        <button type="button" onClick={locateMe} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-sky-50 font-semibold text-sky-900">
          <MapPin className="size-4" />
          {label("useLocation")}
        </button>

        {place.lat != null && place.lng != null ? (
          <p className="text-xs text-zinc-500">{label("coords", { lat: place.lat.toFixed(5), lng: place.lng.toFixed(5) })}</p>
        ) : (
          <p className="text-xs text-amber-800">{label("noCoord")}</p>
        )}
        {hint ? <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-950">{hint}</p> : null}

        <button type="button" onClick={confirm} className="h-12 w-full rounded-2xl bg-amber-400 text-base font-bold text-zinc-950">
          {label("usePlace")}
        </button>
      </div>
    </div>
  );
}

function displayQuery(address: string, lang: PassengerLang, landmarks: Landmark[]) {
  const mark = findLandmarkByAnyName(address, landmarks);
  return mark ? landmarkLabel(mark.name, lang) : address;
}
