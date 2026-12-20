"use client";

import { useEffect, useRef } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";

const HUALIEN = { lat: 23.987, lng: 121.601 };

export function PlaceMap({
  lat,
  lng,
  onPick,
}: {
  lat: number | null;
  lng: number | null;
  onPick: (lat: number, lng: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    let cancelled = false;
    async function setup() {
      const L = await import("leaflet");
      if (cancelled || !host.current || mapRef.current) return;
      const map = L.map(host.current, { zoomControl: true }).setView([lat ?? HUALIEN.lat, lng ?? HUALIEN.lng], 14);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 19,
      }).addTo(map);
      map.on("click", (event) => onPickRef.current(event.latlng.lat, event.latlng.lng));
      mapRef.current = map;
      window.setTimeout(() => map.invalidateSize(), 80);
    }
    void setup();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // Map is created once per mount; later pin updates happen below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || lat == null || lng == null) return;
    void import("leaflet").then((L) => {
      if (!mapRef.current) return;
      const point: [number, number] = [lat, lng];
      if (!markerRef.current) {
        markerRef.current = L.marker(point, {
          icon: L.divIcon({
            className: "",
            html: '<div style="width:18px;height:18px;border-radius:999px;background:#f59e0b;border:3px solid #1c1915"></div>',
            iconSize: [18, 18],
            iconAnchor: [9, 9],
          }),
        }).addTo(map);
      } else {
        markerRef.current.setLatLng(point);
      }
      map.setView(point, Math.max(map.getZoom(), 15));
    });
  }, [lat, lng]);

  return <div ref={host} className="h-56 w-full overflow-hidden rounded-2xl bg-zinc-100" />;
}
