import type { FareRule, Landmark } from "@/lib/fleets";

const ROAD_FACTOR = 1.35;

/** 花蓮縣政府公告計程車運價。夜間不是把日間總價乘 1.2，而是另一組起程距離、續程與延滯。 */
export const HUALIEN_METER = {
  switchDate: "2027-01-01",
  baseFareBefore: 100,
  baseFareAfter: 120,
  day: { includedMeters: 1000, stepMeters: 230, waitingSeconds: 120 },
  night: { includedMeters: 834, stepMeters: 192, waitingSeconds: 100 },
  stepFare: 5,
  nightStartHour: 22,
  nightEndHour: 6,
  lunarNewYearSurcharge: 50,
} as const;

export interface FareOptions {
  /** 計價時間。決定日間／夜間，以及 2027-01-01 起程是否改 120 元。 */
  at?: Date;
  /** 0–23，台北時間。省略時由 at 換算。 */
  hour?: number;
  /** 預估慢車、等紅燈秒數。沒傳或 0 就不加延滯。 */
  waitingSeconds?: number;
  /** 省略時看車行設定。春節期間全日改走夜間跳表，總價再加 50 元。 */
  isLunarNewYear?: boolean;
  /**
   * 未改表車輛：false 固定舊表 100 元，true 固定新表 120 元。
   * 省略則以 switchDate（預設 2027-01-01）自動切換。
   */
  useNewMeter?: boolean;
  /** 直接指定起程金額，優先於日期與 useNewMeter。 */
  baseFare?: number;
  switchDate?: string;
}

export interface FareQuote {
  rate: "day" | "night";
  rateLabel: string;
  lunarNewYear: boolean;
  baseFare: number;
  includedMeters: number;
  stepMeters: number;
  distanceMeters: number;
  distanceJumps: number;
  waitingSeconds: number;
  waitingJumps: number;
  waitingStepSeconds: number;
  holidaySurcharge: number;
  fare: number;
  lines: string[];
}

export function roundHalfUp(value: number) {
  return Math.round(value);
}

export function landmarkDistanceKm(a: Landmark, b: Landmark) {
  return Math.max(0.1, roundHalfUp(routeMeters(a, b) / 100) / 10);
}

export function pointDistanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  return landmarkDistanceKm({ name: "", lat: a.lat, lng: a.lng }, { name: "", lat: b.lat, lng: b.lng });
}

function routeMeters(a: Landmark, b: Landmark) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  const straight = 6371 * 2 * Math.asin(Math.sqrt(h)) * 1000;
  return roundHalfUp(straight * ROAD_FACTOR);
}

export function isNightHour(hour: number) {
  return hour >= HUALIEN_METER.nightStartHour || hour < HUALIEN_METER.nightEndHour;
}

export function fareOptions(fare: FareRule, at: Date, waitingSeconds = 0): FareOptions {
  return {
    at,
    waitingSeconds,
    isLunarNewYear: fare.lunarNewYear,
    useNewMeter: fare.useNewMeter,
    baseFare: fare.baseFareOverride,
  };
}

export function quoteTrip(fare: FareRule, distanceKm: number, at: Date, waitingSeconds = 0) {
  return estimateFare(distanceKm, fareOptions(fare, at, waitingSeconds));
}

export function fareRate(fare: FareRule, at: Date) {
  const quote = estimateFare(0, fareOptions(fare, at));
  return { rate: quote.rate, rateLabel: quote.rateLabel, lunarNewYear: quote.lunarNewYear };
}

