export type DriverPlan = "fulltime" | "parttime" | "project199" | "senior";
export type DriverStatus = "active" | "inactive";
export type DriverDocKind = "license" | "vehicle_registration" | "practice_permit";

export interface DriverDocument {
  kind: DriverDocKind;
  path: string;
  uploadedAt: string;
  fileName: string;
}

export interface DriverProfile {
  id?: string;
  name: string;
  plate: string;
  plan: DriverPlan;
  status?: DriverStatus;
  vehicle?: string;
  phone?: string;
  lineId?: string;
  documents?: DriverDocument[];
}

export const DRIVER_PLANS: { id: Exclude<DriverPlan, "parttime">; label: string }[] = [
  { id: "project199", label: "199專案" },
  { id: "senior", label: "敬老愛心" },
  { id: "fulltime", label: "全職方案" },
];

export const DRIVER_DOCUMENTS: { id: DriverDocKind; label: string }[] = [
  { id: "license", label: "駕照" },
  { id: "vehicle_registration", label: "行照" },
  { id: "practice_permit", label: "執業登記證" },
];

export function planLabel(plan: DriverPlan) {
  if (plan === "parttime") return "兼職";
  return DRIVER_PLANS.find((item) => item.id === plan)?.label ?? plan;
}

export function parsePlan(value: string | null | undefined): DriverPlan {
  if (value === "fulltime" || value === "parttime" || value === "project199" || value === "senior") return value;
  return "project199";
}

export function isActiveDriver(driver: DriverProfile) {
  return driver.status !== "inactive";
}

export function parseDocuments(value: unknown): DriverDocument[] {
  if (!Array.isArray(value)) return [];
  const kinds = new Set<string>(DRIVER_DOCUMENTS.map((item) => item.id));
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const doc = item as Partial<DriverDocument>;
    if (!doc.path || !doc.kind || !kinds.has(doc.kind)) return [];
    return [
      {
        kind: doc.kind,
        path: String(doc.path),
        uploadedAt: doc.uploadedAt ? String(doc.uploadedAt) : new Date(0).toISOString(),
        fileName: doc.fileName ? String(doc.fileName) : "證件",
      },
    ];
  });
}

export interface Landmark {
  name: string;
  lat: number;
  lng: number;
}

export interface FareRule {
  baseFare: number;
  baseKm: number;
  stepMeters: number;
  stepFare: number;
  nightSurchargeRate: number;
  /** 夜間固定加價（元）。沒有就省略，畫面顯示無。與百分比可並用。 */
  nightSurchargeYuan?: number;
  /** 特殊、預約或其他加價（元）。沒有就省略，畫面顯示無。 */
  extraSurchargeYuan?: number;
  nightStartHour: number;
  nightEndHour: number;
  /** 未改表：false 固定 100 元，true 固定 120 元。省略則 2027-01-01 自動切換。 */
  useNewMeter?: boolean;
  /** 直接指定起程金額，優先於日期與 useNewMeter。 */
  baseFareOverride?: number;
  /** 春節加成開關。開啟後全日依夜間跳表，再加 50 元。 */
  lunarNewYear?: boolean;
}

export interface BillingRule {
  fulltimeMonthlyFee: number;
  parttimeCommissionRate: number;
  seniorCardLabel: string;
  seniorCardSubsidyCap: number;
}

export interface Fleet {
  code: string;
  name: string;
  city: string;
  tagline: string;
  brandColor: string;
  plan: PlanId;
  fare: FareRule;
  billing: BillingRule;
  landmarks: Landmark[];
  drivers: DriverProfile[];
}

export type PlanId = "starter" | "pro" | "enterprise";

export const DEFAULT_FLEET_CODE = "qianhe";

