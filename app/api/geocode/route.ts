const NOMINATIM = "https://nominatim.openstreetmap.org";
const HEADERS = {
  Accept: "application/json",
  "User-Agent": "taxi-dispatch/1.0 (qianhe passenger booking)",
};

interface NominatimHit {
  display_name?: string;
  lat?: string;
  lon?: string;
  name?: string;
}

function shortAddress(hit: NominatimHit) {
  const raw = hit.display_name?.trim() || hit.name?.trim() || "";
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join("，");
}

function toHit(hit: NominatimHit) {
  const lat = Number(hit.lat);
  const lng = Number(hit.lon);
  const address = shortAddress(hit);
  if (!address || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { address, lat, lng };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = url.searchParams.get("q")?.trim() ?? "";
  const lat = url.searchParams.get("lat");
  const lng = url.searchParams.get("lng");
  const lang = url.searchParams.get("lang")?.trim() || "zh-TW";

  try {
    if (query) {
      const search = new URL(`${NOMINATIM}/search`);
      search.searchParams.set("q", query);
      search.searchParams.set("format", "jsonv2");
      search.searchParams.set("addressdetails", "1");
      search.searchParams.set("limit", "6");
      search.searchParams.set("countrycodes", "tw");
      search.searchParams.set("accept-language", lang);
      search.searchParams.set("viewbox", "121.45,24.15,121.75,23.85");
      const response = await fetch(search, { headers: HEADERS, cache: "no-store" });
      if (!response.ok) return Response.json({ error: "地址搜尋暫時無法使用，請改手動輸入。" }, { status: 502 });
      const rows = (await response.json()) as NominatimHit[];
      return Response.json({ results: rows.map(toHit).filter((item) => item != null) });
    }

    if (lat && lng) {
      const reverse = new URL(`${NOMINATIM}/reverse`);
      reverse.searchParams.set("lat", lat);
      reverse.searchParams.set("lon", lng);
      reverse.searchParams.set("format", "jsonv2");
      reverse.searchParams.set("zoom", "18");
      reverse.searchParams.set("accept-language", lang);
      const response = await fetch(reverse, { headers: HEADERS, cache: "no-store" });
      if (!response.ok) return Response.json({ error: "無法把地圖位置轉成地址，請改手動輸入。" }, { status: 502 });
      const hit = toHit((await response.json()) as NominatimHit);
      if (!hit) return Response.json({ error: "這個位置沒有對應地址，請改手動輸入。" }, { status: 404 });
      return Response.json({ result: hit });
    }

    return Response.json({ error: "請提供搜尋文字或經緯度。" }, { status: 400 });
  } catch {
    return Response.json({ error: "地圖搜尋失敗，請改手動輸入地址。" }, { status: 502 });
  }
}