export function estimateFare(distanceKm: number, options: FareOptions = {}): FareQuote {
  const at = options.at ?? new Date();
  const hour = options.hour ?? taipeiHour(at);
  const lunarNewYear = options.isLunarNewYear ?? false;
  const night = lunarNewYear || isNightHour(hour);
  const schedule = night ? HUALIEN_METER.night : HUALIEN_METER.day;
  const baseFare = resolveBaseFare(at, options);
  const distanceMeters = roundHalfUp(Math.max(0, distanceKm) * 1000);
  const extraMeters = Math.max(0, distanceMeters - schedule.includedMeters);
  const distanceJumps = jumps(extraMeters, schedule.stepMeters);
  const waitingSeconds = Math.max(0, Math.round(options.waitingSeconds ?? 0));
  const waitingJumps = jumps(waitingSeconds, schedule.waitingSeconds);
  const meter = baseFare + (distanceJumps + waitingJumps) * HUALIEN_METER.stepFare;
  const holidaySurcharge = lunarNewYear ? HUALIEN_METER.lunarNewYearSurcharge : 0;
  const fare = meter + holidaySurcharge;
  const rateLabel = lunarNewYear ? "夜間費率 · 春節 +50 元" : night ? "夜間費率" : "日間費率";

  const lines = [
    `起程 ${baseFare} 元（${schedule.includedMeters.toLocaleString("zh-TW")} 公尺內）`,
    distanceJumps === 0
      ? "續程 0 元"
      : `續程 ${distanceJumps} 跳 × ${HUALIEN_METER.stepFare} 元 = ${distanceJumps * HUALIEN_METER.stepFare} 元（每 ${schedule.stepMeters} 公尺）`,
  ];
  if (waitingJumps > 0) {
    lines.push(
      `延滯 ${waitingJumps} 跳 × ${HUALIEN_METER.stepFare} 元 = ${waitingJumps * HUALIEN_METER.stepFare} 元（每 ${schedule.waitingSeconds} 秒）`,
    );
  }
  if (lunarNewYear) lines.push(`春節 +${HUALIEN_METER.lunarNewYearSurcharge} 元`);

  return {
    rate: night ? "night" : "day",
    rateLabel,
    lunarNewYear,
    baseFare,
    includedMeters: schedule.includedMeters,
    stepMeters: schedule.stepMeters,
    distanceMeters,
    distanceJumps,
    waitingSeconds,
    waitingJumps,
    waitingStepSeconds: schedule.waitingSeconds,
    holidaySurcharge,
    fare,
    lines,
  };
}

export function describeFareRule(fare: FareRule, at = new Date()) {
  const base = resolveBaseFare(at, {
    useNewMeter: fare.useNewMeter,
    baseFare: fare.baseFareOverride,
  });
  const meterNote =
    fare.baseFareOverride != null
      ? `起程目前指定 ${base} 元`
      : fare.useNewMeter === false
        ? "起程固定舊表 100 元"
        : fare.useNewMeter === true
          ? "起程固定新表 120 元"
          : `${HUALIEN_METER.switchDate} 起起程改為 ${HUALIEN_METER.baseFareAfter} 元，目前 ${base} 元`;
  return [
    `日間 06:00–22:00：起程 ${base} 元／${HUALIEN_METER.day.includedMeters.toLocaleString("zh-TW")} 公尺，續程每 ${HUALIEN_METER.day.stepMeters} 公尺 ${HUALIEN_METER.stepFare} 元，延滯每 ${HUALIEN_METER.day.waitingSeconds} 秒 ${HUALIEN_METER.stepFare} 元`,
    `夜間 22:00–06:00：起程 ${base} 元／${HUALIEN_METER.night.includedMeters.toLocaleString("zh-TW")} 公尺，續程每 ${HUALIEN_METER.night.stepMeters} 公尺 ${HUALIEN_METER.stepFare} 元，延滯每 ${HUALIEN_METER.night.waitingSeconds} 秒 ${HUALIEN_METER.stepFare} 元`,
    meterNote,
    fare.lunarNewYear ? "春節加成開啟：全日依夜間費率，另加 50 元" : "春節加成關閉",
  ];
}

/** 超過 0 公尺或 0 秒即算 1 跳，整段也算 1 跳。0 不加價。 */
function jumps(amount: number, step: number) {
  if (amount <= 0) return 0;
  return Math.ceil(amount / step);
}

function resolveBaseFare(at: Date, options: FareOptions) {
  if (options.baseFare != null) return options.baseFare;
  if (options.useNewMeter === true) return HUALIEN_METER.baseFareAfter;
  if (options.useNewMeter === false) return HUALIEN_METER.baseFareBefore;
  const day = taipeiDate(at);
  return day >= (options.switchDate ?? HUALIEN_METER.switchDate) ? HUALIEN_METER.baseFareAfter : HUALIEN_METER.baseFareBefore;
}

function taipeiDate(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function taipeiHour(date: Date) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", hour: "2-digit", hour12: false }).format(date)) % 24;
}
