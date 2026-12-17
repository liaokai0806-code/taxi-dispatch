import type { FareRule, Landmark } from "@/lib/fleets";

const ROAD_FACTOR = 1.35;

export function landmarkDistanceKm(a: Landmark, b: Landmark) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  const straight = 6371 * 2 * Math.asin(Math.sqrt(h));
  return Math.max(1, Math.round(straight * ROAD_FACTOR * 10) / 10);
}

export function isNightHour(hour: number, rule: FareRule) {
  return rule.nightStartHour > rule.nightEndHour
    ? hour >= rule.nightStartHour || hour < rule.nightEndHour
    : hour >= rule.nightStartHour && hour < rule.nightEndHour;
}

export function estimateFare(distanceKm: number, rule: FareRule, hour: number) {
  const extraKm = Math.max(0, distanceKm - rule.baseKm);
  const steps = Math.ceil((extraKm * 1000) / rule.stepMeters);
  const dayFare = rule.baseFare + steps * rule.stepFare;
  const night = isNightHour(hour, rule);
  const fare = night ? Math.round((dayFare * (1 + rule.nightSurchargeRate)) / 5) * 5 : dayFare;
  return { fare, dayFare, night };
}