export const FLEETS: Fleet[] = [
  {
    code: "qianhe",
    name: "仟合計程車",
    city: "花蓮",
    tagline: "花蓮在地叫車，司機即時接單",
    brandColor: "#f59e0b",
    plan: "pro",
    fare: {
      baseFare: 100,
      baseKm: 1,
      stepMeters: 230,
      stepFare: 5,
      nightSurchargeRate: 0.2,
      nightStartHour: 22,
      nightEndHour: 6,
      lunarNewYear: false,
    },
    billing: {
      fulltimeMonthlyFee: 6000,
      parttimeCommissionRate: 0.15,
      seniorCardLabel: "敬老愛心卡",
      seniorCardSubsidyCap: 100,
    },
    landmarks: [
      { name: "花蓮火車站", lat: 23.9933, lng: 121.6011 },
      { name: "慈濟醫院", lat: 23.9958, lng: 121.5917 },
      { name: "慈濟大學", lat: 23.9961, lng: 121.5893 },
      { name: "東大門夜市", lat: 23.9762, lng: 121.6094 },
      { name: "吉安火車站", lat: 23.969, lng: 121.5892 },
    ],
    drivers: [
      { name: "林建宏", plate: "TDA-1001", plan: "fulltime" },
      { name: "黃美玲", plate: "TDA-1002", plan: "fulltime" },
      { name: "陳怡君", plate: "TDA-2001", plan: "parttime" },
      { name: "張家豪", plate: "TDA-2002", plan: "parttime" },
    ],
  },
  {
    code: "taitung-demo",
    name: "台東示範車行",
    city: "台東",
    tagline: "第二個租戶，用來展示資料隔離",
    brandColor: "#0ea5e9",
    plan: "starter",
    fare: {
      baseFare: 100,
      baseKm: 1,
      stepMeters: 230,
      stepFare: 5,
      nightSurchargeRate: 0.2,
      nightStartHour: 22,
      nightEndHour: 6,
      lunarNewYear: false,
    },
    billing: {
      fulltimeMonthlyFee: 5000,
      parttimeCommissionRate: 0.12,
      seniorCardLabel: "敬老愛心卡",
      seniorCardSubsidyCap: 80,
    },
    landmarks: [
      { name: "台東火車站", lat: 22.7932, lng: 121.1233 },
      { name: "鐵花村", lat: 22.7547, lng: 121.1488 },
      { name: "台東森林公園", lat: 22.7643, lng: 121.1622 },
      { name: "台東馬偕醫院", lat: 22.7558, lng: 121.1498 },
    ],
    drivers: [
      { name: "吳承恩", plate: "TTA-3001", plan: "fulltime" },
      { name: "李佳蓉", plate: "TTA-3002", plan: "parttime" },
    ],
  },
];

export function findFleet(code: string | null | undefined) {
  return FLEETS.find((fleet) => fleet.code === code?.trim().toLowerCase());
}

export function getFleet(code: string | null | undefined) {
  return findFleet(code) ?? FLEETS[0];
}

export function withFleet(path: string, fleetCode: string, extra?: Record<string, string>) {
  const params = new URLSearchParams({ fleet: fleetCode, ...extra });
  return `${path}?${params.toString()}`;
}

export function driverLabel(driver: DriverProfile) {
  return driver.plate ? `${driver.name}（${driver.plate}）` : driver.name;
}

export function packDriver(driver: DriverProfile) {
  return JSON.stringify({
    name: driver.name,
    plate: driver.plate,
    vehicle: driver.vehicle ?? "",
    phone: driver.phone ?? "",
    line: driver.lineId ?? "",
    plan: driver.plan,
  });
}

export function unpackDriver(raw: string | null): DriverProfile | null {
  if (!raw?.trim().startsWith("{")) return null;
  try {
    const value = JSON.parse(raw) as {
      name?: string;
      plate?: string;
      vehicle?: string;
      phone?: string;
      line?: string;
      plan?: string;
    };
    if (!value.name?.trim()) return null;
    return {
      name: value.name.trim(),
      plate: value.plate?.trim() ?? "",
      vehicle: value.vehicle?.trim() ?? "",
      phone: value.phone?.trim() ?? "",
      lineId: value.line?.trim() ?? "",
      plan: parsePlan(value.plan),
    };
  } catch {
    return null;
  }
}

export function driverSummary(raw: string | null) {
  const packed = unpackDriver(raw);
  if (packed) return driverLabel(packed);
  return raw?.trim() ?? "";
}

export function lineHref(lineId: string | undefined) {
  const value = lineId?.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://line.me/ti/p/~${encodeURIComponent(value.replace(/^@/, ""))}`;
}

export function placePoint(place: string, landmarks: Landmark[]) {
  return landmarks.find((item) => item.name === place.trim()) ?? null;
}

export function mapsUrl(place: string) {
  return mapsNavUrl(place);
}

/** Prefer stored coordinates, then landmark pins, and fall back to the address. */
export function mapsNavUrl(place: string, landmarks: Landmark[] = [], point?: { lat: number; lng: number } | null) {
  const landmark = placePoint(place, landmarks);
  const dest = point ?? landmark;
  const destination = dest ? `${dest.lat},${dest.lng}` : place;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
}

export function mapsEmbedUrl(place: string, landmarks: Landmark[] = []) {
  const point = placePoint(place, landmarks);
  const query = point ? `${point.lat},${point.lng}` : place;
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=16&output=embed`;
}

/** driver_info may be plain text from older orders, or a JSON snapshot written at accept time. */
export function matchDriver(fleet: Fleet, driverInfo: string | null) {
  const packed = unpackDriver(driverInfo);
  if (packed) {
    const listed = fleet.drivers.find((driver) => driver.name === packed.name);
    if (!listed) return packed;
    return {
      ...listed,
      plate: packed.plate || listed.plate,
      vehicle: packed.vehicle || listed.vehicle,
      phone: packed.phone || listed.phone,
      lineId: packed.lineId || listed.lineId,
    };
  }
  if (!driverInfo) return undefined;
  return fleet.drivers.find((driver) => driverInfo.includes(driver.name) || (driver.plate && driverInfo.includes(driver.plate)));
}
