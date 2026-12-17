import { matchDriver, type BillingRule, type DriverPlan, type Fleet } from "@/lib/fleets";
import type { Order } from "@/lib/orders";

export interface DriverSettlement {
  key: string;
  name: string;
  plate: string;
  plan: DriverPlan | "unassigned";
  registered: boolean;
  trips: number;
  grossFare: number;
  seniorTrips: number;
  subsidy: number;
  cashCollected: number;
  fleetFee: number;
  /** Positive: the fleet pays the driver; negative: the driver owes the fleet. */
  settlement: number;
  orders: Order[];
}

export const PLAN_LABELS: Record<DriverSettlement["plan"], string> = {
  fulltime: "全職方案",
  parttime: "兼職單趟抽成制",
  project199: "199專案",
  senior: "敬老愛心",
  unassigned: "未指派司機",
};

function usesCommission(plan: DriverSettlement["plan"]) {
  return plan === "parttime" || plan === "project199" || plan === "senior";
}

/**
 * Senior-card subsidies are claimed from the county by the fleet and passed on to the driver,
 * so they offset whatever the driver owes the fleet for the month.
 */
export function buildSettlements(fleet: Fleet, completed: Order[], billing: BillingRule) {
  const rows = new Map<string, DriverSettlement>();

  for (const driver of fleet.drivers) {
    rows.set(driver.name, {
      key: driver.name,
      name: driver.name,
      plate: driver.plate,
      plan: driver.plan,
      registered: true,
      trips: 0,
      grossFare: 0,
      seniorTrips: 0,
      subsidy: 0,
      cashCollected: 0,
      fleetFee: 0,
      settlement: 0,
      orders: [],
    });
  }

  for (const order of completed) {
    const driver = matchDriver(fleet, order.driverName);
    const key = driver?.name ?? "unassigned";
    if (!rows.has(key)) {
      rows.set(key, {
        key,
        name: driver?.name ?? "未指派",
        plate: "—",
        plan: order.driverName ? "parttime" : "unassigned",
        registered: false,
        trips: 0,
        grossFare: 0,
        seniorTrips: 0,
        subsidy: 0,
        cashCollected: 0,
        fleetFee: 0,
        settlement: 0,
        orders: [],
      });
    }
    const row = rows.get(key)!;
    const fare = order.fare ?? 0;
    const subsidy = order.paymentType === "senior_card" ? Math.min(order.subsidyAmount || billing.seniorCardSubsidyCap, fare) : 0;
    row.trips += 1;
    row.grossFare += fare;
    row.subsidy += subsidy;
    row.cashCollected += fare - subsidy;
    if (order.paymentType === "senior_card") row.seniorTrips += 1;
    row.orders.push(order);
  }

  for (const row of rows.values()) {
    if (row.plan === "fulltime") row.fleetFee = billing.fulltimeMonthlyFee;
    else if (usesCommission(row.plan)) row.fleetFee = Math.round(row.grossFare * billing.parttimeCommissionRate);
    row.settlement = row.subsidy - row.fleetFee;
  }

  const drivers = [...rows.values()].sort((a, b) => Number(b.registered) - Number(a.registered) || b.grossFare - a.grossFare);
  const totals = drivers.reduce(
    (sum, row) => ({
      trips: sum.trips + row.trips,
      grossFare: sum.grossFare + row.grossFare,
      subsidy: sum.subsidy + row.subsidy,
      seniorTrips: sum.seniorTrips + row.seniorTrips,
      cashCollected: sum.cashCollected + row.cashCollected,
      fleetFee: sum.fleetFee + row.fleetFee,
      monthlyFees: sum.monthlyFees + (row.plan === "fulltime" ? row.fleetFee : 0),
      commissions: sum.commissions + (usesCommission(row.plan) ? row.fleetFee : 0),
    }),
    { trips: 0, grossFare: 0, subsidy: 0, seniorTrips: 0, cashCollected: 0, fleetFee: 0, monthlyFees: 0, commissions: 0 },
  );
  return { drivers, totals };
}

export function toCsv(rows: (string | number)[][]) {
  const body = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\r\n");
  return `\uFEFF${body}`;
}

export function downloadCsv(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
