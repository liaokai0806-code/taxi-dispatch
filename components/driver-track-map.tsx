"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";

const HUALIEN = { lat: 23.987, lng: 121.601 };

export function DriverTrackMap({
  pickupLat,
  pickupLng,
  driverLat,
  driverLng,
}: {
  pickupLat: number | null;
  pickupLng: number | null;
  driverLat: number | null;
  driverLng: number | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const pickupMarker = useRef<Marker | null>(null);
  const driverMarker = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function setup() {
      const L = await import("leaflet");
      if (cancelled || !host.current || mapRef.current) return;
      const map = L.map(host.current, { zoomControl: true, attributionControl: true }).setView(
        [pickupLat ?? driverLat ?? HUALIEN.lat, pickupLng ?? driverLng ?? HUALIEN.lng],
        14,
      );
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 19,
      }).addTo(map);
      mapRef.current = map;
      setReady(true);
      window.setTimeout(() => map.invalidateSize(), 80);
    }
    void setup();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      pickupMarker.current = null;
      driverMarker.current = null;
      setReady(false);
    };
    // Map is created once per mount; marker updates happen below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    void import("leaflet").then((L) => {
      if (!mapRef.current) return;
      const points: [number, number][] = [];

      if (pickupLat != null && pickupLng != null) {
        const point: [number, number] = [pickupLat, pickupLng];
        points.push(point);
        if (!pickupMarker.current) {
          pickupMarker.current = L.marker(point, {
            icon: L.divIcon({
              className: "",
              html: '<div style="width:18px;height:18px;border-radius:999px;background:#10b981;border:3px solid #1c1915"></div>',
              iconSize: [18, 18],
              iconAnchor: [9, 9],
            }),
            title: "乘客上車點",
          }).addTo(map);
        } else {
          pickupMarker.current.setLatLng(point);
        }
      }

      if (driverLat != null && driverLng != null) {
        const point: [number, number] = [driverLat, driverLng];
        points.push(point);
        if (!driverMarker.current) {
          driverMarker.current = L.marker(point, {
            icon: L.divIcon({
              className: "",
              html: '<div style="font-size:22px;line-height:22px;filter:drop-shadow(0 1px 1px rgba(0,0,0,.35))">🚕</div>',
              iconSize: [24, 24],
              iconAnchor: [12, 12],
            }),
            title: "司機目前位置",
          }).addTo(map);
        } else {
          driverMarker.current.setLatLng(point);
        }
      }

      if (points.length === 1) map.setView(points[0], Math.max(map.getZoom(), 15));
      if (points.length > 1) map.fitBounds(points, { padding: [28, 28], maxZoom: 16 });
    });
  }, [ready, pickupLat, pickupLng, driverLat, driverLng]);

  return <div ref={host} className="h-52 w-full overflow-hidden rounded-2xl bg-zinc-100" />;
}
