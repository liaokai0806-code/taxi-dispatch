export interface GeoPlace {
  address: string;
  lat: number | null;
  lng: number | null;
}

export interface GeoHit {
  address: string;
  lat: number;
  lng: number;
}

export function hasPoint(place: GeoPlace | null | undefined): place is GeoPlace & { lat: number; lng: number } {
  return place != null && place.lat != null && place.lng != null && Number.isFinite(place.lat) && Number.isFinite(place.lng);
}

function langQuery(lang?: string) {
  return lang ? `&lang=${encodeURIComponent(lang)}` : "";
}

export async function searchPlaces(query: string, lang?: string): Promise<GeoHit[]> {
  const q = query.trim();
  if (!q) return [];
  const response = await fetch(`/api/geocode?q=${encodeURIComponent(q)}${langQuery(lang)}`);
  const body = (await response.json()) as { results?: GeoHit[]; error?: string };
  if (!response.ok) throw new Error(body.error || "地址搜尋失敗");
  return body.results ?? [];
}

export async function reversePlace(lat: number, lng: number, lang?: string): Promise<GeoHit> {
  const response = await fetch(`/api/geocode?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}${langQuery(lang)}`);
  const body = (await response.json()) as { result?: GeoHit; error?: string };
  if (!response.ok || !body.result) throw new Error(body.error || "無法把地圖位置轉成地址");
  return body.result;
}
