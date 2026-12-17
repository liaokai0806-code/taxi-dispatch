export type DriverPlan = "fulltime" | "parttime";

export interface DriverProfile {
  name: string;
  plate: string;
  plan: DriverPlan;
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
  nightStartHour: number;
  nightEndHour: number;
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
      baseKm: 1.25,
      stepMeters: 250,
      stepFare: 5,
      nightSurchargeRate: 0.2,
      nightStartHour: 23,
      nightEndHour: 6,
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
      baseKm: 1.5,
      stepMeters: 250,
      stepFare: 5,
      nightSurchargeRate: 0.2,
      nightStartHour: 23,
      nightEndHour: 6,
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
  return `${driver.name}（${driver.plate}）`;
}

/** driver_info is free text (older orders may hold just a plate or a name), so match loosely. */
export function matchDriver(fleet: Fleet, driverInfo: string | null) {
  if (!driverInfo) return undefined;
  return fleet.drivers.find((driver) => driverInfo.includes(driver.name) || driverInfo.includes(driver.plate));
}
